import { describe, expect, it } from "vite-plus/test";

import { decodeSidebarSort, type SidebarSort, sortSidebarThreads } from "./sidebarSort.logic";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

function thread(
  id: string,
  options: {
    readonly group?: string;
    readonly created?: number;
    readonly mine?: number | null;
    readonly ended?: number;
    readonly updated?: number;
  } = {},
) {
  return {
    id,
    title: id,
    createdAt: at(options.created ?? 0),
    updatedAt: at(options.updated ?? 0),
    latestUserMessageAt: options.mine == null ? null : at(options.mine),
    latestUserAuthoredMessageAt: options.mine == null ? null : at(options.mine),
    latestRun:
      options.ended === undefined
        ? null
        : {
            runId: id,
            status: "completed" as const,
            requestedAt: at(0),
            startedAt: at(0),
            completedAt: at(options.ended),
            assistantMessageId: null,
          },
    ...(options.group ? { group: { id: options.group, name: options.group } } : {}),
  };
}

function order(
  threads: ReadonlyArray<ReturnType<typeof thread>>,
  sort: SidebarSort,
  options: { places?: typeof threads; flat?: boolean } = {},
) {
  return sortSidebarThreads(threads as never[], sort, {
    places: (options.places ?? threads) as never[],
    flat: options.flat ?? false,
  }).map((row: { id: string }) => row.id);
}

describe("sortSidebarThreads", () => {
  // The user's own order: groups first, as the list gives it.
  const list = [
    thread("b1", { group: "Beta", mine: 5, ended: 6 }),
    thread("b2", { group: "Beta", mine: 1, ended: 20 }),
    thread("a1", { group: "Alpha", mine: 9, ended: 10 }),
    thread("loose 10", { mine: 3, ended: 30, updated: 99 }),
    thread("Loose 2", { mine: null, ended: 40 }),
  ];

  it("returns the user's own order untouched", () => {
    expect(
      sortSidebarThreads(list as never[], decodeSidebarSort(null), { places: [], flat: false }),
    ).toBe(list);
  });

  it.each([
    [{ threads: "recent", groups: "own" }, ["b2", "b1", "a1", "Loose 2", "loose 10"]],
    [{ threads: "mine", groups: "own" }, ["b1", "b2", "a1", "loose 10", "Loose 2"]],
    [{ threads: "name", groups: "name" }, ["a1", "b1", "b2", "Loose 2", "loose 10"]],
    [{ threads: "own", groups: "recent" }, ["b1", "b2", "a1", "loose 10", "Loose 2"]],
  ] as const)("sorts by %o", (sort, expected) => {
    expect(order(list, sort)).toEqual(expected);
  });

  it("keeps a group's place while its newest thread is away in Working", () => {
    const away = thread("a2", { group: "Alpha", ended: 50 });
    expect(order(list, { threads: "own", groups: "recent" }, { places: [...list, away] })).toEqual([
      "a1",
      "b1",
      "b2",
      "loose 10",
      "Loose 2",
    ]);
  });

  it("lists project folders without gathering groups", () => {
    expect(order(list, { threads: "mine", groups: "name" }, { flat: true })).toEqual([
      "a1",
      "b1",
      "loose 10",
      "b2",
      "Loose 2",
    ]);
  });
});

it("reads each stored choice on its own", () => {
  expect(decodeSidebarSort({ threads: "name", groups: "mine" })).toEqual({
    threads: "name",
    groups: "own",
  });
});
