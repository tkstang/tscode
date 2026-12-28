// Custom (tkstang/home-reader): Home's Switchboard reader settings and polling, in this browser's
// storage only. See fork/features/home-reader.md.
import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";

import type { RecapPlacement } from "./homeRecaps.logic";
import {
  type HiddenSessions,
  parseReaderAnswer,
  pruneHiddenSessions,
  type ReaderAnswer,
  type ReaderFailure,
  type ReaderPlacement,
  readerUrl,
  sessionFingerprint,
  type ReaderSession,
} from "./homeReader.logic";

// The token is never written anywhere else, logged or shown after entry, so this module reads
// storage itself instead of the shared helpers, which log decode failures.
const SETTINGS_KEY = "tkstang:home:reader";
const HIDDEN_KEY = "tkstang:home:hidden-sessions";
const POLL_MS = 15_000;
const REQUEST_TIMEOUT_MS = 10_000;

export interface HomeReaderSettings {
  readonly endpoint: string;
  readonly token: string;
  readonly placement: ReaderPlacement;
  /** Custom (tkstang/home-recaps) */
  readonly recaps: RecapPlacement;
}

const EMPTY: HomeReaderSettings = { endpoint: "", token: "", placement: "mixed", recaps: "both" };
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: HomeReaderSettings = EMPTY;

function parseSettings(raw: string | null): HomeReaderSettings {
  if (raw === null) return EMPTY;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return EMPTY;
    const record = value as Record<string, unknown>;
    return {
      endpoint: typeof record.endpoint === "string" ? record.endpoint : "",
      token: typeof record.token === "string" ? record.token : "",
      placement:
        record.placement === "own" || record.placement === "hidden" ? record.placement : "mixed",
      recaps: record.recaps === "preview" || record.recaps === "off" ? record.recaps : "both",
    };
  } catch {
    return EMPTY;
  }
}

function readSettings(): HomeReaderSettings {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(SETTINGS_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parseSettings(raw);
  }
  return cached;
}

export function writeHomeReaderSettings(patch: Partial<HomeReaderSettings>): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(), ...patch }));
  } catch {
    return;
  }
  syncCredentials(readSettings());
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SETTINGS_KEY && event.key !== null) return;
    // Another tab changed the endpoint or token: drop rows read with the old ones now.
    syncCredentials(readSettings());
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Custom (tkstang/needs-you-panel): the address and token for another of Switchboard's reader routes.
 * Only for the request itself: neither may reach the UI, storage or a log.
 */
export const readReaderAccess = (): { readonly endpoint: string; readonly token: string } => {
  const { endpoint, token } = readSettings();
  return { endpoint, token: token.trim() };
};
export const subscribeReaderAccess = subscribe;

/** What the UI may see: never the token, only whether one is saved. */
export function useHomeReaderSettings() {
  const settings = useSyncExternalStore(subscribe, readSettings, () => EMPTY);
  return {
    endpoint: settings.endpoint,
    placement: settings.placement,
    recaps: settings.recaps,
    hasToken: settings.token.trim() !== "",
    configured: readerUrl(settings.endpoint) !== undefined,
  };
}

function readHidden(): HiddenSessions {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? "{}");
    if (typeof value !== "object" || value === null) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

interface ReaderState {
  readonly answer: ReaderAnswer | null;
  readonly failure: ReaderFailure | null;
  /** When Switchboard last answered, in ms; brought up to date when a failure shows. */
  readonly answeredAt: number | null;
  readonly hidden: HiddenSessions;
  /** Counts changes of the endpoint or token: rows read before one never show after it. */
  readonly reading: number;
}

/** The last answer outlives Home, so reopening it shows the last rows while the next read runs. */
export const useHomeReader = create<ReaderState>(() => ({
  answer: null,
  failure: null,
  answeredAt: null,
  hidden: typeof window === "undefined" ? {} : readHidden(),
  reading: 0,
}));

function setHidden(hidden: HiddenSessions): void {
  try {
    if (Object.keys(hidden).length === 0) window.localStorage.removeItem(HIDDEN_KEY);
    else window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
  } catch {}
  useHomeReader.setState({ hidden });
}

/** Hides a row on this device until its kind or `since` changes, or it leaves and comes back. */
export function hideSessionUntilChanged(session: ReaderSession): void {
  // Storage, not this tab's copy, so another window's hides survive.
  setHidden({ ...readHidden(), [session.id]: sessionFingerprint(session) });
}

/** Shows every hidden row again. */
export function showHiddenSessions(): void {
  setHidden({});
}

let inFlight: AbortController | null = null;
let lastContent = "";
// The last successful read, kept outside the store so an unchanged answer re-renders nothing.
let lastOkAt: number | null = null;
let credentials: string | null = null;
// Bumped whenever the endpoint or token changes, so a response to the old ones is dropped.
let generation = 0;

function forget(): void {
  generation += 1;
  inFlight?.abort();
  inFlight = null;
  lastContent = "";
  lastOkAt = null;
  useHomeReader.setState({
    answer: null,
    failure: null,
    answeredAt: null,
    reading: generation,
  });
}

function setFailure(failure: ReaderFailure): void {
  const state = useHomeReader.getState();
  if (state.failure === failure && state.answeredAt === lastOkAt) return;
  useHomeReader.setState({ failure, answeredAt: lastOkAt });
}

/** Rows read with another endpoint or token never show under the current ones. */
function syncCredentials(settings: HomeReaderSettings): void {
  const next = `${settings.endpoint}\n${settings.token.trim()}`;
  if (credentials !== null && next !== credentials) forget();
  credentials = next;
}

async function readOnce(): Promise<void> {
  const settings = readSettings();
  syncCredentials(settings);
  const url = readerUrl(settings.endpoint);
  if (url === undefined || inFlight !== null) return;
  if (settings.token.trim() === "") {
    setFailure("no-token");
    return;
  }
  const controller = new AbortController();
  const started = generation;
  const current = () => generation === started;
  inFlight = controller;
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${settings.token.trim()}` },
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      // A redirect would carry the token past the endpoint Thomas saved.
      redirect: "error",
      signal: controller.signal,
    });
    if (!current()) return;
    if (response.status === 401) return setFailure("token-refused");
    if (response.status === 503) return setFailure("not-ready");
    if (!response.ok) return setFailure("unreachable");
    const body = await response.text();
    if (!current()) return;
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      json = null;
    }
    const answer = parseReaderAnswer(json);
    if (answer === null) return setFailure("bad-answer");
    const state = useHomeReader.getState();
    const hidden = pruneHiddenSessions(readHidden(), answer);
    if (JSON.stringify(hidden) !== JSON.stringify(state.hidden)) setHidden(hidden);
    lastOkAt = Date.now();
    // `generatedAt` changes with every Switchboard refresh, so compare what Home shows.
    const content = JSON.stringify([
      answer.sessions,
      answer.warnings,
      answer.truncated,
      answer.recaps,
    ]);
    if (content === lastContent && state.failure === null) return;
    lastContent = content;
    useHomeReader.setState({ answer, failure: null, answeredAt: lastOkAt });
  } catch {
    if (current()) setFailure("unreachable");
  } finally {
    clearTimeout(timeout);
    if (inFlight === controller) inFlight = null;
  }
}

/**
 * Reads once when Home opens, then every 15 s while it stays open and the window is visible.
 * T3's own rows never wait for it. With no endpoint saved, or both its sessions and its recaps
 * off, nothing is read.
 */
export function useHomeReaderPolling(): void {
  const { endpoint, placement, recaps } = useHomeReaderSettings();
  const wanted = placement !== "hidden" || recaps !== "off";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls Switchboard while Home is mounted and the window is visible
  useEffect(() => {
    syncCredentials(readSettings());
    if (readerUrl(endpoint) === undefined || !wanted) return;
    const visible = () => document.visibilityState === "visible";
    const tick = () => {
      if (visible()) void readOnce();
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [endpoint, wanted]);
}
