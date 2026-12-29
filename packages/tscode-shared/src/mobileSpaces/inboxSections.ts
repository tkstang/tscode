// Custom (tkstang/inbox): extracted from the phone branch’s mobileSpaces/phonePages.ts.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import * as Schema from "effect/Schema";

import { orderThreads } from "./listOrder.ts";
import { NEED_KINDS, NEED_TIMES, type NeedKind, type NeedTime } from "./replyNeeds.logic.ts";

/** Questions and approvals in every Space, for the Inbox tab. Blocked is a guess, so it isn't counted. */
export function countInboxRequests(
  threads: readonly EnvironmentThreadShell[],
  now: string,
): number {
  let count = 0;
  for (const thread of threads)
    if (
      thread.archivedAt === null &&
      // custom: an open question is a request, also of a settled thread (tkstang/needs-you-panel)
      (thread.openQuestions !== undefined ||
        (thread.settledOverride !== "settled" && !thread.replyAsks)) &&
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
      /** How long those threads need, or null when they don't say. */
      readonly time?: NeedTime | null;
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

/**
 * Custom (tkstang/needs-kinds): how many rows need each kind, and the rows of the chosen one. A
 * chosen kind that none need any more, once its last thread is answered, shows them all again.
 */
export function inboxOfKind<Row>(
  rows: readonly Row[],
  threadOf: (row: Row) => EnvironmentThreadShell | null,
  chosen: NeedKind | null,
) {
  const ofKind = (kind: NeedKind) =>
    rows.filter((row) => threadOf(row)?.replyNeeds?.some((need) => need.kinds.includes(kind)));
  const kinds = NEED_KINDS.flatMap((kind) => {
    const count = ofKind(kind).length;
    return count > 0 ? [{ kind, count }] : [];
  });
  const kind = kinds.some((listed) => listed.kind === chosen) ? chosen : null;
  return { kinds, kind, rows: kind === null ? rows : ofKind(kind) };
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
  const section = (
    key: string,
    title: string,
    blocked: boolean,
    listed: readonly Row[],
    time?: NeedTime | null,
  ) =>
    listed.length === 0
      ? []
      : [
          {
            type: "inbox-section" as const,
            key,
            blocked,
            title,
            ...(time === undefined ? {} : { time }),
            count: listed.length,
          },
          ...listed,
        ];
  return [
    ...section("inbox-requests", "Questions and approvals", false, requests),
    ...byTime.flatMap((entries, at) =>
      section(
        `inbox-time-${NEED_TIMES[at] ?? "none"}`,
        TIME_TITLES[at]!,
        true,
        entries.sort((a, b) => Number(a.noRush) - Number(b.noRush)).map(({ row }) => row),
        NEED_TIMES[at] ?? null,
      ),
    ),
  ];
}

/** Custom (tkstang/needs-you-panel): threads as the Inbox's Quickest first lists them, without its headings. */
export const quickestNeedsFirst = (
  threads: readonly EnvironmentThreadShell[],
): readonly EnvironmentThreadShell[] =>
  inboxSectionsByTime(
    threads.map((thread) => ({ key: thread.id, thread })),
    ({ thread }) => thread,
  ).flatMap((row) => ("thread" in row ? [row.thread] : []));

/** Custom (tkstang/list-order): Quickest first splits Blocked by time. The others order each section. */
export const INBOX_SORTS = ["quickest", "recent", "mine", "name"] as const;
export const InboxSort = Schema.Literals(INBOX_SORTS);
export type InboxSort = typeof InboxSort.Type;

/**
 * The whole Inbox. `idle` are open threads at rest that need nothing, for whoever asks to see them;
 * they come last under a heading of their own and never count as waiting.
 */
export function listInbox<Row extends { readonly key: string }>(input: {
  readonly rows: readonly Row[];
  readonly idle: readonly Row[];
  readonly sort: InboxSort;
  readonly threadOf: (row: Row) => EnvironmentThreadShell | null;
}): InboxSection<Row>[] {
  const { sort, threadOf } = input;
  const ordered = (rows: readonly Row[], by: Exclude<InboxSort, "quickest">) =>
    orderThreads(
      rows.flatMap((row) => {
        const thread = threadOf(row);
        return thread === null ? [] : [{ row, thread }];
      }),
      by,
      ({ thread }) => thread,
    ).map(({ row }) => row);
  const idle = ordered(input.idle, sort === "quickest" ? "recent" : sort);
  return [
    ...(sort === "quickest"
      ? inboxSectionsByTime(input.rows, threadOf)
      : inboxSections(ordered(input.rows, sort), threadOf)),
    ...(idle.length === 0
      ? []
      : [
          {
            type: "inbox-section" as const,
            key: "inbox-idle",
            /* oxlint-disable-next-line t3code/no-untranslated-copy -- English-only fork */
            title: "Idle",
            blocked: false,
            count: idle.length,
          },
          ...idle,
        ]),
  ];
}
