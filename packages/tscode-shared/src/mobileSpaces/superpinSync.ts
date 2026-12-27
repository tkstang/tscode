// Custom (tkstang/mobile): the threads superpinned on the Mac, read beside its Spaces from the same
// service. They come second, so nothing here can hold up or break Space sync.
import { fetchDocument, type DocumentRequest } from "./spaceSync.ts";
import { parseSuperpins } from "./superpins.ts";

const requestTimeoutMs = 15_000;
const none: readonly string[] = [];

export interface SuperpinPlatform {
  readonly request: DocumentRequest;
  /** Where Spaces are read from now, and with what; null while Space sync is off. */
  readonly source: () => { readonly endpoint: string; readonly token: string } | null;
  readonly readCache: () => string | null;
  readonly writeCache: (value: string | null) => void;
}

export function createSuperpinSync(platform: SuperpinPlatform) {
  const listeners = new Set<() => void>();
  let keys = none;
  let endpoint: string | null = null;
  let active: AbortController | null = null;

  function show(next: readonly string[]) {
    if (next.length === keys.length && next.every((key, index) => key === keys[index])) return;
    keys = next;
    for (const listener of listeners) listener();
  }

  /** The last good list of this service, never another one's. */
  function cached(from: string): readonly string[] {
    try {
      const value: unknown = JSON.parse(platform.readCache() ?? "null");
      if (typeof value !== "object" || value === null) return none;
      if (!("endpoint" in value) || value.endpoint !== from || !("superpins" in value)) return none;
      return parseSuperpins(value.superpins)?.threadKeys ?? none;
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
      return show(none);
    }
    if (source.endpoint !== endpoint) {
      endpoint = source.endpoint;
      show(cached(endpoint));
    }
    const controller = new AbortController();
    active = controller;
    // oxlint-disable-next-line effecttsgo/global-timers -- Bound the native fetch lifetime to its AbortController.
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const found = await fetchDocument(
        platform.request,
        source.endpoint.replace(/\/spaces$/u, "/superpins"),
        source.token,
        controller.signal,
      );
      if (active !== controller) return;
      const superpins =
        found === "missing"
          ? { version: 1 as const, threadKeys: none }
          : found && parseSuperpins(found.json);
      if (!superpins) return;
      store(JSON.stringify({ endpoint: source.endpoint, superpins }));
      show(superpins.threadKeys);
    } catch {
      // Keeps the last good list. Native errors can contain connection details.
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
    getKeys: () => keys,
    refresh,
  };
}
