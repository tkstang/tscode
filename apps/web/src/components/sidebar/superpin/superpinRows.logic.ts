import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

type Thread = EnvironmentThreadShell;
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

// A second client can still pin a superpin. Preserve row identity across unrelated edits.
const unpinned = new WeakMap<Thread, Thread>();
export function withoutServerPin(thread: Thread) {
  const cached = unpinned.get(thread);
  if (cached) return cached;
  const row = { ...thread, pinnedAt: null, pinOrderKey: null };
  unpinned.set(thread, row);
  return row;
}

/** Only the held Space's own rows qualify, before Working and Needs you widen to other Spaces. */
export function superpinRows(saved: ReadonlySet<string>, threads: readonly Thread[]) {
  const listed = new Map<string, Thread>();
  for (const thread of threads) {
    const key = keyOf(thread);
    if (saved.has(key)) listed.set(key, thread);
  }
  return [...saved].flatMap((key) => listed.get(key) ?? []);
}

/** The row to rename a thread in: `wanted`, or another of its rows once that one is gone. */
export function renameRowOf(
  key: string,
  wanted: string | null,
  drawn: {
    readonly rowIds: readonly string[];
    readonly shownKeys: ReadonlySet<string>;
  },
): string {
  const rows = drawn.rowIds.filter((id) =>
    id === key ? drawn.shownKeys.has(key) : threadKeyOfRow(id) === key,
  );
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
    if (id === anchor || id === target) return [key];
    return key === anchorKey || key === targetKey ? [] : [key];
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
