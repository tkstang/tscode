// Custom (tkstang/metas-panels)
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { matchThread, metaPath, parseIndex, parseDetails, parseListing } from "./contract";
import { readerAddress, saveSettings, useReader } from "./reader";

const since = "2026-01-02T00:00:00Z";
const lead = { role: "lead", since, threadLink: "t3-thread://v2/env/chat" };
const meta = {
  id: "project",
  name: "Harbor",
  alias: "harbor",
  kind: "project",
  description: "Bookings",
  revision: 3,
  closed: null,
  lastActivityAt: null,
  parents: [],
  children: [],
  sessions: [lead],
};
const reply = { generatedAt: since, metas: [meta] };
const sha = "a".repeat(40);

it("drops malformed entries, strips private fields and rejects mixed snapshots", () => {
  const value = parseIndex({
    generatedAt: since,
    metas: [
      null,
      { ...meta, id: "..", revision: -1 },
      {
        ...meta,
        secret: "discard",
        sessions: [false, lead, { ...lead, threadLink: "file:///tmp" }],
      },
    ],
  });
  expect([...value!.values()]).toEqual([meta]);
  expect(parseIndex({ metas: [] })).toBeNull();
  const detail = {
    meta,
    workspaceCommit: sha,
    checkpoint: null,
    rollup: null,
    openTasks: [{ id: "task" }],
    proposals: [0],
    inboxWaiting: 0,
  };
  expect(parseDetails(detail, "project")).toMatchObject({ openTasks: [], proposals: [] });
  expect(parseDetails(detail, "other")).toBeNull();
  const files = {
    commit: sha,
    folded: [],
    files: ["a.md", "../outside", "/absolute", "records/file"].map((path) => ({ path, size: 3 })),
  };
  expect(parseListing(files, sha, false)?.files).toEqual([{ path: "a.md", size: 3 }]);
  expect(parseListing(files, "b".repeat(40), false)).toBeNull();
});

it("matches both written ids, preferring open leads then the newest session", () => {
  const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("chat") };
  const newer = "2026-01-03T00:00:00Z";
  const metas = [
    { ...meta, id: "old", sessions: [{ ...lead, since: "2025-12-01T00:00:00Z" }] },
    meta,
    { ...meta, id: "helper", sessions: [{ ...lead, since: newer, role: "contributor" }] },
    {
      ...meta,
      id: "closed",
      closed: { at: newer, outcome: null },
      sessions: [{ ...lead, since: newer }],
    },
    ...["v1/chat", "v2/other/chat", "v2/env/%63hat", "v2/env/chat-more"].map((path, i) => ({
      ...meta,
      id: "other" + i,
      sessions: [{ ...lead, since: newer, threadLink: "t3-thread://" + path }],
    })),
  ];
  expect(matchThread(parseIndex({ ...reply, metas }), ref)?.meta.id).toBe("project");
});

it("says when entries were left out, instead of passing off a shorter list as the whole one", () => {
  const meta = {
    id: "harbor",
    alias: "harbor",
    name: "Harbor",
    description: "",
    kind: "area",
    revision: 1,
    lastActivityAt: since,
    closed: null,
    sessions: [],
    parents: [],
    children: [],
  };
  const { children: _children, ...damaged } = meta;
  const index = (metas: unknown[]) => parseIndex({ generatedAt: since, metas })?.incomplete;
  expect(index([meta])).toBe(false);
  expect(index([meta, damaged])).toBe(true);
  expect(index([{ ...meta, sessions: [{ role: "lead" }] }])).toBe(true);
  const task = { id: "t", title: "Load test", status: "open", nextAction: null, blocker: null };
  const { blocker: _blocker, ...damagedTask } = task;
  const details = (openTasks: unknown[]) =>
    parseDetails(
      {
        meta,
        workspaceCommit: "a".repeat(40),
        checkpoint: null,
        rollup: null,
        openTasks,
        proposals: [],
        inboxWaiting: 0,
      },
      "harbor",
    );
  const listing = (path: string) =>
    parseListing(
      { commit: "a".repeat(40), files: [{ path, size: 1 }], folded: [] },
      "a".repeat(40),
      false,
    );
  expect(listing("README.md")).toMatchObject({ incomplete: false });
  expect(listing("records/one.md")).toMatchObject({ incomplete: true, files: [] });
  expect(details([task])).toMatchObject({ incomplete: false });
  expect(details([damagedTask])).toMatchObject({ incomplete: true, openTasks: [] });
});

it("resolves paths once inside the Meta, never against a checkout or network share", () => {
  expect(metaPath("../notes%20here.md#top", "plans/next.md")).toBe("notes here.md");
  expect(metaPath("assets/a%23b.png", "plans/next.md")).toBe("plans/assets/a#b.png");
  expect(metaPath("notes.md:12", "plans/next.md")).toBe("plans/notes.md");
  expect(metaPath("../notes.md:12:5#top", "plans/next.md")).toBe("notes.md");
  for (const href of [
    "../../x",
    "%2e%2e%2f../x",
    "%252e%252e/x",
    "//cdn/x",
    "%2Fetc/x",
    "..%5c..%5cx",
    "https://site.invalid",
    "data:text/html,x",
    "file:///etc",
    "%ff",
  ])
    expect(metaPath(href, "plans/next.md")).toBeNull();
});

it("rejects reader addresses with credentials, queries or fragments", () => {
  for (const address of [
    "https://user@reader.invalid",
    "https://reader.invalid/?x",
    "https://reader.invalid/#part",
  ])
    expect(readerAddress(address)).toBeNull();
});

it("binds only reader tokens to saved addresses and discards late reads, oversize data and refused caches", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
  const late = Promise.withResolvers<Response>();
  const request = vi
    .fn()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(new Response(" ".repeat(4 * 1024 * 1024) + JSON.stringify(reply)))
    .mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);
  try {
    const address = "https://reader.invalid";
    expect(saveSettings("http://reader.invalid", "metas_reader_demo")).toBe(false);
    expect(saveSettings(address, "ordinary")).toBe(false);
    expect(storage.size).toBe(0);
    expect(saveSettings(address, "metas_reader_demo")).toBe(true);
    const previous = useReader.getState().index;
    const pending = previous.load();
    expect(request).toHaveBeenCalledWith(
      address + "/reader/v1/metas",
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: { Authorization: "Bearer metas_reader_demo" },
      }),
    );
    const other = "http://127.0.0.1:8080";
    expect(saveSettings(other)).toBe(true);
    expect([...storage.values()].join("")).not.toContain("metas_reader_demo");
    await useReader.getState().index.load();
    expect(request).toHaveBeenCalledTimes(1);
    late.resolve(Response.json(reply));
    await pending;
    expect(previous.store.getState().data).toBeNull();
    expect(saveSettings(other, "metas_reader_next")).toBe(true);
    const current = useReader.getState().index;
    await current.load();
    expect(current.store.getState().failure).toBe("large");
    await current.load(undefined, true);
    expect(current.store.getState().data?.get("project")).toEqual(meta);
    await current.load(undefined, true);
    expect(useReader.getState().refused).toBe(true);
    expect(current.store.getState().data).toBeNull();
    expect(useReader.getState().index.store.getState().data).toBeNull();
  } finally {
    saveSettings("");
    vi.unstubAllGlobals();
  }
});

it("queues file reads behind two slots and retries a busy reader before reporting an outage", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => {} } });
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  const request = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response("ready"));
  vi.stubGlobal("fetch", request);
  try {
    saveSettings("https://reader.invalid", "metas_reader_demo");
    const reader = useReader.getState();
    const a = reader.file("project", sha, "a.md").load();
    const b = reader.file("project", sha, "b.md").load();
    const file = reader.file("project", sha, "c.md");
    const c = file.load();
    expect(request).toHaveBeenCalledTimes(2);
    first.resolve(new Response("a"));
    second.resolve(new Response("b"));
    await Promise.all([a, b]);
    await vi.runOnlyPendingTimersAsync();
    await c;
    expect(file.store.getState()).toMatchObject({ data: "ready", failure: null });
  } finally {
    saveSettings("");
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
