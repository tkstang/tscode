import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroups } from "@t3tools/client-runtime/state/thread-groups";

import { type HomeThread, priorReportAt } from "../waitingForYou.ts";

// Custom (tkstang/list-order): the orders of the thread list and the Inbox, on the Mac and the phone.

/** How the main list orders its threads and groups. */
export const THREAD_SORTS = ["recent", "mine", "name", "own"] as const;
export const GROUP_SORTS = ["recent", "name", "own"] as const;
export type ThreadSort = (typeof THREAD_SORTS)[number];
export type GroupSort = (typeof GROUP_SORTS)[number];
/** How the Needs you section orders its threads (tkstang/needs-you-panel). */
export const NEEDS_SORTS = ["sent", "quickest"] as const;
export type NeedsSort = (typeof NEEDS_SORTS)[number];

export interface SidebarSort {
  readonly threads: ThreadSort;
  readonly groups: GroupSort;
  readonly needs: NeedsSort;
  /** One plain list: every thread by itself, as if it had no group. */
  readonly hideGroups: boolean;
}

export const THREAD_SORT_LABELS: Readonly<Record<ThreadSort, string>> = {
  recent: "Agent's last message",
  mine: "Your last message",
  name: "Name",
  own: "Your own order",
};

/** Reads the stored choice field by field, so one bad value never resets the other. */
export function decodeSidebarSort(stored: unknown): SidebarSort {
  const { threads, groups, needs, hideGroups } =
    typeof stored === "object" && stored !== null
      ? (stored as Partial<Record<keyof SidebarSort, unknown>>)
      : {};
  return {
    threads: THREAD_SORTS.find((sort) => sort === threads) ?? "own",
    groups: GROUP_SORTS.find((sort) => sort === groups) ?? "own",
    needs: NEEDS_SORTS.find((sort) => sort === needs) ?? "sent",
    hideGroups: hideGroups === true,
  };
}

/** A drag writes the user's own order, so rows only reorder while the list shows that order. */
export const isOwnOrder = (sort: Pick<SidebarSort, "threads" | "groups">) =>
  sort.threads === "own" && sort.groups === "own";

type SortableThread = Pick<
  EnvironmentThreadShell,
  | "createdAt"
  | "group"
  | "latestRun"
  | "latestUserAuthoredMessageAt"
  | "latestUserMessageAt"
  | "title"
> &
  Pick<HomeThread, "source">;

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

/**
 * When the agent last finished, which is when its last message came: T3 sends no time of its own for
 * that. A silent scheduled check gives the result before it, or none. One at its first work counts from
 * its start.
 */
export const lastAgentMessageAt = (thread: SortableThread) =>
  time(
    (thread.source?.latestRunQuiet
      ? priorReportAt(thread)
      : (thread.latestRun?.completedAt ?? thread.latestRun?.startedAt)) ?? thread.createdAt,
  );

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

/** Rows by one order. `rows` comes in the order that breaks ties. */
export function orderThreads<T>(
  rows: readonly T[],
  sort: Exclude<ThreadSort, "own">,
  threadOf: (row: T) => SortableThread,
): T[] {
  return sort === "name"
    ? byKey(rows, (row) => threadOf(row).title, names.compare)
    : byKey(
        rows,
        (row) => (sort === "mine" ? lastOwnMessageAt : lastAgentMessageAt)(threadOf(row)),
        newestFirst,
      );
}

// One copy per thread, so rows and sorted lists keep their identity.
const plainCopies = new WeakMap<object, object>();

/** The thread as the plain list sees it. Menus and drops need the real one, with its group. */
export function withoutGroup<T extends Pick<EnvironmentThreadShell, "group">>(thread: T): T {
  if (!thread.group) return thread;
  const copy = plainCopies.get(thread) ?? { ...thread, group: null };
  plainCopies.set(thread, copy);
  return copy as T;
}

/**
 * The Active section in the chosen order. `threads` comes in the user's own order, which breaks
 * ties and is returned untouched when it is the choice. Groups stay above ungrouped threads.
 */
export function sortSidebarThreads<T extends SortableThread>(
  threads: readonly T[],
  sort: Pick<SidebarSort, "threads" | "groups">,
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
    sort.threads === "own" ? threads : orderThreads(threads, sort.threads, (thread) => thread);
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
