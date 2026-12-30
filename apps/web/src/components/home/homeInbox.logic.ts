/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): what the Inbox could list right now, and in which order. No layout
// here: `homeInboxPass.logic.ts` holds the rows still, and the page only draws them.
import type {
  EnvironmentId,
  ProjectId,
  RunId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  idleCompactionOf,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";
import { threadRuntimeCanArchive } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { effectiveSnoozed, isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  waitsOnlyOnUserAction,
} from "@t3tools/client-runtime/state/thread-status";

import { NEED_TIMES, type NeedKind } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

import { resolveSidebarRowWait } from "../sidebar/answer/sidebarAnswer.logic";
import type { ReaderRow } from "./homeReader.logic";
import {
  hasUnseenHomeResult,
  priorReportAt,
  latestReply,
  type WaitingItem,
  type WaitingReason,
} from "./homePage.logic";
import { sessionFingerprint } from "./homeReader.logic";

/** Home's waiting reasons, with a manual step told from a question and an interruption added. */
export type InboxReason = WaitingReason | "manual" | "interrupted";

/** The work list's kinds, as the bar counts them. "apps" is Other apps in a group of its own. */
export type WorkGroup = "needs" | "stopped" | "results" | "apps";
/** Folded lists under the work list. */
export type SideId = "working" | "snoozed" | "kept";
export const SIDE_IDS: ReadonlyArray<SideId> = ["working", "snoozed", "kept"];

interface RowBase {
  /**
   * The thread and the request or run this row stands for. A newer question or run on the same
   * thread has another id, so nothing done to a row can reach it.
   */
  readonly id: string;
  /** The thread or session alone. */
  readonly key: string;
  readonly title: string;
  readonly group: WorkGroup | SideId;
  readonly rank: number;
  /** Among blocked threads, the quickest need first, as in the sidebar Inbox; zero elsewhere. */
  readonly quick?: number;
  /** The age shown on the row: the wait's start, the run's start, or the snooze's end. */
  readonly at: string | null;
  /** A result over a week old when the row was listed. */
  readonly old: boolean;
}

export interface ThreadInboxRow extends RowBase {
  readonly kind: "thread";
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  /** Null in the side lists. */
  readonly reason: InboxReason | null;
  /** Custom (tkstang/needs-kinds): what a blocked thread says it needs, most urgent first. */
  readonly needs?: ReadonlyArray<ThreadNeed> | undefined;
  /**
   * Custom (tkstang/home-needs-you): the IDs of the questions its agent left open with needs_you,
   * joined, so that two rows compare by value.
   */
  readonly questions?: string | undefined;
  /** The latest run guards actions, even when the report on screen is older. */
  readonly runId: RunId | null;
  readonly reportAt?: string | undefined;
  /** What T3 gave as the reason while this run was the thread's latest. Stopped rows only. */
  readonly stopError: string | null;
  /** The request the Inbox can answer; null when only the thread itself can. */
  readonly requestId: RuntimeRequestId | null;
  /** Set on a Working row that is actually running, not idle behind another thread or a machine. */
  readonly running?: boolean;
}

/** Custom (tkstang/home-reader): a session of another app. */
export interface AppInboxRow extends RowBase {
  readonly kind: "app";
  readonly reader: ReaderRow;
}

export type InboxRow = ThreadInboxRow | AppInboxRow;

type InboxThread = EnvironmentThreadShell;

const OLD_RESULT_MS = 7 * 24 * 60 * 60_000;

// Questions and approvals share the first place; the wait decides between them (A1).
const REASON_RANK: Record<InboxReason, number> = {
  approval: 0,
  input: 0,
  request: 1,
  manual: 2,
  blocked: 2,
  failed: 4,
  interrupted: 4,
  limited: 4,
  finished: 5,
};
const APP_NEEDS_RANK = 3;
const APP_RESULT_RANK = 6;
const OWN_GROUP_RANK = 7;

export const threadRowKey = (environmentId: string, threadId: string) =>
  `${environmentId}:${threadId}`;
const keyOf = (thread: Pick<InboxThread, "environmentId" | "id">) =>
  threadRowKey(thread.environmentId, thread.id);

/**
 * Whether the latest run was cut off by something other than a person and nobody has looked since.
 * `latestRunStopRequested` marks a stop someone asked for; a thread never visited counts as read.
 */
function hasUnseenInterruption(thread: InboxThread): boolean {
  const run = thread.latestRun;
  if (run?.status !== "interrupted" || thread.source.latestRunStopRequested === true) return false;
  // Only the end of a run has been "seen", and the shared rule for that skips interruptions.
  return hasUnseenCompletion({ ...thread, latestRun: { ...run, status: "completed" } });
}

const isLive = (thread: InboxThread) => thread.archivedAt == null && thread.deletedAt == null;
const isSettled = (thread: InboxThread) => thread.settledOverride === "settled";

/** Interrupted runs to list as stopped. Settling, snoozing or a new run takes them out. */
export function interruptedThreads(
  threads: ReadonlyArray<InboxThread>,
  options: { readonly now: string },
): ReadonlyArray<InboxThread> {
  return threads.filter(
    (thread) =>
      isLive(thread) &&
      !thread.needsHeld &&
      hasUnseenInterruption(thread) &&
      !isSettled(thread) &&
      !effectiveSnoozed(thread, options) &&
      resolveThreadListRowStatus(thread) === "ready",
  );
}

function reasonOf(item: WaitingItem, thread: InboxThread): InboxReason {
  return item.reason === "input" && waitsOnlyOnUserAction(thread) ? "manual" : item.reason;
}

const groupOf = (reason: InboxReason): WorkGroup =>
  reason === "finished"
    ? "results"
    : reason === "failed" || reason === "interrupted" || reason === "limited"
      ? "stopped"
      : "needs";

/** Which question, approval, wait or run the row stands for. */
function versionOf(thread: InboxThread, reason: InboxReason, requestId: string | null): string {
  switch (reason) {
    case "approval":
    case "input":
      return `request:${requestId ?? thread.source.pendingRuntimeRequest?.id ?? `child:${thread.pendingUserInputAt ?? ""}`}`;
    case "manual":
      return `manual:${thread.pendingUserInputAt ?? ""}`;
    case "request":
      return "guest";
    case "finished":
    case "blocked": {
      // custom: (tkstang/needs-you-panel)
      if (thread.openQuestions) return `questions:${thread.openQuestions.version}`;
      const report = priorReportAt(thread);
      if (report != null) return `report:${report}`;
      return `run:${thread.latestRun?.runId ?? ""}`;
    }
    default:
      return `run:${thread.latestRun?.runId ?? ""}`;
  }
}

/** By how long the most urgent need takes, then whether anything waits on it. No time goes last. */
export const quickness = (need: ThreadNeed | undefined): number =>
  1 +
  2 * (need?.time == null ? NEED_TIMES.length : NEED_TIMES.indexOf(need.time)) +
  Number(need?.noRush === true);

/** Without revisions: a question its agent rewords is still the one he is on. */
const openQuestionIds = (thread: InboxThread): string | undefined =>
  thread.openQuestions?.version
    .split(",")
    .map((entry) => entry.slice(0, entry.lastIndexOf("@")))
    .join(",");

/** Whether the thread still asks something of what the held row was listed for. */
export const asksOn = (held: InboxRow, row: ThreadInboxRow): boolean => {
  if (held.kind !== "thread" || held.questions === undefined) return false;
  const asked = held.questions.split(",");
  return row.questions?.split(",").some((id) => asked.includes(id)) === true;
};

function workRow(
  thread: InboxThread,
  reason: InboxReason,
  at: string | null,
  nowMs: number,
): ThreadInboxRow {
  const key = keyOf(thread);
  const requestId =
    reason === "approval" || reason === "input"
      ? (resolveSidebarRowWait(thread, reason)?.requestId ?? null)
      : null;
  return {
    kind: "thread",
    id: `${key}|${versionOf(thread, reason, requestId)}`,
    key,
    environmentId: thread.environmentId,
    threadId: thread.id,
    projectId: thread.projectId,
    title: thread.title,
    group: groupOf(reason),
    rank: REASON_RANK[reason],
    quick: reason === "blocked" ? quickness(thread.replyNeeds?.[0]) : 0,
    reason,
    needs: reason === "blocked" ? thread.replyNeeds : undefined,
    questions: reason === "blocked" ? openQuestionIds(thread) : undefined,
    at,
    old: reason === "finished" && at !== null && Date.parse(at) < nowMs - OLD_RESULT_MS,
    runId: thread.latestRun?.runId ?? null,
    reportAt: reason === "finished" || reason === "blocked" ? priorReportAt(thread) : undefined,
    stopError: groupOf(reason) === "stopped" ? (thread.runtime?.lastError ?? null) : null,
    requestId,
  };
}

function sideRow(thread: InboxThread, side: SideId, at: string | null): ThreadInboxRow {
  const key = keyOf(thread);
  return {
    kind: "thread",
    id: `${key}|${side}`,
    key,
    environmentId: thread.environmentId,
    threadId: thread.id,
    projectId: thread.projectId,
    title: thread.title,
    group: side,
    rank: 0,
    reason: null,
    at,
    old: false,
    runId: thread.latestRun?.runId ?? null,
    reportAt: side === "kept" ? priorReportAt(thread) : undefined,
    stopError: null,
    requestId: null,
  };
}

function appRow(reader: ReaderRow): AppInboxRow {
  const { session, needsYou, section } = reader;
  const own = section === "apps";
  return {
    kind: "app",
    id: `${reader.key}|${sessionFingerprint(session)}`,
    key: reader.key,
    title: session.title,
    group: own ? "apps" : needsYou ? "needs" : "results",
    rank: own ? OWN_GROUP_RANK : needsYou ? APP_NEEDS_RANK : APP_RESULT_RANK,
    at: session.since ?? null,
    old: false,
    reader,
  };
}

const timeOf = (iso: string | null) => {
  const ms = iso === null ? Number.NaN : Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

/** The work list's order (A1): the longest wait first, but the newest result first. */
export function compareInboxRows(a: InboxRow, b: InboxRow): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  if ((a.quick ?? 0) !== (b.quick ?? 0)) return (a.quick ?? 0) - (b.quick ?? 0);
  // Other apps arrive in the order Switchboard's rules give them.
  if (a.kind === "app" && b.kind === "app") {
    return (
      Number(b.reader.needsYou) - Number(a.reader.needsYou) ||
      (timeOf(a.at) ?? Infinity) - (timeOf(b.at) ?? Infinity) ||
      a.id.localeCompare(b.id)
    );
  }
  const [left, right] = [timeOf(a.at), timeOf(b.at)];
  const byTime =
    left === right
      ? 0
      : left === null
        ? 1
        : right === null
          ? -1
          : a.group === "results"
            ? right - left
            : left - right;
  return byTime || a.id.localeCompare(b.id);
}

/** A read result still open: what Keep leaves behind, or a result read in its thread. */
function isKept(thread: InboxThread): boolean {
  const run = thread.latestRun;
  return (
    run?.status === "completed" &&
    run.completedAt !== null &&
    // Without a visit T3 can't tell read from never shown, so it stays out.
    thread.lastVisitedAt != null &&
    (thread.source.latestRunQuiet !== true || priorReportAt(thread) !== undefined) &&
    threadRuntimeCanArchive(thread.runtime) &&
    !hasUnseenHomeResult(thread) &&
    resolveThreadListRowStatus(thread) === "ready"
  );
}

export interface LiveInbox {
  readonly heldKeys?: ReadonlySet<string> | undefined;
  readonly work: ReadonlyArray<InboxRow>;
  readonly sides: Readonly<Record<SideId, ReadonlyArray<ThreadInboxRow>>>;
  readonly threads: ReadonlyMap<string, InboxThread>;
  readonly now: string;
}

/**
 * Everything the Inbox could list now, in order. A thread lists once. `keptKeys` are the threads
 * kept by hand; without that, a result of a thread another agent started doesn't list as kept.
 */
export function deriveLiveInbox(input: {
  readonly heldKeys?: ReadonlySet<string> | undefined;
  readonly threads: ReadonlyArray<InboxThread>;
  readonly waiting: ReadonlyArray<WaitingItem>;
  readonly apps: ReadonlyArray<ReaderRow>;
  readonly keptKeys: ReadonlySet<string>;
  readonly held: ReadonlyArray<InboxRow>;
  readonly now: string;
}): LiveInbox {
  const { now } = input;
  const nowMs = Date.parse(now);
  const threads = new Map(input.threads.map((thread) => [keyOf(thread), thread]));
  const work: InboxRow[] = input.apps.map(appRow);
  const listed = new Set<string>();
  let held: Map<string, InboxRow> | undefined;
  const add = (row: ThreadInboxRow) => {
    listed.add(row.key);
    // Answering, snoozing or adding a question changes the set, and the row stays the one it was
    // until none of its questions is left (tkstang/home-needs-you).
    if (row.questions !== undefined) {
      held ??= new Map(input.held.map((item) => [item.key, item]));
      const prior = held.get(row.key);
      work.push(prior !== undefined && asksOn(prior, row) ? { ...row, id: prior.id } : row);
      return;
    }
    // A quiet check names its report by time only. Keep its existing draft and position.
    if (row.reportAt !== undefined) {
      held ??= new Map(input.held.map((item) => [item.key, item]));
      const prior = held.get(row.key);
      if (
        prior?.kind === "thread" &&
        (prior.reason === "finished" || prior.reason === "blocked") &&
        prior.at === row.reportAt
      ) {
        work.push({ ...row, id: prior.id });
        return;
      }
    }
    work.push(row);
  };
  for (const item of input.waiting) {
    const thread = threads.get(threadRowKey(item.environmentId, item.threadId));
    if (thread) add(workRow(thread, reasonOf(item, thread), item.since, nowMs));
  }
  for (const thread of interruptedThreads(input.threads, { now })) {
    const run = thread.latestRun;
    if (!listed.has(keyOf(thread)))
      add(workRow(thread, "interrupted", run?.completedAt ?? thread.updatedAt, nowMs));
  }

  const working: ThreadInboxRow[] = [];
  const snoozed: ThreadInboxRow[] = [];
  const kept: ThreadInboxRow[] = [];
  for (const thread of input.threads) {
    const key = keyOf(thread);
    if (listed.has(key) || !isLive(thread)) continue;
    if (effectiveSnoozed(thread, { now })) {
      snoozed.push(sideRow(thread, "snoozed", thread.snoozedUntil ?? null));
    } else if (isThreadWorking(thread)) {
      const status = resolveThreadListRowStatus(thread);
      working.push({
        ...sideRow(thread, "working", thread.latestRun?.startedAt ?? thread.updatedAt),
        running: status === "working" || status === "preparing",
      });
    } else if (
      !isSettled(thread) &&
      isKept(thread) &&
      (thread.source.createdBy !== "agent" || input.keptKeys.has(key))
    ) {
      kept.push(
        sideRow(thread, "kept", priorReportAt(thread) ?? thread.latestRun?.completedAt ?? null),
      );
    }
  }
  const newestFirst = (a: InboxRow, b: InboxRow) => (b.at ?? "").localeCompare(a.at ?? "");
  return {
    heldKeys: input.heldKeys,
    work: work.sort(compareInboxRows),
    sides: {
      working: working.sort(newestFirst),
      // The soonest wake first.
      snoozed: snoozed.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "")),
      kept: kept.sort(newestFirst),
    },
    threads,
    now,
  };
}

/** The next snooze to end by itself; one without an end never does. */
export function nextToWake(snoozed: ReadonlyArray<ThreadInboxRow>): ThreadInboxRow | null {
  return snoozed.find((row) => row.at !== null && !isIndefiniteSnooze(row.at)) ?? null;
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

export const needsAnswer = (row: InboxRow): boolean =>
  row.group === "needs" || (row.kind === "app" && row.reader.needsYou);

/** Whether a blocked thread needs this kind of thing, among others or not. */
export const needsKind = (row: InboxRow, kind: NeedKind): boolean =>
  row.kind === "thread" && row.needs?.some((need) => need.kinds.includes(kind)) === true;

/** What a stopped row says first (X1). Null for a row that didn't stop. */
export function stopReason(
  { reason, stopError }: Pick<ThreadInboxRow, "reason" | "stopError">,
  superseded = false,
): { readonly label: string; readonly text: string } | null {
  if (reason !== "failed" && reason !== "interrupted" && reason !== "limited") return null;
  const text = stopError?.trim() ?? "";
  if (text === "")
    return {
      label: "Why it stopped",
      // The thread's error is another run's by now, and this one's may have come after it was held.
      text: superseded ? "Its reason isn’t available any more" : "No reason reported",
    };
  // T3 keeps a session's last error, so after an interruption it can be from an earlier run.
  return { label: reason === "interrupted" ? "Last error reported" : "Why it stopped", text };
}

/** The reply of one run, never an older one standing in for it. */
export function replyOfRun(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "turnItems">,
  runId: string | null,
  reportAt?: string,
) {
  const runs = projection.runs.filter((run) =>
    reportAt === undefined
      ? run.id === runId
      : run.status === "completed" &&
        run.id !== runId &&
        run.completedAt?.epochMilliseconds === Date.parse(reportAt),
  );
  return runs.length === 1 ? latestReply({ ...projection, runs }).reply : null;
}

/**
 * Custom (tkstang/home-cards): what the run that asked has written, found by the question's time,
 * since threads use a label like D2 again later. Null while it has written nothing, or isn't loaded.
 */
export function askingReply(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "turnItems">,
  askedAt: string,
): { readonly text: string; readonly isDone: boolean } | null {
  const at = Date.parse(askedAt);
  const run = projection.runs
    .filter(({ startedAt }) => startedAt !== null && startedAt.epochMilliseconds <= at)
    .toSorted((a, b) => b.ordinal - a.ordinal)[0];
  if (run === undefined) return null;
  const isDone = run.completedAt !== null;
  const text = isDone
    ? replyOfRun(projection, run.id)?.text
    : projection.messages
        .findLast(({ role, runId }) => role === "assistant" && runId === run.id)
        ?.text.trim();
  return text ? { text, isDone } : null;
}

/** The last thing the agent wrote up to the end of a run, never what a later run wrote. */
export function replyUpToRun(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages">,
  runId: string | null,
) {
  const shown = projection.runs.find((run) => run.id === runId);
  if (shown === undefined) return null;
  const upTo = new Set<string>(
    projection.runs.filter((run) => run.ordinal <= shown.ordinal).map((run) => run.id),
  );
  return (
    projection.messages.findLast(
      (message) =>
        message.role === "assistant" && message.runId !== null && upTo.has(message.runId),
    ) ?? null
  );
}

/**
 * The run to name when settling a thread that shows `shown`, so the server refuses if a newer one
 * has come up. The server compares with the thread's newest run of all, and its list passes over
 * some: T3's own idle compactions, held messages and messages cancelled before they ran. Naming the
 * shown run on such a thread would be refused every time.
 */
export function runToSettle(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "turnItems"> | null,
  shown: RunId | null,
  reason: InboxReason | null,
): RunId | undefined {
  const run = projection?.runs.find((candidate) => candidate.id === shown);
  if (!projection || !run) return shown ?? undefined;
  const later = projection.runs
    .filter((candidate) => candidate.ordinal > run.ordinal)
    .toSorted((a, b) => b.ordinal - a.ordinal);
  const passedOver = (candidate: (typeof later)[number]) => {
    // A usage limit stays the thread's status while messages queue up behind it.
    if (candidate.status === "queued") return candidate.queueHeld === true || reason === "limited";
    if (candidate.status === "cancelled" && candidate.startedAt === null) return true;
    return (
      candidate.status !== "failed" &&
      projection.messages.some(
        (message) =>
          message.id === candidate.userMessageId && idleCompactionOf(message) !== undefined,
      ) &&
      !projection.turnItems.some(
        (item) =>
          item.runId === candidate.id && item.type === "compaction" && item.status === "failed",
      )
    );
  };
  return later[0] !== undefined && later.every(passedOver) ? later[0].id : run.id;
}

/** A settle the server refused because the thread had moved on. */
export const isNewerRunRefusal = (error: unknown): boolean =>
  /another run before settlement/iu.test(error instanceof Error ? error.message : String(error));
