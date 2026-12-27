// Custom (tkstang/inbox): extracted from the phone branch’s mobileSpaces/phonePages.ts.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";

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
      !thread.replyAsks &&
      isThreadAwaitingUser(thread) &&
      !effectiveSnoozed(thread, { now })
    )
      count += 1;
  return count;
}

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
