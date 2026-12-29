import { readVersion } from "./spaceEditing.ts";
import { changeMembership, listsMember, type SpaceMember } from "./spaceMembership.ts";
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
export type SpaceSyncSetupError =
  | "invalid-endpoint"
  | "invalid-token"
  | "storage"
  | "unavailable"
  | "missing"
  | "damaged";
export type MembershipError =
  | "busy"
  | "read-only"
  | "unversioned"
  | "gone"
  | "conflict"
  | "unavailable"
  | "missing"
  | "damaged"
  | "unconfirmed";

export type DocumentRequest = (
  url: string,
  options: Pick<RequestInit, "method" | "headers" | "credentials" | "redirect" | "signal"> & {
    readonly body?: string;
  },
) => Promise<Pick<Response, "ok" | "redirected" | "body" | "status" | "headers">>;

interface Platform {
  readonly request: DocumentRequest;
  readonly readSettings: () => Promise<string | null>;
  readonly writeSettings: (value: string | null) => Promise<void>;
  readonly readCache: () => string | null;
  readonly writeCache: (value: string | null) => void;
  /** UUIDs for the saved cache (also this setup’s device id) and each send. */
  readonly newCacheId: () => string;
  /** Follow each actual read attempt and disconnect, independently of the Spaces response. */
  readonly refreshCompanions?: () => void;
}

interface SyncState {
  readonly snapshot: SpaceSnapshot | null;
  readonly status: SpaceSyncStatus;
  readonly endpoint: string | null;
  /** A cached snapshot says nothing about the saved token until the service answers. */
  readonly canWrite: boolean | null;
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

export async function fetchDocument(
  request: DocumentRequest,
  url: string,
  token: string,
  signal: AbortSignal,
): Promise<
  | { readonly json: unknown; readonly headers: Headers }
  | "missing"
  | "invalid-token"
  | "damaged"
  | "unavailable"
> {
  const response = await request(url, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    credentials: "omit",
    redirect: "error",
    signal,
  });
  const body = response.body;
  if (!response.ok || response.redirected || !body) {
    void body?.cancel().catch(() => {});
    if (response.redirected) return "unavailable";
    if (response.status === 401) return "invalid-token";
    if (response.status === 404) return "missing";
    if (response.status === 500) return "damaged";
    return "unavailable";
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSnapshotBytes) return "damaged";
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
  try {
    const json: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return { json, headers: response.headers };
  } catch {
    return "damaged";
  }
}

async function timed<T>(controller: AbortController, run: (signal: AbortSignal) => Promise<T>) {
  // oxlint-disable-next-line effecttsgo/global-timers -- Bound each native request, including the response body.
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const result = await run(controller.signal);
    return controller.signal.aborted ? null : result;
  } catch {
    // Native errors and response bodies can contain connection details.
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchSnapshot(
  platform: Platform,
  config: Config,
  controller = new AbortController(),
) {
  const found = await timed(controller, (signal) =>
    fetchDocument(platform.request, config.endpoint, config.token, signal),
  );
  if (!found) return "unavailable";
  if (typeof found === "string") return found;
  const snapshot = parseSpaceSnapshot(found.json);
  if (!snapshot) return "damaged";
  return {
    snapshot,
    canWrite: found.headers.has("Spaces-Accepted"),
    versionsRequired: found.headers.get("Spaces-Versions") === "required",
    version: readVersion(found.headers),
  };
}

export function createSpaceSync(platform: Platform) {
  const listeners = new Set<() => void>();
  let state: SyncState = {
    snapshot: null,
    status: "loading",
    canWrite: null,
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
  let refreshAfterSave = false;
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
        canWrite: config ? null : false,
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

  function show(current: Config, snapshot: SpaceSnapshot, canWrite: boolean, answered: number) {
    storeCache(current, snapshot);
    update({
      snapshot: Equal.equals(state.snapshot, snapshot) ? state.snapshot : snapshot,
      status: "ready",
      isRefreshing: false,
      canWrite,
      answered,
    });
  }

  async function refresh() {
    await initialize();
    if (state.isSaving) {
      refreshAfterSave = true;
      return;
    }
    if (config === null || request !== null) return;
    const current = config;
    const number = ++requests;
    const controller = new AbortController();
    request = controller;
    platform.refreshCompanions?.();
    update({ isRefreshing: true, status: state.snapshot ? state.status : "loading" });
    const next = await fetchSnapshot(platform, current, controller);
    if (request !== controller) return;
    request = null;
    if (typeof next !== "string") {
      show(current, next.snapshot, next.canWrite, number);
    } else {
      update({
        status: state.snapshot ? "stale" : "unavailable",
        isRefreshing: false,
        ...(next === "invalid-token" ? { canWrite: false } : {}),
      });
    }
  }

  function cancelRefresh() {
    const active = request;
    request = null;
    active?.abort();
  }

  function beginSave() {
    cancelRefresh();
    update({ isSaving: true, isRefreshing: false });
  }

  function finishSave() {
    update({ isSaving: false });
    if (refreshAfterSave) {
      refreshAfterSave = false;
      void refresh();
    }
  }

  async function changeConfig(
    settings: Omit<Config, "cacheId"> | null,
  ): Promise<SpaceSyncSetupError | null> {
    if (state.isSaving) return "storage";
    beginSave();
    try {
      await initialize();
      const next = settings && { ...settings, cacheId: platform.newCacheId() };
      const number = ++requests;
      const checked = next && (await fetchSnapshot(platform, next));
      if (typeof checked === "string") return checked;
      await platform.writeSettings(next && JSON.stringify(next));
      initialized = true;
      config = next;
      const snapshot = checked?.snapshot ?? null;
      storeCache(next, snapshot);
      update({
        endpoint: next?.endpoint ?? null,
        snapshot,
        canWrite: checked?.canWrite ?? false,
        status: next ? "ready" : "unconfigured",
        answered: next ? number : state.answered,
      });
      platform.refreshCompanions?.();
      return null;
    } catch {
      return "storage";
    } finally {
      if (config && state.status === "loading") refreshAfterSave = true;
      finishSave();
    }
  }

  async function setMembership(
    id: string,
    member: SpaceMember,
    action: "add" | "remove",
  ): Promise<MembershipError | null> {
    if (state.isSaving) return "busy";
    const current = config;
    const shown = state.snapshot;
    if (!current || state.canWrite === false) return "read-only";
    if (!shown) return "unavailable";
    beginSave();
    try {
      const sendId = platform.newCacheId();
      const latest = async () => {
        const number = ++requests;
        const read = await fetchSnapshot(platform, current);
        if (typeof read === "string") {
          update({ status: "stale", ...(read === "invalid-token" ? { canWrite: false } : {}) });
          return read === "invalid-token" ? ("read-only" as const) : read;
        }
        const space = read.snapshot.spaces.find(
          (entry) => entry.id === id && !entry.rest && !entry.temporary,
        );
        const asWanted = space && listsMember(space, member) === (action === "add");
        return { ...read, number, space, asWanted };
      };
      for (let attempt = 0; attempt <= 3; attempt++) {
        const read = await latest();
        if (typeof read === "string") return read;
        const { snapshot, version, canWrite, number, space } = read;
        const finish = (error: MembershipError | null) => {
          show(current, snapshot, canWrite, number);
          return error;
        };
        if (!canWrite) return finish("read-only");
        if (!space) return finish("gone");
        if (read.asWanted) return finish(null);
        if (
          member.field === "projectKeys" &&
          (shown.projectGrouping !== snapshot.projectGrouping ||
            !Equal.equals(shown.projectGroupingOverrides, snapshot.projectGroupingOverrides))
        )
          return finish("conflict");
        if (attempt === 3) return finish("conflict");
        if (!read.versionsRequired || !version) return finish("unversioned");
        const spaces = changeMembership(snapshot.spaces, id, member, action);
        const content = { ...snapshot, spaces };
        const response = await timed(new AbortController(), (signal) =>
          platform.request(current.endpoint, {
            method: "PUT",
            credentials: "omit",
            redirect: "error",
            signal,
            headers: {
              Authorization: `Bearer ${current.token}`,
              "Content-Type": "application/json",
              "If-Match": `"${version}"`,
              "Spaces-Send": `${current.cacheId}.${sendId}`,
            },
            body: JSON.stringify(content),
          }),
        );
        void response?.body?.cancel().catch(() => {});
        if (!response || response.redirected || response.status >= 500) break;
        if (response.status === 204) {
          show(current, content, true, number);
          return null;
        }
        if (response.status === 401) {
          update({ canWrite: false });
          return "read-only";
        }
        if (response.status !== 412) return "unavailable";
      }
      // A lost answer can hide a successful write that another device has already reversed.
      const check = await latest();
      if (typeof check === "string") return "unconfirmed";
      show(current, check.snapshot, check.canWrite, check.number);
      return check.asWanted ? null : "unconfirmed";
    } catch {
      return "unconfirmed";
    } finally {
      finishSave();
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    setMembership,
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
