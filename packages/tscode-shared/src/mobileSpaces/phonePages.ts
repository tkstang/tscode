// Custom (tkstang/mobile): the phone splits its thread list in two. Chats keeps every thread in its
// place, and Inbox lists the ones that need the user. See fork/features/phone-list.md.
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";

import { deadlineStore } from "@t3tools/client-runtime/clock";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isThreadAwaitingUser,
  nextSnoozeWakeAfter,
} from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { MobileSpaceList } from "@t3tools/client-runtime/state/mobile-space-rows";

const none: ReadonlySet<string> = new Set();

export const chatsPageList = (
  list: MobileSpaceList,
  superpinned: readonly string[],
): MobileSpaceList => ({
  ...list,
  superpinned,
  waiting: [],
  elsewhereKeys: none,
});

export const inboxPageList = (list: MobileSpaceList): MobileSpaceList => ({
  waiting: list.waiting,
  visibleKeys: none,
  elsewhereKeys: none,
  // Leaves out older settled threads, which belong to no Space.
  scoped: true,
  includePending: () => false,
});

/** Questions and approvals in every Space, for the Inbox tab. Blocked is a guess, so it isn't counted. */
export function countInboxRequests(
  threads: readonly EnvironmentThreadShell[],
  now: string,
): number {
  let count = 0;
  for (const thread of threads)
    if (
      thread.archivedAt === null &&
      thread.settledOverride !== "settled" &&
      isThreadAwaitingUser(thread) &&
      !effectiveSnoozed(thread, { now })
    )
      count += 1;
  return count;
}

/** That count, also right when a snooze ends while nothing else changes. */
export const makeInboxCountAtom = (threads: Atom.Atom<readonly EnvironmentThreadShell[]>) =>
  Atom.make((get) => {
    const rows = get(threads);
    // oxlint-disable-next-line effecttsgo/global-date -- atom reads are synchronous
    const now = Date.now();
    const wakeAt = nextSnoozeWakeAfter(rows, now);
    if (wakeAt !== null) get.addFinalizer(deadlineStore(wakeAt).subscribe(() => get.refreshSelf()));
    return countInboxRequests(rows, DateTime.formatIso(DateTime.makeUnsafe(now)));
  });

export type InboxSection<Row> =
  | Row
  | {
      readonly type: "inbox-section";
      readonly key: string;
      readonly blocked: boolean;
      readonly count: number;
    };

/** The Inbox's rows under a heading each for requests and Blocked. */
export function inboxSections<Row extends { readonly key: string }>(
  rows: readonly Row[],
  threadOf: (row: Row) => EnvironmentThreadShell | null,
): InboxSection<Row>[] {
  const listed = rows.flatMap((row) => {
    const thread = threadOf(row);
    return thread === null ? [] : [{ row, blocked: thread.replyAsks === true }];
  });
  return [false, true].flatMap((blocked): InboxSection<Row>[] => {
    const section = listed.filter((entry) => entry.blocked === blocked);
    if (section.length === 0) return [];
    const key = blocked ? "inbox-blocked" : "inbox-requests";
    return [
      { type: "inbox-section", key, blocked, count: section.length },
      ...section.map((entry) => entry.row),
    ];
  });
}
