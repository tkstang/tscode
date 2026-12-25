import { afterEach, expect, it, vi } from "vite-plus/test";
import type { SpaceSnapshot } from "@t3tools/client-runtime/mobile-spaces/snapshot";
import { DEFAULT_SIDEBAR_SPACES_STATE } from "./sidebarSpaces.logic";
import {
  publisherEndpoint,
  publishGroupLinks,
  publishSuperpins,
  publishSpaceSnapshot,
  storedSpaceSnapshot,
} from "./spacePublisher.logic";

const permanent = { id: "one", name: "One", projectKeys: ["repo"], groupIds: ["group"] };
const look = { color: "#abcdef", takes: [{ groupId: "group", from: [], projectRefs: ["host:p"] }] };
const temporary = { id: "two", name: "Two", temporary: true, projectKeys: [] };
const sidebar = {
  ...DEFAULT_SIDEBAR_SPACES_STATE,
  revision: "a",
  removedLast: false,
  spaces: [permanent],
  hiddenThreadKeys: ["host:t"],
  showHiddenThreads: true,
  selection: { spaceId: "one", appliedKeys: ["repo"] },
};
const dots = { revision: "a", spaces: { one: look }, temporary: [temporary] };
const state = { ...sidebar, spaces: [{ ...permanent, ...look }, temporary] };
const settings = {
  sidebarProjectGroupingMode: "separate",
  sidebarProjectGroupingOverrides: { "host:/repo": "repository" },
} as const;
const snapshot: SpaceSnapshot = {
  version: 1,
  spaces: [{ ...permanent, ...look }],
  hiddenRules: [],
  hiddenThreadKeys: ["host:t"],
  hiddenProjectKeys: [],
  automationsSpaceEnabled: true,
  projectGrouping: "separate",
  projectGroupingOverrides: { "host:/repo": "repository" },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("publishes only the allowlist and withholds torn or lossy writes to either key", () => {
  expect(storedSpaceSnapshot(state, { sidebar, dots }, settings)).toStrictEqual(snapshot);
  // Reloading a temporary Space drops an explicit false from its dot settings.
  const reloaded = { ...dots, temporary: [{ ...temporary, keepDot: false }] };
  expect(storedSpaceSnapshot(state, { sidebar, dots: reloaded }, settings)).toStrictEqual(snapshot);
  for (const sources of [
    { sidebar, dots: null },
    { sidebar, dots: { ...dots, revision: "b" } },
    { sidebar, dots: { ...dots, spaces: { one: { color: look.color } } } },
    { sidebar, dots: { ...dots, temporary: [temporary, null] } },
    { sidebar: { ...sidebar, spaces: [{ ...permanent, groupIds: ["group", null] }] }, dots },
    { sidebar: { ...sidebar, hiddenThreadKeys: [] }, dots },
    { sidebar: { ...sidebar, spaces: [{ ...permanent, name: "Old" }] }, dots },
  ]) {
    expect(storedSpaceSnapshot(state, sources, settings)).toBeNull();
  }
});

it("requires the last removal in both intended and stored state, even with temporary Spaces left", () => {
  const empty = { ...state, spaces: [temporary] };
  const sources = { sidebar: { ...sidebar, spaces: [] }, dots: { ...dots, spaces: {} } };
  const deleted = { ...empty, removedLast: true };
  expect(storedSpaceSnapshot(empty, sources, settings)).toBeNull();
  expect(storedSpaceSnapshot(deleted, sources, settings)).toBeNull();
  sources.sidebar.removedLast = true;
  expect(storedSpaceSnapshot(deleted, sources, settings)?.spaces).toEqual([]);
});

it("restricts plaintext to loopback and keeps credentials out of URLs", () => {
  expect(publisherEndpoint("http://127.0.0.1:8000/spaces")).toBe("http://127.0.0.1:8000/spaces");
  expect(publisherEndpoint("http://[::1]/spaces")).toBe("http://[::1]/spaces");
  for (const url of [
    "http://localhost.example/spaces",
    "https://id:secret@example.org/spaces",
    "https://example.org/spaces?token=data",
    "file:///spaces",
  ]) {
    expect(publisherEndpoint(url)).toBeNull();
  }
});

it("never seeds empty, suppresses unchanged PUTs and repairs an uncertain write even after reverting", async () => {
  const endpoint = "https://sync.example/spaces";
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  let last = "new";
  const publish = (document: SpaceSnapshot, force = false) =>
    publishSpaceSnapshot(document, {
      last,
      force,
      save: (next) => {
        last = next;
      },
      signal: new AbortController().signal,
      stale: () => false,
      sending: () => {},
      readProfile: async () => ({ endpoint, token: "test-only" }),
    });
  const empty = { ...snapshot, spaces: [] };
  expect(await publish(empty)).toBe("empty");
  await publish(snapshot);
  await publish(snapshot);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({
      method: "PUT",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { Authorization: "Bearer test-only", "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    }),
  );
  request.mockRejectedValueOnce(new TypeError("lost response"));
  expect(await publish(empty)).toBe("unavailable");
  await publish(snapshot);
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[2]?.[1]?.body).toBe(JSON.stringify(snapshot));
  await publish(snapshot, true);
  expect(request).toHaveBeenCalledTimes(4);
  await publish(empty);
  await publish(empty);
  await publish({ ...empty, hiddenThreadKeys: ["host:changed"] });
  expect(request).toHaveBeenCalledTimes(6);

  // The first write may have reached the service before the connection dropped.
  last = "new";
  request.mockRejectedValueOnce(new TypeError("lost first response"));
  expect(await publish(snapshot)).toBe("unavailable");
  expect(last).toBe("pending");
  expect(await publish(empty)).toBe("published");
  expect(request.mock.lastCall?.[1]?.body).toBe(JSON.stringify(empty));
});

it("sends links and superpins to their own addresses, and only once there has been one", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  let last = "new";
  const attempt = () => ({
    last,
    save: (next: string) => {
      last = next;
    },
    signal: new AbortController().signal,
    stale: () => false,
    sending: () => {},
    readProfile: async () => ({ endpoint: "https://sync.example/spaces", token: "test-only" }),
  });
  const publish = (outer: Record<string, string>) => publishGroupLinks(outer, attempt());
  expect(await publish({})).toBe("published");
  expect(request).not.toHaveBeenCalled();
  await publish({ models: "tools" });
  await publish({});
  last = "new";
  await publishSuperpins([], attempt());
  await publishSuperpins(["a:thread"], attempt());
  await publishSuperpins([], attempt());
  expect(request.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([
    ["https://sync.example/groups", '{"version":1,"outer":{"models":"tools"}}'],
    ["https://sync.example/groups", '{"version":1,"outer":{}}'],
    ["https://sync.example/superpins", '{"version":1,"threadKeys":["a:thread"]}'],
    ["https://sync.example/superpins", '{"version":1,"threadKeys":[]}'],
  ]);
});
