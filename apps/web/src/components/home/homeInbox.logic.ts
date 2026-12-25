// Custom (tkstang/home-inbox): the Inbox page's sections, filter and keyboard selection.
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import type { WaitingItem, WaitingReason } from "./homePage.logic";

export type InboxSectionId = "needs" | "ready" | "working" | "snoozed";

export interface InboxRow {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly section: InboxSectionId;
  /** Why it needs the user; null for Working and Snoozed rows. */
  readonly reason: WaitingReason | null;
  /** The age shown on the row: the wait's start, the run's start, or the snooze's end. */
  readonly at: string | null;
  /** Set on a Working row that is actually running, not idle behind another thread or a machine. */
  readonly running?: boolean;
}

export interface InboxSection {
  readonly id: InboxSectionId;
  readonly rows: ReadonlyArray<InboxRow>;
}

const rowKey = (environmentId: string, threadId: string) => `${environmentId}:${threadId}`;

type InboxThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "projectId"
  | "title"
  | "archivedAt"
  | "deletedAt"
  | "snoozedAt"
  | "snoozedUntil"
  | "updatedAt"
> &
  Parameters<typeof isThreadWorking>[0] &
  Parameters<typeof resolveThreadListStatus>[0] &
  Parameters<typeof effectiveSnoozed>[0];

/**
 * Needs you and Ready for you are Home's waiting list split at unread results; Working and
 * Snoozed list the rest of the live threads in those states. A thread lists once.
 */
export function deriveInboxSections(
  threads: ReadonlyArray<InboxThread>,
  waiting: ReadonlyArray<WaitingItem>,
  options: { readonly now: string },
): ReadonlyArray<InboxSection> {
  const fromWaiting = (item: WaitingItem, section: InboxSectionId): InboxRow => ({
    key: rowKey(item.environmentId, item.threadId),
    environmentId: item.environmentId,
    threadId: item.threadId,
    projectId: item.projectId,
    title: item.title,
    section,
    reason: item.reason,
    at: item.since,
  });
  const needs = waiting
    .filter((item) => item.reason !== "finished")
    .map((item) => fromWaiting(item, "needs"));
  const ready = waiting
    .filter((item) => item.reason === "finished")
    .map((item) => fromWaiting(item, "ready"));
  const listed = new Set([...needs, ...ready].map((row) => row.key));
  const working: InboxRow[] = [];
  const snoozed: InboxRow[] = [];
  for (const thread of threads) {
    const key = rowKey(thread.environmentId, thread.id);
    if (listed.has(key) || thread.archivedAt != null || thread.deletedAt != null) continue;
    const row = {
      key,
      environmentId: thread.environmentId,
      threadId: thread.id,
      projectId: thread.projectId,
      title: thread.title,
      reason: null,
    };
    if (effectiveSnoozed(thread, { now: options.now })) {
      snoozed.push({ ...row, section: "snoozed", at: thread.snoozedUntil ?? null });
    } else if (isThreadWorking(thread)) {
      const status = resolveThreadListStatus(thread);
      working.push({
        ...row,
        section: "working",
        running: status === "working" || status === "preparing",
        at: thread.latestRun?.startedAt ?? thread.updatedAt,
      });
    }
  }
  // Newest work first; the soonest wake first.
  working.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  snoozed.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  return [
    { id: "needs", rows: needs },
    { id: "ready", rows: ready },
    { id: "working", rows: working },
    { id: "snoozed", rows: snoozed },
  ];
}

/** Every word of the query must appear in the title or the project name, any case. */
export function matchesInboxFilter(
  row: Pick<InboxRow, "title">,
  project: string | null,
  query: string,
): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = `${row.title} ${project ?? ""}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/**
 * The rows the list shows, in order: a folded section shows none, but a filter opens every
 * section, as Switchboard does.
 */
export function visibleInboxRows<Row>(
  sections: ReadonlyArray<{ readonly id: string; readonly rows: ReadonlyArray<Row> }>,
  folded: ReadonlySet<string>,
  filtering: boolean,
): ReadonlyArray<Row> {
  return sections.flatMap((section) => (!filtering && folded.has(section.id) ? [] : section.rows));
}

/**
 * The selection after a move, or after the list changed under it: a missing selection falls to
 * the first row, and a row that left keeps its place by index.
 */
export function moveInboxSelection(
  rows: ReadonlyArray<Pick<InboxRow, "key">>,
  selected: string | null,
  step: -1 | 0 | 1,
  previousIndex = 0,
): string | null {
  if (rows.length === 0) return null;
  const index = selected === null ? -1 : rows.findIndex((row) => row.key === selected);
  if (index < 0) return rows[Math.min(previousIndex, rows.length - 1)]!.key;
  return rows[Math.max(0, Math.min(rows.length - 1, index + step))]!.key;
}
