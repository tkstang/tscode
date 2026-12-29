import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { createMemoryStorage } from "~/lib/storage";
import { describe, expect, it, vi } from "vite-plus/test";

import { makeThreadFixture } from "../../../test-fixtures";
import {
  GROUP_SORTS,
  sortSidebarThreads,
  THREAD_SORTS,
} from "@tscode/shared/mobile-spaces/listOrder";
import { hideSidebarInboxRows } from "../spaces/automationThreads.logic";
import { useLaunchLinksStore } from "./launchLinks";
import { threadNestActions } from "./nestMenuActions";
import { type NestPlace, resolveNest } from "./nestRefusal";
import {
  decodeLaunchLinks,
  decodeNestingSettings,
  isRowShown,
  nestThreads,
  withBusyRows,
  withCarriedRows,
} from "./threadNesting.logic";
import { placeThreadUnder, setThreadDetached, useThreadNestingStore } from "./threadNestingStore";

const NOW = "2026-01-02T00:00:00.000Z";
const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function thread(id: string, more: Partial<EnvironmentThreadShell> = {}): EnvironmentThreadShell {
  return { ...makeThreadFixture({ id: ThreadId.make(id), title: id }), ...more };
}
const inGroup = (id: string) => ({ group: { id, name: id } });

/**
 * The list nested by `links` from child to parent, as `parent > child, child` lines: first the open
 * Needs you and Working, then the rest. `active` also names the threads away in those.
 */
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
  const [environmentId] = keyOf(active[0]!).split(":");
  const hosts = more.hosts ?? [];
  const { sections, nests, parentKeys, busyKeys } = nestThreads({
    sections: [more.pinned ?? [], active],
    away: more.away ?? hosts.flat(),
    hosts,
    keyOf,
    startedBy: (key) => {
      const parent = links[key.slice(environmentId!.length + 1)];
      return parent === undefined ? null : `${environmentId}:${parent}`;
    },
  });
  const line = (row: EnvironmentThreadShell, under: readonly EnvironmentThreadShell[]) =>
    under.length === 0 ? row.id : `${row.id} > ${under.map(({ id }) => id).join(", ")}`;
  return {
    away: hosts
      .flat()
      .filter((row) => !busyKeys.has(keyOf(row)))
      .map((row) => line(row, nests.get(keyOf(row))?.busy ?? [])),
    rest: sections
      .flat()
      .filter((row) => !parentKeys.has(keyOf(row)) || busyKeys.has(keyOf(row)))
      .map((row) => {
        const nest = nests.get(keyOf(row));
        const count = nest?.nested.length ? nest.away.map(({ id }) => id) : [];
        return line(row, nest?.nested ?? []) + (count.length > 0 ? ` (away ${count})` : "");
      }),
  };
}

describe("nestThreads", () => {
  it("lists a grandchild under the topmost listed ancestor, also past one listed elsewhere", () => {
    const [a, b, c] = [thread("a"), thread("b"), thread("c")];
    const links = { b: "a", c: "b" };
    expect(nested([c, b, a], links).rest).toEqual(["a > c, b"]);
    expect(nested([c, b, a], links, { away: [b] }).rest).toEqual(["a > c (away b)"]);
  });

  it("keeps a row for a waiting or working thread in its place while quiet ones are under it", () => {
    const [a, b, c, d] = [thread("a"), thread("b"), thread("c"), thread("d")];
    const links = { b: "a", c: "b", d: "a" };
    const all = [d, c, a, b];
    const under = ["a > c, b (away d)"];
    // Whether its section is open or closed.
    expect(nested(all, links, { hosts: [[d], [a]] })).toEqual({ away: ["d", "a"], rest: under });
    expect(nested(all, links, { away: [d, a] }).rest).toEqual(under);
    // With no quiet one it can hold, it only lists there.
    expect(nested([b, a], links, { hosts: [[], [a, b]] })).toEqual({ away: ["a > b"], rest: [] });
    const inG = thread("a", inGroup("g"));
    expect(nested([inG, b], links, { hosts: [[inG]] })).toEqual({ away: ["a"], rest: ["b"] });
  });

  it("lists a waiting or working thread under its starter only while both are in one section", () => {
    const [a, b, c, d] = [thread("a"), thread("b"), thread("c"), thread("d")];
    const links = { b: "a", c: "b", d: "b" };
    expect(nested([a, b, c, d], links, { hosts: [[], [b, c, a]] })).toEqual({
      away: ["a > b, c"],
      rest: ["a > d (away b,c)"],
    });
    expect(nested([a, b], links, { hosts: [[b], [a]] })).toEqual({ away: ["b", "a"], rest: [] });
    // The pin holds the starter's place, not that of what it started.
    const pinned = thread("b", { pinnedAt: NOW });
    expect(nested([a, c], links, { pinned: [pinned], hosts: [[], [pinned, c, a]] })).toEqual({
      away: ["b > c", "a"],
      rest: [],
    });
  });

  it("nests only within one group, and never a pinned thread", () => {
    const pin = { pinnedAt: NOW };
    expect(nested([thread("b"), thread("a", inGroup("g"))], { b: "a" }).rest).toEqual(["b", "a"]);
    expect(nested([thread("b")], { b: "a" }, { pinned: [thread("a", pin)] }).rest).toEqual([
      "a > b",
    ]);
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
      ).rest,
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

it("shows every thread once in its section, whatever nests, and twice only above quiet ones", () => {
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
    const away = [...partition.needsInputThreads, ...partition.workingThreads];
    // As the sidebar has it: each section with the threads away from it, at their places.
    const withAway = (
      rows: readonly EnvironmentThreadShell[],
      places: readonly EnvironmentThreadShell[],
    ) => places.filter((row) => rows.includes(row) || away.includes(row));
    const before = [
      withAway(partition.pinnedThreads, partition.pinnedPlaces),
      sortSidebarThreads(
        withAway(partition.activeThreads, partition.activePlaces),
        { threads: THREAD_SORTS[next(4)]!, groups: GROUP_SORTS[next(3)]! },
        { places: partition.activePlaces, flat: false },
      ),
    ];
    const hosts = [
      chance(70) ? partition.needsInputThreads : [],
      chance(70) ? partition.workingThreads : [],
    ];
    const nesting = nestThreads({
      sections: before,
      away,
      hosts,
      keyOf,
      startedBy: (key) => (detached.has(key) ? null : (links.get(key) ?? null)),
    });
    const { sections, carried, nests, parentKeys, busyKeys, keptKeys } = nesting;
    const awayKeys = new Set(away.map(keyOf));

    // Needs you and Working list their own threads, each once.
    for (const host of hosts) {
      expect(withBusyRows(nesting, host, keyOf).map(keyOf).sort(), `list ${seed}`).toEqual(
        host.map(keyOf).sort(),
      );
    }
    // The rest lists every quiet thread once, and those away only with quiet ones under them.
    const listed = withCarriedRows(nesting, sections.flat(), keyOf);
    const byKey = new Map(listed.map((row) => [keyOf(row), row]));
    expect(listed.map(keyOf).sort(), `list ${seed}`).toEqual(
      [
        ...before
          .flat()
          .map(keyOf)
          .filter((key) => !awayKeys.has(key)),
        ...keptKeys,
      ].sort(),
    );
    for (const key of keptKeys) {
      expect(nests.get(key)!.nested.length, `list ${seed}`).toBeGreaterThan(0);
      expect(parentKeys.has(key), `list ${seed}`).toBe(false);
    }
    expect(
      [
        ...before.flat().filter((row) => !awayKeys.has(keyOf(row))),
        ...away,
        ...partition.snoozedThreads,
        ...partition.settledThreads,
      ]
        .map(keyOf)
        .sort(),
      `list ${seed}`,
    ).toEqual(keys.filter((key) => !outsideSpace.has(key)).sort());
    // What is nested is drawn under its parent, and nothing else is there.
    const drawn = listed.flatMap((row) =>
      parentKeys.has(keyOf(row)) ? [] : [row, ...(nests.get(keyOf(row))?.nested ?? [])],
    );
    expect(drawn.map(keyOf).sort(), `list ${seed}`).toEqual(listed.map(keyOf).sort());
    expect([...carried.values()].flat().every((row) => !awayKeys.has(keyOf(row)))).toBe(true);
    // A nested row has its parent's group, and that parent is not nested itself.
    const known = new Map(threads.map((row) => [keyOf(row), row]));
    for (const [key, parent] of parentKeys) {
      expect(parentKeys.has(parent), `list ${seed}`).toBe(false);
      expect(known.get(key)!.group?.id, `list ${seed}`).toBe(known.get(parent)!.group?.id);
    }

    // Folding hides rows, never the open one or the parent it is drawn in.
    const [collapsedGroups, unfolded] = [new Set([`g${next(3)}`]), pick(50)];
    const openThreadKey = listed.length > 0 ? keyOf(listed[next(listed.length)]!) : null;
    const isCollapsed = (key: string) => collapsedGroups.has(byKey.get(key)!.group?.id ?? "");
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

it("a drop nests under the row's own parent, or says why it can't", () => {
  const links: Record<string, string> = { b: "a", c: "b", loop: "loop2", loop2: "loop" };
  const places: Record<string, NestPlace> = { old: "settled", later: "snoozed", far: "elsewhere" };
  const drop = (dragged: string, over: string, off: "off" | null = null) => {
    const found = resolveNest(dragged, over, {
      off,
      placeOf: (key) => (key.startsWith("group:") ? undefined : (places[key] ?? "here")),
      isPinned: (key) => key === "pin",
      isHidden: (key) => key === "hidden",
      parentKeys: new Map([["b", "a"]]),
      startedBy: (key) => links[key] ?? null,
    });
    return found && (found.reason ?? `under ${found.parentKey}`);
  };
  expect([drop("x", "a"), drop("x", "b"), drop("x", "loop")]).toEqual([
    "under a",
    "under a",
    "under loop",
  ]);
  // Over itself or a heading a hold has nothing to say.
  expect([drop("a", "a"), drop("x", "group:active:crew")]).toEqual([null, null]);
  // Its own nested row, one further down its chain, the thread it is already under.
  expect([drop("a", "b"), drop("a", "c"), drop("b", "a")]).toEqual(["below", "below", "same"]);
  expect([drop("old", "x"), drop("later", "x"), drop("far", "x")]).toEqual([
    "settled",
    "snoozed",
    "elsewhere",
  ]);
  expect(["old", "later", "far", "hidden"].map((over) => drop("x", over))).toEqual([
    "holder-settled",
    "holder-snoozed",
    "elsewhere",
    "holder-hidden",
  ]);
  expect(drop("x", "a", "off")).toBe("off");
  // The pin only where it is all that is in the way, since unpinning is offered then.
  expect([drop("pin", "a"), drop("pin", "old")]).toEqual(["pinned", "holder-settled"]);
  expect(drop("x", "pin")).toBe("under pin");
});

it("putting a thread back under another ends the newest place that would close a circle", () => {
  using _storage = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  let now = 1000;
  using _clock = vi.spyOn(Date, "now").mockImplementation(() => ++now);
  const putBack = (
    links: Record<string, string>,
    placed: Record<string, string>,
    detached = ["h:key"],
  ) => {
    useLaunchLinksStore.setState({ links });
    vi.stubGlobal("window", { localStorage: createMemoryStorage() });
    for (const [child, parent] of Object.entries(placed)) placeThreadUnder(child, parent);
    for (const child of detached) setThreadDetached(child, true);
    threadNestActions({
      key: "h:key",
      title: "Key",
      parentKey: undefined,
      nestUnder: null,
    }).handle("nest-thread");
    const after = useThreadNestingStore.getState();
    useLaunchLinksStore.setState({ links: {} });
    useThreadNestingStore.setState({ detached: [], placed: {} });
    return { placed: after.placed, detached: after.detached };
  };
  expect(putBack({ "h:key": "h:s" }, { "h:s": "h:key", "h:x": "h:key" })).toEqual({
    placed: { "h:x": "h:key" },
    detached: [],
  });
  // The older place, of the starter under a third thread, stays.
  expect(putBack({ "h:key": "h:s" }, { "h:s": "h:t", "h:t": "h:key" })).toEqual({
    placed: { "h:s": "h:t" },
    detached: [],
  });
  // Without that newest place, who started the third thread can still close it.
  expect(putBack({ "h:key": "h:s", "h:t": "h:key" }, { "h:s": "h:t", "h:t": "h:key" })).toEqual({
    placed: {},
    detached: [],
  });
  // Only links besides its own place: what it started lists by itself.
  expect(putBack({ "h:s": "h:key" }, { "h:key": "h:s" }, [])).toEqual({
    placed: { "h:key": "h:s" },
    detached: ["h:s"],
  });
});
