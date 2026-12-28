import { afterEach, expect, it, vi } from "vite-plus/test";
import type { SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import { DEFAULT_SIDEBAR_SPACES_STATE } from "./sidebarSpaces.logic";
import { parseService, putDocument, storedSpaceSnapshot } from "./spacePublisher.logic";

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
  const endpointOf = (endpoint: string) => parseService({ endpoint, token: "abc" })?.endpoint;
  expect(endpointOf("http://127.0.0.1:8000/spaces")).toBe("http://127.0.0.1:8000/spaces");
  expect(endpointOf("http://[::1]/spaces")).toBe("http://[::1]/spaces");
  for (const url of [
    "http://localhost.example/spaces",
    "https://id:secret@example.org/spaces",
    "https://example.org/spaces?token=data",
    "file:///spaces",
  ]) {
    expect(endpointOf(url)).toBeUndefined();
  }
});

it("never hands the token to a service it is redirected to", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const service = { endpoint: "https://sync.example/spaces", token: "test-only" };
  await putDocument(service, "groups", "{}", new AbortController().signal);
  expect(request).toHaveBeenCalledWith(
    "https://sync.example/groups",
    expect.objectContaining({
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }),
  );
});
