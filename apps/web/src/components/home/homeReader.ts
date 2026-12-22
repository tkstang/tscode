// Custom (tkstang/home-reader): Home's Switchboard reader settings and polling, in this browser's
// storage only. See fork/features/home-reader.md.
import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";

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
}

const EMPTY: HomeReaderSettings = { endpoint: "", token: "", placement: "mixed" };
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

/** What the UI may see: never the token, only whether one is saved. */
export function useHomeReaderSettings() {
  const settings = useSyncExternalStore(subscribe, readSettings, () => EMPTY);
  return {
    endpoint: settings.endpoint,
    placement: settings.placement,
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
  /** When the answer on screen arrived, in ms. */
  readonly answeredAt: number | null;
  readonly hidden: HiddenSessions;
}

/** The last answer outlives Home, so reopening it shows the last rows while the next read runs. */
export const useHomeReader = create<ReaderState>(() => ({
  answer: null,
  failure: null,
  answeredAt: null,
  hidden: typeof window === "undefined" ? {} : readHidden(),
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
  setHidden({ ...useHomeReader.getState().hidden, [session.id]: sessionFingerprint(session) });
}

let inFlight: AbortController | null = null;
let lastBody = "";
let credentials: string | null = null;
// Bumped whenever the endpoint or token changes, so a response to the old ones is dropped.
let generation = 0;

function forget(): void {
  generation += 1;
  inFlight?.abort();
  inFlight = null;
  lastBody = "";
  useHomeReader.setState({ answer: null, failure: null, answeredAt: null });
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
    useHomeReader.setState({ failure: "no-token" });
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
    if (response.status === 401) return void useHomeReader.setState({ failure: "token-refused" });
    if (response.status === 503) return void useHomeReader.setState({ failure: "not-ready" });
    if (!response.ok) return void useHomeReader.setState({ failure: "unreachable" });
    const body = await response.text();
    if (!current()) return;
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      json = null;
    }
    const answer = parseReaderAnswer(json);
    if (answer === null) return void useHomeReader.setState({ failure: "bad-answer" });
    const state = useHomeReader.getState();
    const hidden = pruneHiddenSessions(state.hidden, answer);
    if (Object.keys(hidden).length !== Object.keys(state.hidden).length) setHidden(hidden);
    // An unchanged answer leaves the store alone, so Home doesn't re-render every 15 s.
    if (body === lastBody && state.failure === null) return;
    lastBody = body;
    useHomeReader.setState({ answer, failure: null, answeredAt: Date.now() });
  } catch {
    if (current()) useHomeReader.setState({ failure: "unreachable" });
  } finally {
    clearTimeout(timeout);
    if (inFlight === controller) inFlight = null;
  }
}

/**
 * Reads once when Home opens, then every 15 s while it stays open and the window is visible.
 * T3's own rows never wait for it. With no endpoint saved, nothing is read.
 */
export function useHomeReaderPolling(): void {
  const { endpoint } = useHomeReaderSettings();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls Switchboard while Home is mounted and the window is visible
  useEffect(() => {
    syncCredentials(readSettings());
    if (readerUrl(endpoint) === undefined) return;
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
  }, [endpoint]);
}
