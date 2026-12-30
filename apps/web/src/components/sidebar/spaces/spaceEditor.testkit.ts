// oxlint-disable effecttsgo/node-builtin-import -- the real sync service keeps its files on disk
// oxlint-disable-next-line t3code/namespace-node-imports -- a namespace can't be patched
import NodeFS from "node:fs";
import type * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type { SpaceContents } from "@tscode/shared/mobile-spaces/spaceEditing";
import { vi } from "vite-plus/test";

import { createMemoryStorage } from "~/lib/storage";
import { createSpaceServer } from "../../../../../../fork/mobile-sync/server";

/**
 * Whole devices against the real sync service: the app's own stores, with their storage and T3's
 * settings kept across restarts. Only the network and storage can be told to fail.
 */

/** Just what the app's profile store asks of IndexedDB, which Node doesn't have. */
function createProfileStorage(opened: () => void) {
  const kept = new Map<string, unknown>();
  const objectStore = () => ({
    get: (key: string) => ({ result: kept.get(key) }),
    put: (value: unknown, key: string) => kept.set(key, value),
    delete: (key: string) => kept.delete(key),
  });
  const transaction = () => {
    const tx = { objectStore, oncomplete: () => {} };
    queueMicrotask(() => tx.oncomplete());
    return tx;
  };
  return {
    kept,
    open: () => {
      opened();
      const request = { result: { transaction, close: () => {} }, onsuccess: () => {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}

// The service waits for the disk on every write, which is most of the time these tests would take.
const { writeFileSync } = NodeFS;
NodeFS.writeFileSync = (file, data, options) =>
  writeFileSync(file, data, typeof options === "object" ? { ...options, flush: false } : options);
NodeModule.syncBuiltinESMExports();

export const token = "b".repeat(64);
export const readToken = "a".repeat(64);
/** Of the service started last. */
export let directory: string;
export let endpoint: string;
let services: Array<{ readonly directory: string; readonly server: NodeHttp.Server }> = [];

export async function startService() {
  directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "space-editor-"));
  NodeFS.writeFileSync(NodePath.join(directory, "spaces.versions-required"), "");
  const server = createSpaceServer({
    SPACES_READ_TOKEN: readToken,
    SPACES_WRITE_TOKEN: token,
    SPACES_FILE: NodePath.join(directory, "spaces.json"),
  }).listen(0, "127.0.0.1");
  services.push({ directory, server });
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  endpoint = `http://127.0.0.1:${address.port}/spaces`;
}

export function stopServices() {
  for (const service of services) {
    service.server.closeAllConnections();
    service.server.close();
    NodeFS.rmSync(service.directory, { recursive: true, force: true });
  }
  services = [];
}

export function fakeTimers() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
}

/** Never the network of a device. */
const direct = globalThis.fetch;

export const served = async (
  name: "spaces" | "groups" | "superpins" | "nests" | "thread-icons" | "need-snoozes" = "spaces",
) => {
  const response = await direct(new URL(`/${name}`, endpoint), {
    headers: { Authorization: `Bearer ${readToken}` },
  });
  return { version: response.headers.get("ETag"), content: await response.json() };
};

async function modules() {
  const [editor, spaces, follow, nesting, menu, superpins, settings, sharing, follower, profile] =
    await Promise.all([
      import("./spaceEditor"),
      import("./sidebarSpacesStore"),
      import("./spaceFollow"),
      import("../nesting/groupNestingStore"),
      import("../nesting/groupMenuActions"),
      import("../superpin/superpinStore"),
      import("~/hooks/useSettings"),
      import("./spaceSharing"),
      import("./spaceFollower"),
      import("./spacePublisherProfile"),
    ]);
  return {
    ...(await import("../nesting/threadNestingStore")),
    ...(await import("../nesting/threadNestSync")),
    ...(await import("../../threadIcons/store")),
    ...(await import("./needSnoozeStore")),
    ...(await import("@t3tools/client-runtime/state/deleted-threads")),
    ...editor,
    ...spaces,
    ...follow,
    ...nesting,
    ...menu,
    ...superpins,
    ...settings,
    ...sharing,
    ...follower,
    ...profile,
  };
}

/** What the app's menu passes along, which also refuses an edit that has to wait. */
export const threadGroup = (id: string) => ({ id: id as ThreadGroup["id"], name: id });

export function newDevice(options: { olderService?: boolean; withoutIcons?: boolean } = {}) {
  const disk = createMemoryStorage();
  /** Runs once, while the app turns editing on or off. */
  let whileSwitching: (() => unknown) | undefined;
  const profiles = createProfileStorage(() => {
    const action = whileSwitching;
    whileSwitching = undefined;
    action?.();
  });
  let settings = DEFAULT_CLIENT_SETTINGS;
  let savesSettings = true;
  /** Which saves fail, by how many came before. */
  let fails: (count: number) => boolean = () => false;
  let saves = 0;
  let failed = false;
  const saving = () => {
    if (!fails(saves++)) return;
    failed = true;
    throw new Error("Storage is full");
  };
  /** `lost` drops the answer, `late` holds the request back as well. */
  let network: "ok" | "offline" | "lost" | "late" = "ok";
  const held: Array<() => Promise<Response>> = [];
  /** Each document as this device last read it, or as it was taken from it. */
  const known = new Map<string, unknown>();
  let reads = 0;
  /** Runs once, while the app waits for an answer. */
  let meanwhile: (() => unknown) | undefined;
  let afterNestRead: (() => unknown) | undefined;
  let events = new EventTarget();
  const page = {
    addEventListener(...args: Parameters<EventTarget["addEventListener"]>) {
      if (args[0] === "focus") events.addEventListener(...args);
    },
    removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) {
      if (args[0] === "focus") events.removeEventListener(...args);
    },
    isSecureContext: true,
    localStorage: {
      ...disk,
      setItem: (key: string, value: string) => {
        saving();
        disk.setItem(key, value);
      },
    },
    // The rest of the desktop app has nothing to say here.
    desktopBridge: new Proxy(
      {
        flushLocalStorage: async () => {},
        getClientSettings: async () => settings,
        setClientSettings: async (next: typeof settings) => {
          if (!savesSettings) {
            failed = true;
            throw new Error("Settings file is locked");
          }
          saving();
          settings = next;
        },
      },
      { get: (bridge, name) => Reflect.get(bridge, name) ?? (() => undefined) },
    ),
  };
  let app: Awaited<ReturnType<typeof modules>>;
  const send = globalThis.fetch;
  const use = () => {
    vi.stubGlobal("window", page);
    vi.stubGlobal("indexedDB", profiles);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (
        (options.olderService && (path === "/nests" || path === "/need-snoozes")) ||
        ((options.olderService || options.withoutIcons) && path === "/thread-icons")
      )
        throw new TypeError("no CORS");
      if (network === "offline") throw new TypeError("offline");
      if (init.method === "PUT" && network !== "ok") {
        const { signal: _signal, ...rest } = init;
        if (network === "late") held.push(() => send(url, rest));
        else await send(url, rest);
        throw new TypeError("no answer");
      }
      // A service that has just started can drop a kept connection. That isn't what is tested here.
      const read = init.method !== "PUT";
      const response = await send(url, init).catch((error) => {
        if (read) return send(url, init);
        throw error;
      });
      const name = path.slice(1);
      if (name === "thread-icons" || name === "need-snoozes") return response;
      if (name === "nests") {
        if (read) {
          const run = afterNestRead;
          afterNestRead = undefined;
          await run?.();
        }
        return response;
      }
      if (name === "spaces" && read && !new Headers(init.headers).has("Accept")) {
        if (!options.olderService && !options.withoutIcons) return response;
        const headers = new Headers(response.headers);
        if (options.olderService) headers.delete("Spaces-Nests");
        if (options.olderService) headers.delete("Spaces-Need-Snoozes");
        headers.delete("Spaces-Thread-Icons");
        return new Response(response.body, { status: response.status, headers });
      }
      if (response.status === 404) known.delete(name);
      if (response.status === 200) known.set(name, await response.clone().json());
      if (response.status === 204) known.set(name, JSON.parse(String(init.body)));
      reads += 1;
      const action = meanwhile;
      meanwhile = undefined;
      await action?.();
      return response;
    });
    return app;
  };
  return {
    use,
    /** Opens the app, as after a stop: only what was saved is still there. */
    async open() {
      events = new EventTarget();
      vi.clearAllTimers();
      fails = () => false;
      use();
      vi.resetModules();
      app = await modules();
      await app.ensureClientSettingsHydrated();
    },
    /** What `SpaceFollower` and `SpaceEditor` do when they mount, once the first round is over. */
    async start() {
      use().restartFollowing();
      use().restartSpaceEditing();
      await app.syncSpaces();
      await app.pendingNestSync();
    },
    async sync() {
      await use().syncSpaces();
      await app.pendingNestSync();
      return app.useSpaceEditing.getState().status;
    },
    async join() {
      await use().startSpaceEditing({ endpoint, token });
      return this.sync();
    },
    afterNestRead(action: () => unknown) {
      afterNestRead = action;
    },
    focus() {
      use();
      events.dispatchEvent(new Event("focus"));
    },
    network(next: typeof network) {
      network = next;
    },
    meanwhile(action: (() => unknown) | undefined) {
      meanwhile = action;
    },
    failSaves(which: typeof fails) {
      fails = which;
      saves = 0;
      failed = false;
    },
    /** Starts counting anew, so `hasFailed` is about what comes next. */
    countSaves() {
      saves = 0;
      failed = false;
    },
    saveSettings(works: boolean) {
      savesSettings = works;
    },
    hasFailed: () => failed,
    reads: () => reads,
    known: () => Object.fromEntries(known) as Partial<SpaceContents>,
    whileSwitching(action: (() => unknown) | undefined) {
      whileSwitching = action;
    },
    async deliverLate() {
      return Promise.all(held.splice(0).map(async (request) => (await request()).status));
    },
    names: () =>
      use()
        .useSidebarSpacesStore.getState()
        .spaces.map((space) => space.name),
    idOf: (name: string) =>
      use()
        .useSidebarSpacesStore.getState()
        .spaces.find((space) => space.name === name)!.id,
    async pick(side: "mine" | "theirs") {
      const { question } = use().useSpaceEditing.getState();
      await app.answerSpaces(side, question!);
      return app.useSpaceEditing.getState().status;
    },
    async putBack() {
      const { aside } = use().useSpaceEditing.getState();
      await app.putSpacesBack(aside!);
      return app.useSpaceEditing.getState().status;
    },
    /** The key no longer opens the saved token. */
    breakToken() {
      for (const [key, profile] of profiles.kept) {
        profiles.kept.set(key, { ...(profile as object), encrypted: new ArrayBuffer(0) });
      }
    },
    saved: () => settings,
  };
}
export type Device = ReturnType<typeof newDevice>;
