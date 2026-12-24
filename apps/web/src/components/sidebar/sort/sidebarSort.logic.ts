import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroups } from "@t3tools/client-runtime/state/thread-groups";

/** Custom (tkstang/sidebar-sort): how the sidebar's main list orders its threads and groups. */
export const THREAD_SORTS = ["recent", "mine", "name", "own"] as const;
export const GROUP_SORTS = ["recent", "name", "own"] as const;
export type ThreadSort = (typeof THREAD_SORTS)[number];
export type GroupSort = (typeof GROUP_SORTS)[number];

export interface SidebarSort {
  readonly threads: ThreadSort;
  readonly groups: GroupSort;
}

/** Reads the stored choice field by field, so one bad value never resets the other. */
export function decodeSidebarSort(stored: unknown): SidebarSort {
  const { threads, groups } =
    typeof stored === "object" && stored !== null
      ? (stored as Partial<Record<keyof SidebarSort, unknown>>)
      : {};
  return {
    threads: THREAD_SORTS.find((sort) => sort === threads) ?? "own",
    groups: GROUP_SORTS.find((sort) => sort === groups) ?? "own",
  };
}

/** A drag writes the user's own order, so rows only reorder while the list shows that order. */
export const isOwnOrder = (sort: SidebarSort) => sort.threads === "own" && sort.groups === "own";

type SortableThread = Pick<
  EnvironmentThreadShell,
  | "createdAt"
  | "group"
  | "latestRun"
  | "latestUserAuthoredMessageAt"
  | "latestUserMessageAt"
  | "title"
>;

const NEVER = Number.NEGATIVE_INFINITY;
const time = (value: string | null | undefined) => {
  const at = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at) ? NEVER : at;
};

/**
 * When a message was last sent, or a run last started or ended. `updatedAt` also moves while an
 * agent writes, which would shuffle the list under the pointer.
 */
export function recentActivityAt({ createdAt, latestRun, ...thread }: SortableThread): number {
  return Math.max(
    time(createdAt),
    time(thread.latestUserMessageAt),
    time(latestRun?.requestedAt),
    time(latestRun?.startedAt),
    time(latestRun?.completedAt),
  );
}

/** A server too old to tell the user's messages from an agent's gives its latest run instead. */
const lastOwnMessageAt = (thread: SortableThread) =>
  time(
    thread.latestUserAuthoredMessageAt === undefined
      ? thread.latestRun?.requestedAt
      : thread.latestUserAuthoredMessageAt,
  );

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
// Not a subtraction: two threads without a time would give NaN.
const newestFirst = (left: number, right: number) => (left === right ? 0 : left > right ? -1 : 1);

function byKey<T, K>(items: readonly T[], keyOf: (item: T) => K, compare: (a: K, b: K) => number) {
  return items
    .map((item) => ({ item, key: keyOf(item) }))
    .sort((left, right) => compare(left.key, right.key))
    .map(({ item }) => item);
}

/**
 * The Active section in the chosen order. `threads` comes in the user's own order, which breaks
 * ties and is returned untouched when it is the choice. Groups stay above ungrouped threads.
 */
export function sortSidebarThreads<T extends SortableThread>(
  threads: readonly T[],
  sort: SidebarSort,
  options: {
    /**
     * The section with the threads waiting in Working or Needs Input. They still date their
     * group, or it would drop down the list whenever its newest thread starts to work.
     */
    readonly places: readonly T[];
    /** Project folders list flat rows, without groups. */
    readonly flat: boolean;
  },
): readonly T[] {
  if (isOwnOrder(sort)) return threads;
  const rows =
    sort.threads === "own"
      ? threads
      : sort.threads === "name"
        ? byKey(threads, (thread) => thread.title, names.compare)
        : byKey(
            threads,
            sort.threads === "mine" ? lastOwnMessageAt : recentActivityAt,
            newestFirst,
          );
  if (options.flat) return rows;
  const members = threadGroups(rows);
  if (members.size === 0) return rows;
  const ownOrder = [...threadGroups(threads).keys()];
  const placed = threadGroups(options.places);
  const groupIds =
    sort.groups === "own"
      ? ownOrder
      : sort.groups === "name"
        ? byKey(ownOrder, (id) => members.get(id)![0]!.group!.name, names.compare)
        : byKey(
            ownOrder,
            (id) =>
              Math.max(...[...members.get(id)!, ...(placed.get(id) ?? [])].map(recentActivityAt)),
            newestFirst,
          );
  return [...groupIds.flatMap((id) => members.get(id)!), ...rows.filter((thread) => !thread.group)];
}
