import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";

import type { EnvironmentThreadShell } from "../state/models.ts";
import type { ThreadListItem } from "../state/threadListLayout.ts";
import { effectiveSnoozed } from "../state/threadSettled.ts";

export interface ThreadListPendingTask extends ScopedProjectRef {
  readonly key: string;
  readonly title: string;
  readonly kind: "draft" | "pending";
  readonly message?: { readonly threadId: ThreadId };
}

export interface MobileSpaceList {
  readonly visibleKeys: ReadonlySet<string>;
  readonly waiting: readonly EnvironmentThreadShell[];
  readonly elsewhereKeys: ReadonlySet<string>;
  readonly scoped: boolean;
  readonly includePending: (task: ThreadListPendingTask) => boolean;
  /** Threads superpinned on the Mac, in its order. They stay at the top of Pinned. */
  readonly superpinned?: readonly string[];
  /** Defaults to open. A closed section still lists the open thread, like the shelves. */
  readonly expanded?: boolean;
}

export interface MobileWait {
  readonly startsElsewhere: boolean;
  readonly elsewhere: boolean;
}

export function mobileWaitEqual(a: MobileWait | undefined, b: MobileWait | undefined) {
  return a === b || (a?.startsElsewhere === b?.startsElsewhere && a?.elsewhere === b?.elsewhere);
}

const keyOf = (thread: EnvironmentThreadShell) => `${thread.environmentId}:${thread.id}`;

export function mobileSpaceRows(
  spaces: MobileSpaceList,
  input: {
    readonly threads: readonly EnvironmentThreadShell[];
    readonly environmentId: EnvironmentId | null;
    readonly queuedThreadKeys?: ReadonlySet<string>;
    readonly selectedThreadKey?: string | null;
    readonly now: string;
  },
  showQueue: boolean,
) {
  // Only local waits hold places in the partition. A pin in another Space cannot lift a local group.
  const threads = input.threads.filter((thread) => spaces.visibleKeys.has(keyOf(thread)));
  const keys = new Set<string>();
  const ordered = showQueue
    ? spaces.waiting.filter((thread) => {
        const key = keyOf(thread);
        if (
          keys.has(key) ||
          thread.archivedAt !== null ||
          (input.environmentId !== null && thread.environmentId !== input.environmentId) ||
          effectiveSnoozed(thread, input) ||
          (thread.settledOverride === "settled" && !input.queuedThreadKeys?.has(key))
        )
          return false;
        keys.add(key);
        return true;
      })
    : [];
  const shown =
    spaces.expanded === false
      ? ordered.filter((thread) => keyOf(thread) === input.selectedThreadKey)
      : ordered;
  const otherStart = shown.findIndex((thread) => spaces.elsewhereKeys.has(keyOf(thread)));
  const waiting = shown.map((thread, index): ThreadListItem => ({
    mobileWait: {
      startsElsewhere: index === otherStart,
      elsewhere: otherStart !== -1 && index >= otherStart,
    },
    thread,
    variant: "card",
    pinned: thread.pinnedAt != null,
    snoozed: false,
    wokeAt: null,
    isLast: false,
  }));
  return {
    threads,
    waiting,
    waitingCount: ordered.length,
    needsInputEnabled: keys.size > 0,
    isAwaitingUser: (thread: EnvironmentThreadShell) => keys.has(keyOf(thread)),
  };
}

/**
 * Superpinned threads the list may show, at the top of Pinned. They keep their row in a group, in
 * Working and in the other shelves; a thread that would only repeat right below is `alone`.
 */
export function superpinnedRows(
  spaces: MobileSpaceList | undefined,
  threads: readonly EnvironmentThreadShell[],
  input: {
    readonly now: string;
    readonly queuedThreadKeys?: ReadonlySet<string> | undefined;
    readonly wokeAt: (thread: EnvironmentThreadShell) => string | null;
  },
) {
  const alone = new Set<EnvironmentThreadShell>();
  const wanted = (spaces?.superpinned ?? []).filter((key) => spaces?.visibleKeys.has(key));
  if (wanted.length === 0) return { rows: [], alone };
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const rows = wanted.flatMap((key): ThreadListItem[] => {
    const thread = byKey.get(key);
    if (!thread || thread.archivedAt !== null) return [];
    if (!thread.group) alone.add(thread);
    const snoozed = effectiveSnoozed(thread, input);
    // As in their shelves, so the row offers to wake or un-settle it.
    const slim =
      snoozed || (thread.settledOverride === "settled" && !input.queuedThreadKeys?.has(key));
    return [
      {
        superpinned: true,
        thread,
        variant: slim ? "slim" : "card",
        pinned: true,
        snoozed,
        wokeAt: slim ? null : input.wokeAt(thread),
        isLast: false,
      },
    ];
  });
  return { rows, alone };
}
