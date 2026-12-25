import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

type Thread = EnvironmentThreadShell;
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Only the held Space's own rows qualify, before Working and Needs you widen to other Spaces. */
export function superpinRows(
  keys: readonly string[],
  sections: {
    readonly searchableThreads: readonly Thread[];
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
  // An idle, ungrouped row moves here with its children. Every other row stays where it is.
  const solo = new Set<string>();
  const remaining = (threads: readonly Thread[]) =>
    listed.size === 0
      ? threads
      : threads.filter((thread) => {
          if (thread.group || !listed.has(keyOf(thread))) return true;
          solo.add(keyOf(thread));
          return false;
        });
  const pinned = remaining(sections.pinnedThreads);
  const active = remaining(sections.activeThreads);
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

export function threadKeyOfRow(id: string) {
  return id.replace(/^:superpin:/, "");
}
