import { fetchDocument, type DocumentRequest } from "./spaceSync.ts";

const requestTimeoutMs = 15_000;

export interface CompanionPlatform {
  readonly request: DocumentRequest;
  /** Where Spaces are read from now, and with what; null while Space sync is off. */
  readonly source: () => { readonly endpoint: string; readonly token: string } | null;
  readonly readCache: () => string | null;
  readonly writeCache: (value: string | null) => void;
}

/** Read a document beside Spaces independently, so its failure never holds up the other reads. */
export function createCompanionSync<T extends object>(
  platform: CompanionPlatform,
  name: "groups" | "superpins" | "nests",
  parse: (value: unknown) => T | null,
  none: T,
) {
  const listeners = new Set<() => void>();
  let document = none;
  let confirmed = false;
  let endpoint: string | null = null;
  let active: AbortController | null = null;

  function show(next: T, read = true) {
    const changed = next !== document && JSON.stringify(next) !== JSON.stringify(document);
    if (!changed && confirmed === read) return;
    if (changed) document = next;
    confirmed = read;
    for (const listener of listeners) listener();
  }

  /** The last good list of this service, never another one's. */
  function cached(from: string): T {
    try {
      const value: unknown = JSON.parse(platform.readCache() ?? "null");
      if (typeof value !== "object" || value === null) return none;
      if (!("endpoint" in value) || value.endpoint !== from) return none;
      return parse(Reflect.get(value, name)) ?? none;
    } catch {
      return none;
    }
  }

  function store(value: string | null) {
    try {
      platform.writeCache(value);
    } catch {
      // The list in memory still works.
    }
  }

  async function refresh() {
    active?.abort();
    active = null;
    const source = platform.source();
    if (source === null) {
      if (endpoint !== null) store(null);
      endpoint = null;
      return show(none, false);
    }
    if (source.endpoint !== endpoint) {
      endpoint = source.endpoint;
      show(cached(endpoint), false);
    }
    const controller = new AbortController();
    active = controller;
    // oxlint-disable-next-line effecttsgo/global-timers -- Bound the native fetch lifetime to its AbortController.
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const found = await fetchDocument(
        platform.request,
        source.endpoint.replace(/\/spaces$/u, `/${name}`),
        source.token,
        controller.signal,
      );
      if (active !== controller) return;
      const next =
        found === "missing" ? none : typeof found === "string" ? null : parse(found.json);
      if (!next) return show(document, false);
      store(JSON.stringify({ endpoint: source.endpoint, [name]: next }));
      show(next);
    } catch {
      // Keeps the last good list. Native errors can contain connection details.
      if (active === controller) show(document, false);
    } finally {
      clearTimeout(timeout);
      if (active === controller) active = null;
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => document,
    isConfirmed: () => confirmed,
    adopt(next: T) {
      active?.abort();
      active = null;
      const source = platform.source();
      if (!source) return;
      endpoint = source.endpoint;
      store(JSON.stringify({ endpoint, [name]: next }));
      show(next);
    },
    refresh,
  };
}
