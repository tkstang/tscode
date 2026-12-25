import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../../test-fixtures";
import { GROUP_SORTS, sortSidebarThreads, THREAD_SORTS } from "../sort/sidebarSort.logic";
import { hideSidebarInboxRows } from "../spaces/automationThreads.logic";
import { useLaunchLinksStore } from "./launchLinks";
import { resolveNestParent } from "./nestDrop";
import { threadNestActions } from "./nestMenuActions";
import {
  decodeLaunchLinks,
  decodeNestingSettings,
  isRowShown,
  nestThreads,
  withNestedBeside,
} from "./threadNesting.logic";
import { useThreadNestingStore } from "./threadNestingStore";

const NOW = "2026-01-02T00:00:00.000Z";
const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function thread(id: string, more: Partial<EnvironmentThreadShell> = {}): EnvironmentThreadShell {
  return { ...makeThreadFixture({ id: ThreadId.make(id), title: id }), ...more };
}
const inGroup = (id: string) => ({ group: { id, name: id } });

/** The list nested by `links` from child to parent, as `parent > child, child` lines. `*` is busy. */
function nested(
  active: readonly EnvironmentThreadShell[],
  links: Readonly<Record<string, string>>,
  more: {
    pinned?: readonly EnvironmentThreadShell[];
    away?: readonly EnvironmentThreadShell[];
    /** Each is an open section of its own: Needs you, then Working. */
    hosts?: ReadonlyArray<readonly EnvironmentThreadShell[]>;
  } = {},
) {
  const [environmentId] = keyOf([...active, ...(more.hosts ?? []).flat()][0]!).split(":");
  const { sections, nests, parentKeys } = nestThreads({
    sections: [more.pinned ?? [], active],
    away: more.away ?? (more.hosts ?? []).flat(),
    hosts: more.hosts ?? [],
    keyOf,
    startedBy: (key) => {
      const parent = links[key.slice(environmentId!.length + 1)];
      return parent === undefined ? null : `${environmentId}:${parent}`;
    },
  });
  return [...(more.hosts ?? []).flat(), ...sections.flat()]
    .filter((row) => !parentKeys.has(keyOf(row)))
    .map((row) => {
      const nest = nests.get(keyOf(row));
      if (!nest) return row.id;
      const away = nest.away.length > 0 ? ` (away ${nest.away.map(({ id }) => id)})` : "";
      const busy = nest.busy.map(({ id }) => `${id}*`);
      return `${row.id} > ${[...busy, ...nest.nested.map(({ id }) => id)].join(", ")}${away}`;
    });
}

describe("nestThreads", () => {
  it("lists a grandchild under the topmost listed ancestor, also past one listed elsewhere", () => {
    const [a, b, c] = [thread("a"), thread("b"), thread("c")];
    const links = { b: "a", c: "b" };
    expect(nested([c, b, a], links)).toEqual(["a > c, b"]);
    expect(nested([c, a], links, { away: [b] })).toEqual(["a > c (away b)"]);
  });

  it("lists quiet threads under their starter in an open Needs you or Working", () => {
    const [a, b, c, d] = [thread("a"), thread("b"), thread("c"), thread("d")];
    const links = { b: "a", c: "b", d: "a" };
    expect(nested([c, b], links, { hosts: [[d], [a]] })).toEqual(["d", "a > c, b (away d)"]);
    // The nearest one there holds it, as that one is never nested itself.
    expect(nested([c, a], links, { hosts: [[b]] })).toEqual(["b > c", "a"]);
    // A waiting thread colors the count of the nearest ancestor that shows one.
    const chain = { b: "a", c: "b", d: "a" };
    expect(nested([d, a], chain, { hosts: [[b], [c]] })).toEqual(["b", "c", "a > d (away b,c)"]);
    // A closed section would hide them, so they stay in their own.
    expect(nested([c, b], links, { away: [a, d] })).toEqual(["b > c"]);
    const inG = thread("a", inGroup("g"));
    expect(nested([b], links, { hosts: [[inG]] })).toEqual(["a", "b"]);
  });

  it("lists a waiting or working thread under its starter only while both are in one section", () => {
    const [a, b, c, d] = [thread("a"), thread("b"), thread("c"), thread("d")];
    const links = { b: "a", c: "b", d: "b" };
    expect(nested([d], links, { hosts: [[], [b, c, a]] })).toEqual(["a > b*, c*, d"]);
    expect(nested([], links, { hosts: [[b], [a]] })).toEqual(["b", "a"]);
    // The pin holds the starter's place, not that of what it started.
    const pin = { pinnedAt: NOW };
    // One without an arrow can't say how many more there are, so the one above it does.
    const [q, e] = [thread("q"), thread("e")];
    expect(nested([e, q], { ...links, a: "q", e: "q", c: "a" }, { hosts: [[c], [a, b]] })).toEqual([
      "c",
      "a > b*",
      "q > e (away c,a)",
    ]);
    expect(nested([], links, { hosts: [[], [thread("b", pin), c, a]] })).toEqual(["b > c*", "a"]);
  });

  it("nests only within one group, and never a pinned thread", () => {
    const pin = { pinnedAt: NOW };
    expect(nested([thread("b"), thread("a", inGroup("g"))], { b: "a" })).toEqual(["b", "a"]);
    expect(nested([thread("b")], { b: "a" }, { pinned: [thread("a", pin)] })).toEqual(["a > b"]);
    expect(
      nested(
        [thread("other")],
        { b: "a", c: "a" },
        {
          pinned: [
            thread("a", { ...pin, ...inGroup("g") }),
            thread("b", { ...pin, ...inGroup("g") }),
            thread("c", inGroup("g")),
          ],
        },
      ),
    ).toEqual(["a > c", "b", "other"]);
  });
});

// Repeatable, so a failing list can be built again from its number.
function randomFrom(seed: number) {
  let state = seed + 1;
  const next = (below: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
  return { next, chance: (percent: number) => next(100) < percent };
}

it("shows every listed thread exactly once, whatever nests", () => {
  for (let seed = 0; seed < 400; seed += 1) {
    const { next, chance } = randomFrom(seed);
    const threads = Array.from({ length: 1 + next(14) }, (_, index) =>
      thread(`t${index}`, {
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, next(50))).toISOString(),
        ...(chance(50) ? inGroup(`g${next(3)}`) : {}),
        ...(chance(20) ? { pinnedAt: NOW } : {}),
        ...(chance(10) ? { settledOverride: "settled" as const, settledAt: NOW } : {}),
        ...(chance(10) ? { snoozedAt: NOW, snoozedUntil: "2026-02-01T00:00:00.000Z" } : {}),
      }),
    );
    const keys = threads.map(keyOf);
    const pick = (percent: number) => new Set(keys.filter(() => chance(percent)));
    // Links can name any thread, also one that isn't listed, and even lead in a circle.
    const links = new Map(
      keys.flatMap((key) =>
        chance(65) ? [[key, chance(10) ? "gone" : keys[next(keys.length)]!]] : [],
      ) as [string, string][],
    );
    const [detached, outsideSpace, working, waiting] = [pick(10), pick(15), pick(15), pick(10)];
    const partition = hideSidebarInboxRows(
      partitionThreadList({
        threads,
        now: NOW,
        workingShelfEnabled: chance(80),
        workingIncludesPinnedAndGrouped: true,
        needsInputEnabled: true,
        isWorking: (row) => working.has(keyOf(row)),
        isAwaitingUser: (row) => waiting.has(keyOf(row)),
      }),
      { hiddenKeys: outsideSpace, automationKeys: new Set() },
      keyOf,
    );
    const before = [
      partition.pinnedThreads,
      sortSidebarThreads(
        partition.activeThreads,
        { threads: THREAD_SORTS[next(4)]!, groups: GROUP_SORTS[next(3)]! },
        { places: partition.activePlaces, flat: false },
      ),
    ];
    const away = [...partition.needsInputThreads, ...partition.workingThreads];
    const hostSections = [
      chance(70) ? partition.needsInputThreads : [],
      chance(70) ? partition.workingThreads : [],
    ];
    const hosts = hostSections.flat();
    const nesting = nestThreads({
      sections: before,
      away,
      hosts: hostSections,
      keyOf,
      startedBy: (key) => (detached.has(key) ? null : (links.get(key) ?? null)),
    });
    const { sections, carried, nests, parentKeys, busyKeys } = nesting;
    const withCarried = (rows: readonly EnvironmentThreadShell[]) =>
      withNestedBeside(nesting, rows, keyOf);
    const listed = withCarried([...hosts, ...sections.flat()]);
    const byKey = new Map(listed.map((row) => [keyOf(row), row]));

    // Each section still holds its own threads, but for those listed under one elsewhere.
    const carriedKeys = new Set([...carried.values()].flat().map(keyOf));
    expect(
      sections.map((rows) => rows.map(keyOf).sort()),
      `list ${seed}`,
    ).toEqual(
      before.map((rows) =>
        rows
          .map(keyOf)
          .filter((key) => !carriedKeys.has(key))
          .sort(),
      ),
    );
    const drawn = listed.flatMap((row) =>
      parentKeys.has(keyOf(row))
        ? []
        : [row, ...(nests.get(keyOf(row))?.busy ?? []), ...(nests.get(keyOf(row))?.nested ?? [])],
    );
    expect(drawn.map(keyOf).sort(), `list ${seed}`).toEqual(listed.map(keyOf).sort());
    expect(
      [
        ...listed,
        ...away.filter((row) => !hosts.includes(row)),
        ...partition.snoozedThreads,
        ...partition.settledThreads,
      ]
        .map(keyOf)
        .sort(),
      `list ${seed}`,
    ).toEqual(keys.filter((key) => !outsideSpace.has(key)).sort());
    // A nested row has its parent's group, and that parent is not nested itself.
    for (const [key, parent] of parentKeys) {
      expect(parentKeys.has(parent), `list ${seed}`).toBe(false);
      expect(byKey.get(key)!.group?.id, `list ${seed}`).toBe(byKey.get(parent)!.group?.id);
    }

    // Folding hides rows, never the open one or the parent it is drawn in.
    const [collapsedGroups, unfolded] = [new Set([`g${next(3)}`]), pick(50)];
    const openThreadKey = listed.length > 0 ? keyOf(listed[next(listed.length)]!) : null;
    // Needs you and Working have no group headings.
    const isCollapsed = (key: string) =>
      collapsedGroups.has(byKey.get(key)!.group?.id ?? "") &&
      !hosts.includes(byKey.get(parentKeys.get(key) ?? key)!);
    const isShown = (key: string) =>
      isRowShown({
        key,
        openThreadKey,
        parentKeys,
        busyKeys,
        groupCollapsed: isCollapsed(key),
        isUnfolded: (parent) => unfolded.has(parent),
      });
    if (openThreadKey !== null) {
      expect(isShown(openThreadKey), `list ${seed}`).toBe(true);
    }
    for (const row of listed) {
      const key = keyOf(row);
      const parent = parentKeys.get(key);
      if (isShown(key)) {
        expect(parent === undefined || isShown(parent), `list ${seed}`).toBe(true);
      } else if (!isCollapsed(key)) {
        expect(parent !== undefined && isShown(parent), `list ${seed}`).toBe(true);
      }
    }
  }
});

it("keeps what it can read of stored settings and links", () => {
  expect(
    decodeNestingSettings({
      enabled: "no",
      unfolded: ["a", 1],
      detached: ["b"],
      placed: { c: "a", d: 1 },
    }),
  ).toEqual({
    enabled: true,
    unfolded: ["a"],
    detached: ["b"],
    placed: { c: "a" },
  });
  expect(decodeLaunchLinks({ a: "p", b: null, c: 3 })).toEqual({ a: "p", b: null });
  expect(decodeLaunchLinks(["a"])).toEqual({});
});

it("a drop nests under the row's own parent, never under what the dragged thread started", () => {
  const links: Record<string, string> = { b: "a", c: "b", loop: "loop2", loop2: "loop" };
  const drop = (dragged: string, over: string, pinned = "") =>
    resolveNestParent(dragged, over, {
      canNest: (key) => key !== pinned,
      canHold: () => true,
      parentKeys: new Map([["b", "a"]]),
      startedBy: (key) => links[key] ?? null,
    });
  expect(drop("x", "a")).toBe("a");
  expect(drop("x", "b")).toBe("a");
  expect(drop("x", "loop")).toBe("loop");
  // Itself, its own nested row, one further down its chain, the thread it is already under.
  expect([drop("a", "a"), drop("a", "b"), drop("a", "c"), drop("b", "a")]).toEqual([
    null,
    null,
    null,
    null,
  ]);
  expect(drop("x", "a", "x")).toBeNull();
});

it("putting a thread back under another ends the newest place that would close a circle", () => {
  const putBack = (
    links: Record<string, string>,
    placed: Record<string, string>,
    detached = ["key"],
  ) => {
    useLaunchLinksStore.setState({ links });
    useThreadNestingStore.setState({ detached, placed });
    threadNestActions({ key: "key", title: "Key", parentKey: undefined }).handle("nest-thread");
    const after = useThreadNestingStore.getState();
    useLaunchLinksStore.setState({ links: {} });
    useThreadNestingStore.setState({ detached: [], placed: {} });
    return { placed: after.placed, detached: after.detached };
  };
  expect(putBack({ key: "s" }, { s: "key", x: "key" })).toEqual({
    placed: { x: "key" },
    detached: [],
  });
  // The older place, of the starter under a third thread, stays.
  expect(putBack({ key: "s" }, { s: "t", t: "key" })).toEqual({ placed: { s: "t" }, detached: [] });
  // Without that newest place, who started the third thread can still close it.
  expect(putBack({ key: "s", t: "key" }, { s: "t", t: "key" })).toEqual({
    placed: {},
    detached: [],
  });
  // Only links besides its own place: what it started lists by itself.
  expect(putBack({ s: "key" }, { key: "s" }, [])).toEqual({
    placed: { key: "s" },
    detached: ["s"],
  });
});
