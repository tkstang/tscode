import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

type Thread = EnvironmentThreadShell;
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Only the held Space's own rows qualify, before Working and Needs you widen to other Spaces. */
export function superpinRows(
  keys: readonly string[],
  sections: {
    readonly searchableThreads: readonly Thread[];
    /** The pinned threads this list shows, also those in Needs you or Working. */
    readonly shownPins: readonly Thread[];
    /** With the threads in Needs you or Working that belong there. */
    readonly pinnedThreads: readonly Thread[];
    readonly activeThreads: readonly Thread[];
  },
) {
  const saved = new Set(keys);
  const listed = new Map<string, Thread>();
  if (saved.size) {
    for (const thread of sections.searchableThreads) {
      const key = keyOf(thread);
      if (saved.has(key)) listed.set(key, thread);
    }
  }
  const rows = keys.flatMap((key) => listed.get(key) ?? []);
  const pinnedIn = (groupId: string) =>
    sections.shownPins.filter(({ group }) => group?.id === groupId).length;
  // A row with no heading moves here with its children. One under its group's heading stays there.
  const solo = new Set<string>();
  const remaining = (threads: readonly Thread[], hasHeading: (groupId: string) => boolean) =>
    listed.size === 0
      ? threads
      : threads.filter((thread) => {
          if (!listed.has(keyOf(thread)) || (thread.group && hasHeading(thread.group.id)))
            return true;
          solo.add(keyOf(thread));
          return false;
        });
  const pinned = remaining(sections.pinnedThreads, (groupId) => pinnedIn(groupId) > 1);
  const active = remaining(sections.activeThreads, () => true);
  return {
    rows,
    saved,
    listed,
    solo,
    pinned,
    active,
    hosts: rows.filter((thread) => solo.has(keyOf(thread))),
  };
}

/** The row to rename a thread in: `wanted`, or another of its rows once that one is gone. */
export function renameRowOf(
  key: string,
  wanted: string | null,
  drawn: {
    readonly rowIds: readonly string[];
    readonly shownKeys: ReadonlySet<string>;
    readonly superpins: Pick<ReturnType<typeof superpinRows>, "listed" | "solo">;
  },
): string {
  const { rowIds, shownKeys, superpins } = drawn;
  const rows = [
    ...(shownKeys.has(key) && !superpins.solo.has(key) ? [key] : []),
    ...rowIds.filter((id) => id === awayRowId(key)),
    ...(superpins.listed.has(key) ? [`:superpin:${key}`] : []),
  ];
  return rows.find((id) => id === wanted) ?? rows[0] ?? key;
}

function physicalRows(list: HTMLElement) {
  return Array.from(
    list.querySelectorAll<HTMLElement>("li[data-thread-item]"),
    (row) => row.dataset.threadItem!,
  );
}

/** Shift-click spans the copies clicked, even if the same thread occurs earlier in Needs you. */
export function selectionOrder(list: HTMLElement, anchorRow: string | null, target: string) {
  const rows = physicalRows(list);
  const anchor = anchorRow && rows.includes(anchorRow) ? anchorRow : null;
  const targetKey = threadKeyOfRow(target);
  const anchorKey = anchor && threadKeyOfRow(anchor);
  return rows.flatMap((id) => {
    const key = threadKeyOfRow(id);
    if (key === targetKey && id !== target) return [];
    if (key === anchorKey && key !== targetKey && id !== anchor) return [];
    return [key];
  });
}

// A sweep spans physical rows. Using the deduplicated jump order could settle threads outside it.
export function sweepRows(list: HTMLElement, target: EventTarget | null, key: string) {
  const origin =
    target instanceof Element
      ? target.closest<HTMLElement>("li[data-thread-item]")?.dataset.threadItem
      : undefined;
  return { origin: origin ?? key, rows: physicalRows(list) };
}

/** The row in Needs you or Working of a thread that also has one in its place (tkstang/thread-nesting). */
export const awayRowId = (threadKey: string) => `:away:${threadKey}`;
export const isAwayRow = (id: string) => id.startsWith(":away:");

export function threadKeyOfRow(id: string) {
  return id.replace(/^:(?:superpin|away):/, "");
}
