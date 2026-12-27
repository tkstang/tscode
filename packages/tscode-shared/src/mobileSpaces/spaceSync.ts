import { parseSpaceSnapshot, type SpaceSnapshot } from "./snapshot.ts";
import { publisherEndpoint } from "./endpoint.ts";
import * as Equal from "effect/Equal";

const maxSnapshotBytes = 1024 * 1024;
const requestTimeoutMs = 15_000;
const bearerToken = /^[A-Za-z0-9._~+/-]+=*$/;

interface Config {
  readonly endpoint: string;
  readonly token: string;
  readonly cacheId: string;
}

export type SpaceSyncStatus = "loading" | "unconfigured" | "stale" | "ready" | "unavailable";
export type SpaceSyncSetupError = "invalid-endpoint" | "invalid-token" | "storage";

export type DocumentRequest = (
  url: string,
  options: Pick<RequestInit, "method" | "headers" | "credentials" | "redirect" | "signal">,
) => Promise<Pick<Response, "ok" | "redirected" | "body"> & { readonly status?: number }>;

interface Platform {
  readonly request: DocumentRequest;
  readonly readSettings: () => Promise<string | null>;
  readonly writeSettings: (value: string | null) => Promise<void>;
  readonly readCache: () => string | null;
  readonly writeCache: (value: string | null) => void;
  readonly newCacheId: () => string;
}

interface SyncState {
  readonly snapshot: SpaceSnapshot | null;
  readonly status: SpaceSyncStatus;
  readonly endpoint: string | null;
  readonly isRefreshing: boolean;
  readonly isSaving: boolean;
  /** The newest request that brought the snapshot back; see `confirm`. */
  readonly answered: number;
}

function decodeConfig(raw: string | null): Config | null {
  if (raw === null) return null;
  const value: unknown = JSON.parse(raw);
  if (
    typeof value !== "object" ||
    value === null ||
    !("endpoint" in value) ||
    typeof value.endpoint !== "string" ||
    publisherEndpoint(value.endpoint) !== value.endpoint ||
    !("token" in value) ||
    typeof value.token !== "string" ||
    !bearerToken.test(value.token) ||
    !("cacheId" in value) ||
    typeof value.cacheId !== "string" ||
    value.cacheId.length === 0
  ) {
    throw new Error("Invalid Space sync settings");
  }
  return { endpoint: value.endpoint, token: value.token, cacheId: value.cacheId };
}

function readCache(platform: Platform, cacheId: string): SpaceSnapshot | null {
  try {
    const raw = platform.readCache();
    if (raw === null) return null;
    const cached: unknown = JSON.parse(raw);
    return typeof cached === "object" &&
      cached !== null &&
      "cacheId" in cached &&
      cached.cacheId === cacheId &&
      "snapshot" in cached
      ? parseSpaceSnapshot(cached.snapshot)
      : null;
  } catch {
    return null;
  }
}

/** A published document's JSON, "missing" when the publisher has none, or null when it can't be read. */
export async function fetchDocument(
  request: DocumentRequest,
  url: string,
  token: string,
  signal: AbortSignal,
): Promise<{ readonly json: unknown } | "missing" | null> {
  const response = await request(url, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    credentials: "omit",
    redirect: "error",
    signal,
  });
  const body = response.body;
  const missing = response.status === 404 && !response.redirected ? "missing" : null;
  if (!body) return missing;
  if (!response.ok || response.redirected) {
    void body.cancel().catch(() => {});
    return missing;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSnapshotBytes) return null;
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { json: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) };
}

async function fetchSnapshot(
  platform: Platform,
  config: Config,
  signal: AbortSignal,
): Promise<SpaceSnapshot | null> {
  const found = await fetchDocument(platform.request, config.endpoint, config.token, signal);
  return found === null || found === "missing" ? null : parseSpaceSnapshot(found.json);
}

export function createSpaceSync(platform: Platform) {
  const listeners = new Set<() => void>();
  let state: SyncState = {
    snapshot: null,
    status: "loading",
    endpoint: null,
    isRefreshing: false,
    isSaving: false,
    answered: 0,
  };
  let requests = 0;
  let config: Config | null = null;
  let initialized = false;
  let opening: Promise<void> | undefined;
  let request: AbortController | null = null;
  let connectedKey: string | undefined;

  function update(patch: Partial<SyncState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  async function load() {
    try {
      config = decodeConfig(await platform.readSettings());
      initialized = true;
      const snapshot = config && readCache(platform, config.cacheId);
      update({
        endpoint: config?.endpoint ?? null,
        snapshot,
        status: snapshot ? "stale" : config ? "loading" : "unconfigured",
      });
    } catch {
      update({ status: "unavailable" });
    }
  }

  function storeCache(config: Config | null, snapshot: SpaceSnapshot | null) {
    try {
      platform.writeCache(
        config && snapshot ? JSON.stringify({ cacheId: config.cacheId, snapshot }) : null,
      );
    } catch {
      // Cache failures leave the in-memory snapshot usable and old cache IDs inaccessible.
    }
  }

  function initialize() {
    if (initialized) return;
    opening ??= load().finally(() => {
      opening = undefined;
    });
    return opening;
  }

  async function refresh() {
    await initialize();
    if (config === null || state.isSaving || request !== null) return;
    const current = config;
    const number = ++requests;
    const controller = new AbortController();
    request = controller;
    // oxlint-disable-next-line effecttsgo/global-timers -- Bound the native fetch lifetime to its AbortController.
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
    update({ isRefreshing: true, status: state.snapshot ? state.status : "loading" });
    let next: SpaceSnapshot | null = null;
    try {
      next = await fetchSnapshot(platform, current, controller.signal);
    } catch {
      // Native errors and response bodies can contain connection details. Keep them out of the UI.
    } finally {
      clearTimeout(timeout);
    }
    if (request !== controller) return;
    request = null;
    if (next && !controller.signal.aborted) {
      storeCache(current, next);
      const snapshot = Equal.equals(state.snapshot, next) ? state.snapshot : next;
      update({ snapshot, status: "ready", isRefreshing: false, answered: number });
    } else {
      update({ status: state.snapshot ? "stale" : "unavailable", isRefreshing: false });
    }
  }

  function cancelRefresh() {
    const active = request;
    request = null;
    active?.abort();
  }

  async function changeConfig(
    settings: Omit<Config, "cacheId"> | null,
  ): Promise<SpaceSyncSetupError | null> {
    if (state.isSaving) return "storage";
    cancelRefresh();
    update({ isSaving: true, isRefreshing: false });
    await initialize();
    let next: Config | null = null;
    try {
      next = settings && { ...settings, cacheId: platform.newCacheId() };
      await platform.writeSettings(next && JSON.stringify(next));
    } catch {
      update({ isSaving: false });
      void refresh();
      return "storage";
    }
    initialized = true;
    config = next;
    storeCache(null, null);
    update({
      endpoint: next?.endpoint ?? null,
      snapshot: null,
      status: next ? "loading" : "unconfigured",
      isSaving: false,
    });
    if (next) void refresh();
    return null;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    revealReadToken: () => config?.token ?? null,
    refresh,
    /**
     * Asks again now, dropping a request already under way, which may have read the definitions
     * before the latest change. They are current once `answered` reaches the number returned.
     */
    confirm(): number {
      cancelRefresh();
      const next = requests + 1;
      void refresh();
      return next;
    },
    connectionChanged(key: string) {
      if (key === connectedKey) return;
      connectedKey = key;
      cancelRefresh();
      void refresh();
    },
    async configure(endpoint: string, token: string): Promise<SpaceSyncSetupError | null> {
      const url = publisherEndpoint(endpoint);
      if (url === null) return "invalid-endpoint";
      const trimmedToken = token.trim();
      if (!bearerToken.test(trimmedToken)) return "invalid-token";
      return changeConfig({ endpoint: url, token: trimmedToken });
    },
    disconnect: () => changeConfig(null),
  };
}
