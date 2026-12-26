// Custom (tkstang/metas-panels)
import { create, createStore } from "zustand";
import { parseDetails, parseIndex, parseListing, type Details, type Listing } from "./contract";

const KEY = "tkstang:metas:reader";
export const MINUTE = 60_000;
const MiB = 1024 * 1024;

export function readerAddress(raw: string) {
  try {
    const url = new URL(raw.trim());
    const local = /^(?:localhost|127(?:\.\d+){3}|\[::1\])$/.test(url.hostname);
    if (
      (url.protocol !== "https:" && !(url.protocol === "http:" && local)) ||
      url.username ||
      url.password ||
      /[?#]/.test(url.href)
    )
      return null;
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}
export const validToken = (token: string) => /^metas_reader_[\x21-\x7e]+$/.test(token);

function readSettings() {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (
      value &&
      typeof value === "object" &&
      "address" in value &&
      typeof value.address === "string"
    ) {
      const address = readerAddress(value.address);
      if (address)
        return {
          address,
          token:
            "token" in value && typeof value.token === "string" && validToken(value.token)
              ? value.token
              : "",
        };
    }
  } catch {
    /* Storage can be unavailable. Never log a decoder error with credentials. */
  }
  return { address: "", token: "" };
}
let credentials = readSettings();
let generation = 0;
let controller = new AbortController();

export function saveSettings(raw: string, replacement?: string) {
  const address = raw.trim() ? readerAddress(raw) : "";
  if (address === null || (replacement && (!address || !validToken(replacement)))) return false;
  const saved = readSettings();
  const token = replacement ?? (saved.address === address ? saved.token : "");
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ address, token }));
  } catch {
    return false;
  }
  reset({ address, token }, false);
  return true;
}

async function bounded(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return new Blob(chunks, { type: response.headers.get("content-type") ?? "" });
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

// The listener has four slots shared by all devices. Hold ours through the body read.
let freeSlots = 2;
const queue: Array<() => void> = [];
async function limited(read: () => Promise<void>) {
  if (freeSlots > 0) freeSlots--;
  else await new Promise<void>((resolve) => queue.push(resolve));
  try {
    await read();
  } finally {
    const next = queue.shift();
    if (next) next();
    else freeSlots++;
  }
}

type Failure = "away" | "missing" | "large";
export interface Answer<T> {
  data: T | null;
  at: string | null;
  failure: Failure | null;
}
function resource<T>(path: string, parse: (body: Blob) => Promise<T | null>, limit = 4 * MiB) {
  const store = createStore<Answer<T>>(() => ({ data: null, at: null, failure: null }));
  const owner = generation;
  let lastTry = -Infinity;
  let revision: number | undefined;
  let pending: Promise<void> | null = null;

  async function fetchOne() {
    try {
      if (owner !== generation) return;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const request = () =>
        fetch(credentials.address + "/reader/v1/metas" + path, {
          method: "GET",
          headers: { Authorization: "Bearer " + credentials.token },
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          redirect: "error",
          signal,
        });
      let response = await request();
      if (response.status === 503 && owner === generation) {
        await response.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, 750));
        if (owner !== generation) return;
        signal.throwIfAborted();
        response = await request();
      }
      if (owner !== generation) return;
      if (!response.ok) {
        void response.body?.cancel();
        if (response.status === 401) return reset(credentials, true);
        store.setState({
          failure: response.status === 413 ? "large" : response.status === 404 ? "missing" : "away",
        });
        return;
      }
      const body = await bounded(response, limit);
      const data = body && (await parse(body));
      if (owner !== generation) return;
      if (data === null) {
        store.setState({ failure: body ? "away" : "large" });
        return;
      }
      store.setState({ data, at: new Date().toISOString(), failure: null });
    } catch {
      if (owner === generation) store.setState({ failure: "away" });
    }
  }

  // Browser timers can fire a little early. Join in-flight reads without scheduling another.
  const waitMs = () => (pending ? 0 : Math.max(0, lastTry + MINUTE - 1_000 - Date.now()));

  async function load(nextRevision?: number, force = false): Promise<void> {
    if (!credentials.token || owner !== generation || useReader.getState().refused) return;
    if (pending) {
      await pending;
      if (nextRevision !== revision) await load(nextRevision);
      return;
    }
    if (
      !force &&
      nextRevision === revision &&
      (waitMs() > 0 || (path && store.getState().data && !store.getState().failure))
    )
      return;
    lastTry = Date.now();
    revision = nextRevision;
    pending = limited(fetchOne).finally(() => {
      pending = null;
    });
    await pending;
  }
  return { store, load, waitMs };
}
export type Resource<T> = ReturnType<typeof resource<T>>;

function json<T>(path: string, parse: (value: unknown) => T | null) {
  return resource(path, async (body) => parse(JSON.parse(await body.text())));
}
function cache<T>(limit: number) {
  const items = new Map<string, Resource<T>>();
  controller.signal.addEventListener(
    "abort",
    () => {
      for (const resource of items.values())
        resource.store.setState(resource.store.getInitialState());
      items.clear();
    },
    { once: true },
  );
  return (key: string, make: () => Resource<T>) => {
    const existing = items.get(key);
    if (existing) return existing;
    const item = make();
    if (items.size >= limit) items.delete(items.keys().next().value!);
    items.set(key, item);
    return item;
  };
}

function snapshot(refused: boolean) {
  const details = cache<Details>(64);
  const listings = cache<Listing>(12);
  const files = cache<Blob | string>(24);
  const index = json("", parseIndex);
  controller.signal.addEventListener(
    "abort",
    () => index.store.setState(index.store.getInitialState()),
    { once: true },
  );
  return {
    generation,
    address: credentials.address,
    hasToken: !!credentials.token,
    refused,
    index,
    details: (id: string) =>
      details(id, () => json("/" + encodeURIComponent(id), (value) => parseDetails(value, id))),
    listing: (id: string, commit: string, records = false) => {
      const route =
        "/" +
        encodeURIComponent(id) +
        "/files?commit=" +
        encodeURIComponent(commit) +
        (records ? "&dir=records" : "");
      return listings(route, () => json(route, (value) => parseListing(value, commit, records)));
    },
    file: (id: string, commit: string, path: string) => {
      const route = "/" + encodeURIComponent(id) + "/file?" + new URLSearchParams({ commit, path });
      return files(route, () =>
        resource<Blob | string>(
          route,
          async (body) =>
            /\.(?:png|jpe?g|gif|webp)$/i.test(path) &&
            /^image\/(?:png|jpeg|gif|webp)$/i.test(body.type)
              ? body
              : body.text(),
          MiB,
        ),
      );
    },
  };
}
export const useReader = create(() => snapshot(false));

function reset(next: typeof credentials, refused: boolean) {
  generation++;
  controller.abort();
  controller = new AbortController();
  credentials = next;
  useReader.setState(snapshot(refused), true);
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) reset(readSettings(), false);
  });
