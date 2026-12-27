// Custom (tkstang/inbox): extracted from the phone branch’s mobileSpaces/phonePages.ts.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";

import { NEED_TIMES } from "./replyNeeds.logic.ts";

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
      /** Custom (tkstang/needs-kinds): in place of the usual heading. */
      readonly title?: string;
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

const TIME_TITLES = [
  ...NEED_TIMES.map((time) => time.charAt(0).toUpperCase() + time.slice(1)),
  "No time given",
];

/**
 * Custom (tkstang/needs-kinds): the same rows with the quickest first. Requests stay on top, since
 * a question has no time. A thread goes by its most urgent need, the one its icon shows.
 */
export function inboxSectionsByTime<Row extends { readonly key: string }>(
  rows: readonly Row[],
  threadOf: (row: Row) => EnvironmentThreadShell | null,
): InboxSection<Row>[] {
  const requests: Row[] = [];
  const byTime = TIME_TITLES.map((): { row: Row; noRush: boolean }[] => []);
  for (const row of rows) {
    const thread = threadOf(row);
    if (thread === null) continue;
    if (!thread.replyAsks) {
      requests.push(row);
      continue;
    }
    const need = thread.replyNeeds?.[0];
    const at = need?.time ? NEED_TIMES.indexOf(need.time) : NEED_TIMES.length;
    byTime[at]!.push({ row, noRush: need?.noRush === true });
  }
  const section = (key: string, title: string, blocked: boolean, listed: readonly Row[]) =>
    listed.length === 0
      ? []
      : [{ type: "inbox-section" as const, key, blocked, title, count: listed.length }, ...listed];
  return [
    ...section("inbox-requests", "Questions and approvals", false, requests),
    ...byTime.flatMap((entries, at) =>
      section(
        `inbox-time-${at}`,
        TIME_TITLES[at]!,
        true,
        entries.sort((a, b) => Number(a.noRush) - Number(b.noRush)).map(({ row }) => row),
      ),
    ),
  ];
}
