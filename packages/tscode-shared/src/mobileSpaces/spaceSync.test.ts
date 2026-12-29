import type { SpaceSnapshot } from "./snapshot.ts";
import { expect, it, vi } from "vite-plus/test";

import { createCompanionSync } from "./companionSync.ts";
import { parseGroupLinks } from "./groupLinks.ts";
import { createSpaceSync, type SpaceSyncStatus } from "./spaceSync.ts";

const endpoint = "https://spaces.example.test/spaces";
const token = "fixture-phone-token";

function setup(refreshCompanions = () => {}) {
  const request = vi.fn<Parameters<typeof createSpaceSync>[0]["request"]>();
  const disk = { settings: null as string | null, cache: null as string | null, failCache: false };
  let cacheSequence = 0;
  const open = () =>
    createSpaceSync({
      request,
      refreshCompanions,
      async readSettings() {
        return disk.settings;
      },
      async writeSettings(value) {
        disk.settings = value;
      },
      readCache: () => disk.cache,
      writeCache(value) {
        if (disk.failCache) throw new Error("Could not update the cache");
        disk.cache = value;
      },
      newCacheId: () => `cache-${++cacheSequence}`,
    });
  return { sync: open(), open, request, disk };
}

function snapshot(name = "Work"): SpaceSnapshot {
  return {
    version: 1,
    spaces: [{ id: "work", name, projectKeys: [] }],
    hiddenRules: [],
    hiddenProjectKeys: [],
    hiddenThreadKeys: [],
    automationsSpaceEnabled: false,
    projectGrouping: "repository",
    projectGroupingOverrides: {},
  };
}

async function waitForStatus(sync: ReturnType<typeof createSpaceSync>, status: SpaceSyncStatus) {
  if (sync.getSnapshot().status === status) return;
  await new Promise<void>((resolve) => {
    const unsubscribe = sync.subscribe(() => {
      if (sync.getSnapshot().status !== status) return;
      unsubscribe();
      resolve();
    });
  });
}

it("sends no request before opt-in and rejects insecure or credential-bearing URLs", async () => {
  const { sync, disk, request } = setup();
  await sync.refresh();
  expect(sync.getSnapshot().status).toBe("unconfigured");
  for (const unsafe of [
    "http://spaces.example.test/spaces",
    "http://localhost.spaces.example.test/spaces",
    "https://user:secret@spaces.example.test/spaces",
    `${endpoint}?credential=secret`,
    "https://spaces.example.test/",
  ]) {
    expect(await sync.configure(unsafe, token)).toBe("invalid-endpoint");
  }
  expect(disk.settings).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("uses a separate bearer GET without following redirects or sending cookies", async () => {
  const { sync, disk, request } = setup();
  const local = "http://127.0.0.1:8787/spaces";
  request.mockResolvedValue(Response.redirect("https://other.example.test/spaces"));
  expect(await sync.configure(local, token)).toBe("unavailable");
  expect(disk.settings).toBeNull();
  expect(request).toHaveBeenCalledExactlyOnceWith(
    local,
    expect.objectContaining({
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      credentials: "omit",
      redirect: "error",
    }),
  );
  expect(disk.cache).toBeNull();
  expect(JSON.stringify(sync.getSnapshot())).not.toContain(token);
});

it("keeps the last valid snapshot through an invalid refresh and updates it after reconnect", async () => {
  const { sync, open, disk, request } = setup();
  request.mockResolvedValueOnce(Response.json(snapshot()));
  expect(await sync.configure(endpoint, token)).toBeNull();
  await waitForStatus(sync, "ready");
  const cached = disk.cache;
  expect(cached).not.toBeNull();
  expect(cached).not.toContain(token);

  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  request.mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  });
  const restarted = open();
  const refresh = restarted.refresh();
  await started.promise;
  expect(restarted.getSnapshot()).toMatchObject({
    status: "stale",
    snapshot: snapshot(),
    isRefreshing: true,
  });
  pending.resolve(Response.json({ ...snapshot(), version: 2 }));
  await refresh;
  expect(restarted.getSnapshot()).toMatchObject({
    status: "stale",
    snapshot: snapshot(),
    isRefreshing: false,
  });
  expect(disk.cache).toBe(cached);

  request.mockResolvedValueOnce(Response.json(snapshot("Renamed")));
  restarted.connectionChanged("t3-host-reconnected");
  await waitForStatus(restarted, "ready");
  expect(restarted.getSnapshot().snapshot?.spaces[0]?.name).toBe("Renamed");
});

it("does not apply an old request or read an old cache after rotating the bearer", async () => {
  const { sync, open, disk, request } = setup();
  request.mockResolvedValueOnce(Response.json(snapshot()));
  await sync.configure(endpoint, token);
  await waitForStatus(sync, "ready");
  disk.failCache = true;

  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<AbortSignal | null | undefined>();
  request.mockImplementationOnce((_url, init) => {
    started.resolve(init?.signal);
    return pending.promise;
  });
  const oldRefresh = sync.refresh();
  const signal = await started.promise;

  const saved = { ...disk };
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  expect(await sync.configure("https://other.example.test/spaces", "bad")).toBe("invalid-token");
  expect(disk).toEqual(saved);
  expect(sync.getSnapshot().snapshot).toEqual(snapshot());
  expect(sync.revealReadToken()).toBe(token);
  request.mockResolvedValueOnce(Response.json({ ...snapshot(), version: 2 }));
  expect(await sync.configure(endpoint, "replacement-token")).toBe("damaged");
  expect(disk).toEqual(saved);
  request.mockResolvedValueOnce(Response.json(snapshot("Replacement")));
  expect(await sync.configure(endpoint, "replacement-token")).toBeNull();
  expect(signal?.aborted).toBe(true);
  pending.resolve(Response.json(snapshot("Obsolete")));
  await oldRefresh;
  expect(sync.getSnapshot().snapshot).toEqual(snapshot("Replacement"));
  // A cache write that didn't stick must never expose the old service's Spaces.
  expect(disk.cache).toBe(saved.cache);
  request.mockRejectedValue(new Error("publisher unavailable"));

  const restarted = open();
  await restarted.refresh();
  expect(restarted.getSnapshot()).toMatchObject({ status: "unavailable", snapshot: null });
  expect(restarted.revealReadToken()).toBe("replacement-token");
  expect(JSON.stringify(restarted.getSnapshot())).not.toContain("replacement-token");
  expect(await restarted.configure("https://other.example.test/spaces", "")).toBe("invalid-token");
  expect(restarted.getSnapshot().endpoint).toBe(endpoint);
  expect(restarted.revealReadToken()).toBe("replacement-token");
});

it("removes the cached snapshot and stops requests after disconnect", async () => {
  const { sync, open, disk, request } = setup();
  request.mockResolvedValueOnce(Response.json(snapshot()));
  await sync.configure(endpoint, token);
  await waitForStatus(sync, "ready");
  expect(await sync.disconnect()).toBeNull();
  expect(sync.revealReadToken()).toBeNull();
  expect(sync.getSnapshot()).toMatchObject({ status: "unconfigured", snapshot: null });
  expect(disk.cache).toBeNull();
  expect(disk.settings).toBeNull();
  await open().refresh();
  expect(request).toHaveBeenCalledTimes(1);
});

it("counts only an answer to a request made after confirm, for voice", async () => {
  const { sync, request } = setup();
  request.mockResolvedValueOnce(Response.json(snapshot()));
  await sync.configure(endpoint, token);
  const answers: ((response: Response) => void)[] = [];
  request.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  const old = sync.refresh();
  await vi.waitFor(() => expect(answers).toHaveLength(1));

  const shown: (string | undefined)[] = [];
  sync.subscribe(() => shown.push(sync.getSnapshot().snapshot?.spaces[0]?.name));
  // The first request may have read the rules before the latest change on the Mac.
  const needed = sync.confirm();
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[0]?.(Response.json(snapshot("Old")));
  answers[1]?.(Response.json(snapshot("New")));
  await old;
  await vi.waitFor(() => expect(sync.getSnapshot().answered).toBeGreaterThanOrEqual(needed));
  expect(shown.at(-1)).toBe("New");
  expect(shown).not.toContain("Old");

  // Off, or unreachable: a cached copy never counts.
  request.mockRejectedValue(new Error("offline"));
  const later = sync.confirm();
  await waitForStatus(sync, "stale");
  expect(sync.getSnapshot().answered).toBeLessThan(later);
});

it("refreshes links through a token change and retries even while Spaces stays unavailable", async () => {
  const links = { version: 1, outer: { models: "compute" } };
  const groupRequest = vi.fn<Parameters<typeof createSpaceSync>[0]["request"]>();
  let reading: Promise<void> | undefined;
  const { sync, request } = setup(() => {
    reading = groups.refresh();
  });
  const groups = createCompanionSync(
    {
      request: groupRequest,
      source: () => {
        const token = sync.revealReadToken();
        return token ? { endpoint, token } : null;
      },
      readCache: () => null,
      writeCache: () => {},
    },
    "groups",
    parseGroupLinks,
    { version: 1, outer: {} },
  );
  request
    .mockResolvedValueOnce(Response.json(snapshot()))
    .mockResolvedValueOnce(Response.json(snapshot()))
    .mockImplementation(async () => new Response(null, { status: 503 }));
  groupRequest.mockResolvedValueOnce(Response.json(links));
  await sync.configure(endpoint, token);
  await reading;
  expect(groups.getSnapshot()).toEqual(links);

  groupRequest.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await sync.configure(endpoint, "replacement-token");
  await reading;
  expect(groupRequest.mock.lastCall?.[1].headers).toMatchObject({
    Authorization: "Bearer replacement-token",
  });
  expect(groups.getSnapshot().outer).toEqual({});

  groupRequest.mockResolvedValueOnce(Response.json(links));
  await sync.refresh();
  expect(sync.getSnapshot().status).toBe("stale");
  await reading;
  expect(groups.getSnapshot()).toEqual(links);
  await sync.disconnect();
  expect(groups.getSnapshot().outer).toEqual({});
});

it("checks a cached token on use and never writes when versions are optional", async () => {
  const { sync, request, open } = setup();
  const headers = { "Spaces-Accepted": "", ETag: '"v1"', "Spaces-Versions": "required" };
  request.mockResolvedValueOnce(Response.json(snapshot(), { headers }));
  await sync.configure(endpoint, token);
  const restarted = open();
  request.mockRejectedValue(new Error("offline"));
  await restarted.refresh();
  expect(restarted.getSnapshot()).toMatchObject({ canWrite: null, snapshot: snapshot() });
  const add = () => restarted.setMembership("work", { field: "projectKeys", key: "tool" }, "add");
  expect(await add()).toBe("unavailable");
  request.mockResolvedValueOnce(
    Response.json(snapshot(), { headers: { ...headers, "Spaces-Versions": "optional" } }),
  );
  expect(await add()).toBe("unversioned");
  expect(restarted.getSnapshot().canWrite).toBe(true);
  expect(request.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
});

it("never lets a pending refresh erase a confirmed membership or shows it before confirmation", async () => {
  const { sync, disk, request } = setup();
  const published = () =>
    Response.json(snapshot(), {
      headers: { "Spaces-Accepted": "", ETag: '"v1"', "Spaces-Versions": "required" },
    });
  request.mockResolvedValueOnce(published());
  await sync.configure(endpoint, token);

  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  const writing = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  request
    .mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    })
    .mockResolvedValueOnce(published())
    .mockImplementationOnce(() => {
      writing.resolve();
      return reply.promise;
    });
  const older = sync.refresh();
  await started.promise;
  const member = { field: "projectKeys", key: "tool" } as const;
  const change = sync.setMembership("work", member, "add");
  await writing.promise;
  expect(sync.getSnapshot().snapshot).toEqual(snapshot());
  expect(await sync.setMembership("work", member, "add")).toBe("busy");
  reply.resolve(new Response(null, { status: 204 }));
  expect(await change).toBeNull();
  pending.resolve(published());
  await older;
  expect(sync.getSnapshot().snapshot?.spaces[0]?.projectKeys).toEqual(["tool"]);
  expect(JSON.parse(disk.cache!).snapshot).toEqual(sync.getSnapshot().snapshot);
});
