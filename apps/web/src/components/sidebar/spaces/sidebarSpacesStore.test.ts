import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { toastManager } from "~/components/ui/toast";
import { createMemoryStorage } from "~/lib/storage";
import { useUiStateStore } from "~/uiStateStore";
import { DEFAULT_SIDEBAR_SPACES_STATE } from "./sidebarSpaces.logic";
import { threadSpaceActions } from "./SpaceMembershipMenu";
import { adoptFollowedSpaces, readSpaceSources, useSidebarSpacesStore } from "./sidebarSpacesStore";
import { useSpaceFollow } from "./spaceFollow";
import { makeSpacePermanent } from "./spaceActions";
import { narrowingAfterStoredChange, type SpaceNarrowing } from "./spaceNarrowing.logic";
import { publishSpaceSnapshot, storedSpaceSnapshot } from "./spacePublisher.logic";

const KEYS = ["stoa", "vault"];
const personal = {
  id: "personal",
  name: "Personal",
  projectKeys: KEYS,
  groupIds: ["research"],
};
const work = { id: "work", name: "Work", projectKeys: ["pmc"] };
const narrowed: SpaceNarrowing = {
  spaceId: "personal",
  projectKeys: ["stoa"],
  groupIds: ["research"],
};
const store = () => useSidebarSpacesStore.getState();

beforeEach(() => {
  useSidebarSpacesStore.setState({
    ...DEFAULT_SIDEBAR_SPACES_STATE,
    spaces: [personal, work],
    selection: { spaceId: "personal", appliedKeys: KEYS },
    narrowing: narrowed,
  });
  useUiStateStore.getState().setSidebarProjectScopeKeys(KEYS);
});

afterEach(() => {
  useSidebarSpacesStore.setState({
    ...DEFAULT_SIDEBAR_SPACES_STATE,
    removedLast: false,
    narrowing: null,
  });
  useUiStateStore.getState().setSidebarProjectScopeKeys([]);
});

describe("Space narrowing in the store", () => {
  it("survives a sync of the held Space's keys and ends with another Space or All", () => {
    store().setSelection({ spaceId: "personal", appliedKeys: ["stoa"] });
    expect(store().narrowing).toBe(narrowed);
    store().setSelection({ spaceId: "work", appliedKeys: ["pmc"] });
    expect(store().narrowing).toBeNull();
    store().setNarrowing(narrowed);
    store().setSelection(null);
    expect(store().narrowing).toBeNull();
  });

  it("drops members a membership edit removes", () => {
    store().toggleMember("personal", "groupIds", "research");
    expect(store().narrowing).toEqual({ ...narrowed, groupIds: [] });
    store().updateSpaceKeys("personal", ["vault"]);
    expect(store().narrowing).toBeNull();
  });

  it("keeps the narrowing through the held Space's own key sync", () => {
    // planSpaceSync records the new keys on the selection first, then writes the filter.
    store().setSelection({ spaceId: "personal", appliedKeys: ["stoa", "vault", "metas"] });
    useUiStateStore.getState().setSidebarProjectScopeKeys(["stoa", "vault", "metas"]);
    expect(store().narrowing).toBe(narrowed);
  });

  it("ends when the filter stops holding the Space, so it can't come back", () => {
    // Show all projects (or any filter change) leaves the Space without touching the selection.
    useUiStateStore.getState().setSidebarProjectScopeKeys([]);
    expect(store().narrowing).toBeNull();
    useUiStateStore.getState().setSidebarProjectScopeKeys(KEYS);
    expect(store().narrowing).toBeNull();
  });

  it("follows another window's stored selection", () => {
    const spaces = [personal, work];
    expect(
      narrowingAfterStoredChange(narrowed, {
        spaces,
        selection: { spaceId: "personal", appliedKeys: KEYS },
      }),
    ).toBe(narrowed);
    expect(
      narrowingAfterStoredChange(narrowed, {
        spaces,
        selection: { spaceId: "work", appliedKeys: ["pmc"] },
      }),
    ).toBeNull();
    expect(
      narrowingAfterStoredChange(narrowed, {
        spaces: [{ ...personal, projectKeys: ["vault"] }, work],
        selection: { spaceId: "personal", appliedKeys: ["vault"] },
      }),
    ).toEqual({ ...narrowed, projectKeys: [] });
  });
});

// custom: tkstang/space-threads
describe("the thread row's Add to Space menu", () => {
  it("checks the Spaces that list the thread, on any machine, and toggles one", () => {
    useSidebarSpacesStore.setState({
      spaces: [
        { ...personal, threadKeys: ["env-1:t-1"] },
        work,
        { id: "rest", name: "Unspaced", projectKeys: [], rest: true },
      ],
    });
    const actions = threadSpaceActions("env-2:t-1");
    expect(actions.item?.children?.map(({ id, checked }) => [id, checked])).toEqual([
      ["thread-space:personal", true],
      ["thread-space:work", false],
    ]);
    expect(actions.handle("thread-space:work")).toBe(true);
    expect(store().spaces[1]?.threadKeys).toEqual(["env-2:t-1"]);
    expect(actions.handle("thread-space:personal")).toBe(true);
    expect(store().spaces[0]?.threadKeys).toEqual([]);
    expect(actions.handle("hide-thread")).toBe(false);
  });

  it("is left out when there is no Space to add to", () => {
    useSidebarSpacesStore.setState({
      spaces: [{ id: "rest", name: "Unspaced", projectKeys: [], rest: true }],
    });
    expect(threadSpaceActions("env-1:t-1").item).toBeNull();
  });
});

it("allows Delete but not ordinary conversion to clear the last published Space", () => {
  store().removeSpace("work");
  expect(store().removedLast).toBe(false);
  store().setTemporary("personal", true);
  expect(store().removedLast).toBe(false);
  store().setTemporary("personal", false);
  store().removeSpace("personal");
  expect(store().removedLast).toBe(true);
  store().addUnspaced();
  expect(store().removedLast).toBe(false);
});

it("withdraws the last published Space when Make permanent is undone", async () => {
  using toast = vi.spyOn(toastManager, "add").mockReturnValue("notice");
  const put = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("window", { localStorage: createMemoryStorage() });
  vi.stubGlobal("fetch", put);
  let last = "new";
  const publish = async () => {
    const snapshot = storedSpaceSnapshot(store(), readSpaceSources(), {
      sidebarProjectGroupingMode: "separate",
      sidebarProjectGroupingOverrides: {},
    });
    if (!snapshot) return;
    await publishSpaceSnapshot(snapshot, {
      last,
      save: (next) => {
        last = next;
      },
      signal: new AbortController().signal,
      stale: () => false,
      sending: () => {},
      readProfile: async () => ({ endpoint: "https://sync.example/spaces", token: "test" }),
    });
  };
  try {
    useSidebarSpacesStore.setState({ spaces: [{ ...work, temporary: true }] });
    makeSpacePermanent(work.id);
    await publish();
    expect(put).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(put.mock.calls[0]?.[1]?.body)).spaces).toMatchObject([
      { id: work.id },
    ]);
    toast.mock.calls[0]?.[0].actionProps?.onClick?.({} as never);
    expect(store().spaces[0]?.temporary).toBe(true);
    await publish();
    expect(put).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(put.mock.calls[1]?.[1]?.body)).spaces).toEqual([]);
    last = "new";
    await publish();
    expect(put).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps damaged raw membership visible to the publisher during automatic selection repair", () => {
  const storage = createMemoryStorage();
  vi.stubGlobal("window", { localStorage: storage });
  try {
    const spaces = [personal, { ...work, projectKeys: ["pmc", null] }];
    storage.setItem("t3code:custom:sidebar-spaces:v1", JSON.stringify({ spaces, revision: "a" }));
    storage.setItem("t3code:custom:space-dots:v1", JSON.stringify({ revision: "b" }));
    store().setSelection({ spaceId: personal.id, appliedKeys: ["vault"] });
    expect(readSpaceSources()).toMatchObject({
      sidebar: { spaces, revision: "a", selection: { appliedKeys: ["vault"] } },
      dots: { revision: "b" },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("a Mac that follows another", () => {
  const followed = {
    version: 1,
    spaces: [{ id: "tools", name: "Agent Tools", projectKeys: ["metas"] }],
    hiddenRules: [],
    hiddenProjectKeys: [],
    hiddenThreadKeys: ["host:t"],
    automationsSpaceEnabled: false,
    projectGrouping: "separate",
    projectGroupingOverrides: {},
  } as const;

  afterEach(() => {
    useSpaceFollow.setState({ following: false });
  });

  it("takes the other's Spaces, keeps its own temporary ones and leaves a Space that is gone", () => {
    const temporary = store().addSpace("Mine", ["pmc"], [], true);
    adoptFollowedSpaces(followed);
    expect(store().spaces.map((space) => space.id)).toEqual(["tools", temporary]);
    expect(store().hiddenThreadKeys).toEqual(["host:t"]);
    expect(store().automationsSpaceEnabled).toBe(false);
    expect(store().selection).toBeNull();
    expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([]);
  });

  it("refuses edits to what it copies and still allows its own", () => {
    useSpaceFollow.setState({ following: true });
    store().renameSpace("work", "Renamed");
    store().removeSpace("personal");
    store().addSpace("New", []);
    store().setThreadHidden("host:t", true);
    store().addHiddenRule();
    store().setAutomationsSpaceEnabled(!store().automationsSpaceEnabled);
    expect(store().spaces).toEqual([personal, work]);
    expect(store().hiddenThreadKeys).toEqual([]);
    expect(store().hiddenRules).toEqual([]);
    expect(store().automationsSpaceEnabled).toBe(
      DEFAULT_SIDEBAR_SPACES_STATE.automationsSpaceEnabled,
    );
    expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual(KEYS);
    store().addSpace("Mine", [], [], true);
    store().setFilter("showHiddenThreads", true);
    store().setSelection(null);
    expect(store().spaces.map((space) => space.name)).toEqual(["Personal", "Work", "Mine"]);
    expect(store().showHiddenThreads).toBe(true);
    expect(store().selection).toBeNull();
  });
});
