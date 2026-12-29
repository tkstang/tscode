import {
  parseGroupLinks,
  withGroupLink,
  canPutInside,
  liveGroupLinks,
  type GroupLinksDocument,
} from "./groupLinks.ts";
import {
  parseSuperpins,
  placeSuperpin,
  MAX_SUPERPINS,
  type SuperpinsDocument,
} from "./superpins.ts";
import {
  uniqueSpaceName,
  withSpaceColors,
  orderSpaces,
  takeGroups,
  type TakenGroup,
} from "./spaceCreation.ts";
import { acceptedSends, readVersion, type SpaceDocument } from "./spaceEditing.ts";
import {
  canonicalSpaces,
  hiddenKeys,
  changeMembership,
  listsMember,
  type SpaceMember,
} from "./spaceMembership.ts";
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
  | "limit"
  | "group-limit"
  | "in-use"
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
  readonly adoptGroups?: (next: GroupLinksDocument) => void;
  readonly adoptSuperpins?: (next: SuperpinsDocument) => void;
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
  missingDocument?: object,
): Promise<
  | { readonly json: unknown; readonly headers: Headers; readonly missing?: boolean }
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
    if (response.status === 404)
      return missingDocument
        ? { json: missingDocument, headers: response.headers, missing: true }
        : "missing";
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

  // Each attempt reads this document's own version. A transformation returns the
  // original object when the intent is already satisfied, including on read-back.
  async function write<T extends object>(
    document: SpaceDocument,
    parse: (value: unknown) => T | null,
    empty: T | undefined,
    edit: (value: T, shown: SpaceSnapshot) => T | MembershipError,
    adopt: (value: T, canWrite: boolean, number: number) => void,
    committed?: (before: T) => void,
  ): Promise<MembershipError | null> {
    if (state.isSaving) return "busy";
    const current = config;
    const shown = state.snapshot;
    if (!current || state.canWrite === false) return "read-only";
    if (!shown) return "unavailable";
    const url = current.endpoint.replace(/\/spaces$/u, "/" + document);
    if (document !== "spaces" && request) refreshAfterSave = true;
    beginSave();
    try {
      const send = `${current.cacheId}.${platform.newCacheId()}`;
      let unanswered: T | undefined;
      const latest = async () => {
        const number = ++requests;
        const found = await timed(new AbortController(), (signal) =>
          fetchDocument(platform.request, url, current.token, signal, empty),
        );
        if (!found || typeof found === "string") {
          update({
            ...(document === "spaces" ? { status: "stale" } : {}),
            ...(found === "invalid-token" ? { canWrite: false } : {}),
          });
          return found === "invalid-token"
            ? ("read-only" as const)
            : (found ?? ("unavailable" as const));
        }
        const snapshot = parse(found.json);
        if (!snapshot) {
          if (document === "spaces") update({ status: "stale" });
          return "damaged" as const;
        }
        return {
          snapshot,
          number,
          canWrite: found.headers.has("Spaces-Accepted"),
          accepted: acceptedSends(found.headers).includes(send),
          missing: found.missing,
          version: readVersion(found.headers),
          versionsRequired: found.headers.get("Spaces-Versions") === "required",
        };
      };
      for (let attempt = 0; attempt <= 3; attempt++) {
        const read = await latest();
        if (typeof read === "string") return read;
        const { snapshot, version, canWrite, number } = read;
        const finish = (error: MembershipError | null) => {
          adopt(snapshot, canWrite, number);
          return error;
        };
        if (!canWrite) return finish("read-only");
        const content = edit(snapshot, shown);
        if (typeof content === "string") return finish(content);
        if (content === snapshot) return finish(null);
        if (attempt === 3) return finish("conflict");
        if (!read.versionsRequired || (!version && !read.missing)) return finish("unversioned");
        if (!parse(content)) return finish("damaged");
        const response = await timed(new AbortController(), (signal) =>
          platform.request(url, {
            method: "PUT",
            credentials: "omit",
            redirect: "error",
            signal,
            headers: {
              Authorization: `Bearer ${current.token}`,
              "Content-Type": "application/json",
              ...(read.missing ? { "If-None-Match": "*" } : { "If-Match": `"${version}"` }),
              "Spaces-Send": send,
            },
            body: JSON.stringify(content),
          }),
        );
        void response?.body?.cancel().catch(() => {});
        if (!response || response.redirected || response.status >= 500) {
          unanswered = snapshot;
          break;
        }
        if (response.status === 204) {
          adopt(content, true, number);
          committed?.(snapshot);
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
      adopt(check.snapshot, check.canWrite, check.number);
      if (edit(check.snapshot, shown) !== check.snapshot) return "unconfirmed";
      // Seeing the requested state alone does not mean this device changed it.
      if (unanswered && check.accepted) committed?.(unanswered);
      return null;
    } catch {
      return "unconfirmed";
    } finally {
      finishSave();
    }
  }

  function editSpaces(
    edit: (value: SpaceSnapshot, shown: SpaceSnapshot) => SpaceSnapshot | MembershipError,
  ) {
    return write("spaces", parseSpaceSnapshot, undefined, edit, (snapshot, canWrite, number) => {
      if (config) show(config, snapshot, canWrite, number);
    });
  }

  function groupingChanged(shown: SpaceSnapshot, snapshot: SpaceSnapshot) {
    return (
      shown.projectGrouping !== snapshot.projectGrouping ||
      !Equal.equals(shown.projectGroupingOverrides, snapshot.projectGroupingOverrides)
    );
  }

  function setMembership(id: string, member: SpaceMember, action: "add" | "remove") {
    return editSpaces((snapshot, shown) => {
      const space = snapshot.spaces.find(
        (entry) => entry.id === id && !entry.rest && !entry.temporary,
      );
      if (!space) return "gone";
      if (listsMember(space, member) === (action === "add")) return snapshot;
      if (member.field === "projectKeys" && groupingChanged(shown, snapshot)) return "conflict";
      return { ...snapshot, spaces: changeMembership(snapshot.spaces, id, member, action) };
    });
  }

  function createSpace(name: string, member: SpaceMember, groups: readonly TakenGroup[] = []) {
    const id = platform.newCacheId();
    return editSpaces((snapshot, shown) => {
      const existing = snapshot.spaces.find((space) => space.id === id);
      if (existing) return listsMember(existing, member) ? snapshot : "conflict";
      if (!name.trim() || (member.field === "projectKeys" && groupingChanged(shown, snapshot)))
        return "conflict";
      const space = {
        id,
        name: uniqueSpaceName(snapshot.spaces, name.trim()),
        projectKeys: [],
        [member.field]: [member.key],
      };
      const added = withSpaceColors(orderSpaces([...snapshot.spaces, space]));
      return { ...snapshot, spaces: canonicalSpaces(takeGroups(added, id, groups)) };
    });
  }

  function setGroupLink(
    id: string,
    outerId: string | null,
    shown: GroupLinksDocument["outer"],
    live: () => ReadonlySet<string>,
    empty?: () => boolean,
  ) {
    return write<GroupLinksDocument>(
      "groups",
      parseGroupLinks,
      { version: 1, outer: {} },
      (snapshot) => {
        if (empty && !empty()) return "in-use";
        const current = snapshot.outer[id] ?? null;
        if (current === outerId) return snapshot;
        const known = live();
        if (
          current !== (shown[id] ?? null) ||
          (outerId !== null &&
            (!known.has(outerId) ||
              !canPutInside(liveGroupLinks(snapshot.outer, known), id, outerId)))
        )
          return "conflict";
        const outer = withGroupLink(snapshot.outer, id, outerId);
        if (outer === snapshot.outer) return "group-limit";
        // A link to a group this phone hasn't loaded can be a concurrent edit on another Mac.
        for (const [child, parent] of Object.entries(snapshot.outer)) {
          if (child !== id && outer[child] === undefined && shown[child] !== parent)
            return "conflict";
        }
        return { version: 1, outer };
      },
      (groups, canWrite) => {
        platform.adoptGroups?.(groups);
        update({ canWrite });
      },
    );
  }
  function listSubgroup(
    id: string,
    outerId: string,
    cleanup?: { added: readonly string[]; empty: () => boolean },
  ) {
    return editSpaces((snapshot) => {
      if (cleanup && !cleanup.empty()) return "in-use";
      const removeFrom = cleanup?.added;
      const member = { field: "groupIds", key: id } as const;
      let spaces = snapshot.spaces;
      for (const space of snapshot.spaces) {
        const applies = removeFrom
          ? removeFrom.includes(space.id)
          : space.groupIds?.includes(outerId);
        if (applies && listsMember(space, member) === !!removeFrom)
          spaces = changeMembership(spaces, space.id, member, removeFrom ? "remove" : "add");
      }
      return spaces === snapshot.spaces ? snapshot : { ...snapshot, spaces };
    });
  }

  function setSuperpins(
    keys: readonly string[],
    pinned: boolean,
    before?: readonly string[],
    committed?: (pins: SuperpinsDocument) => void,
  ) {
    return write<SuperpinsDocument>(
      "superpins",
      parseSuperpins,
      { version: 1, threadKeys: [] },
      (snapshot) => {
        const next = pinned
          ? keys.reduce((current, key) => placeSuperpin(current, key, before), snapshot.threadKeys)
          : snapshot.threadKeys.filter((key) => !keys.includes(key));
        if (next.length > MAX_SUPERPINS) return "limit";
        return Equal.equals(next, snapshot.threadKeys)
          ? snapshot
          : { version: 1, threadKeys: next };
      },
      (pins, canWrite) => {
        platform.adoptSuperpins?.(pins);
        update({ canWrite });
      },
      committed,
    );
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    setHidden(
      field: "hiddenThreadKeys" | "hiddenProjectKeys",
      keys: readonly string[],
      hidden: boolean,
    ) {
      return editSpaces((snapshot) => {
        const next = hiddenKeys(snapshot[field], keys, hidden);
        return Equal.equals(next, snapshot[field]) ? snapshot : { ...snapshot, [field]: next };
      });
    },
    setGroupLink,
    listSubgroup,
    async removeSubgroup(
      id: string,
      outerId: string,
      added: readonly string[],
      live: () => ReadonlySet<string>,
      empty: () => boolean,
    ) {
      const unlist = await listSubgroup(id, outerId, { added, empty });
      if (unlist) return unlist;
      const unlink = await setGroupLink(id, null, { [id]: outerId }, live, empty);
      // A thread can arrive between the two document writes.
      if (unlink === "in-use") return (await listSubgroup(id, outerId)) ?? unlink;
      return unlink;
    },
    setSuperpins,
    async removeSuperpins(keys: readonly string[]) {
      let before: readonly string[] = [];
      const error = await setSuperpins(keys, false, undefined, (pins) => {
        before = pins.threadKeys;
      });
      return { error, before, removed: before.filter((key) => keys.includes(key)) };
    },
    setMembership,
    createSpace,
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
