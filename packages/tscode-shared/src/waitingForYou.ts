// Which threads need a person, for Home and voice on every client. Custom: moved out of the web
// app's homePage.logic so the phone shares it (tkstang/mobile-voice).
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  effectiveSnoozed,
  type ThreadSnoozeShell,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";

export type HomeThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "projectId"
  | "title"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingUserInputAt"
  | "needsHeld"
  | "replyAsks"
  | "openQuestions"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "runtime"
  | "blockedOnThreadWait"
  | "connectionPhase"
  | "remoteWorking"
  | "pendingBackgroundTasks"
  | "latestRun"
  | "lastVisitedAt"
  | "archivedAt"
  | "deletedAt"
  | "settledOverride"
  | "snoozedUntil"
  | "updatedAt"
  | "pullRequests"
> &
  Omit<ThreadSnoozeShell, "source"> & {
    /** Read for runtime requests and, since 6288, whether the latest run was quiet. */
    readonly source?: Pick<
      EnvironmentThreadShell["source"],
      "pendingRuntimeRequest" | "latestRunQuiet"
    > & { readonly lastResultAt?: DateTime.Utc | null | undefined };
  };

/** Older shells cannot identify an earlier result. Never substitute the latest quiet check. */
export function priorReportAt(thread: Pick<HomeThread, "source">): string | undefined {
  const source = thread.source;
  return source?.latestRunQuiet && source.lastResultAt != null
    ? DateTime.formatIso(source.lastResultAt)
    : undefined;
}

export function hasUnseenHomeResult(thread: HomeThread): boolean {
  const at = priorReportAt(thread);
  if (at === undefined || !thread.latestRun) return hasUnseenCompletion(thread);
  return hasUnseenCompletion({
    latestRun: { ...thread.latestRun, completedAt: at },
    lastVisitedAt: thread.lastVisitedAt,
  });
}

/** Why a thread is on the "Waiting for you" panel, most urgent first. */
export type WaitingReason =
  | "approval"
  | "input"
  | "blocked"
  | "request"
  | "failed"
  | "limited"
  | "finished";

const WAITING_RANK: Record<WaitingReason, number> = {
  approval: 0,
  input: 0,
  blocked: 0,
  request: 1,
  failed: 2,
  limited: 3,
  finished: 4,
};

export interface WaitingItem {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly reason: WaitingReason;
  /** When the wait started, best effort: the pending request, else the latest run's end. */
  readonly since: string | null;
}

export function isLive(thread: HomeThread): boolean {
  return thread.archivedAt == null && thread.deletedAt == null;
}

/**
 * `status` is the sidebar row status (`resolveThreadListRowStatus`): a failed run the user has
 * opened settles to ready, while a runtime failure with no failed run to date it stays failed.
 */
function waitingReason(thread: HomeThread, status: ThreadListStatus): WaitingReason | null {
  if (status === "approval" || status === "input" || status === "request") return status;
  // From 6288 a wait on a manual step (no question card) reads "action"; it was "input" before.
  if (status === "action") return thread.replyAsks ? "blocked" : "input";
  if (status === "failed" || status === "limited") return status;
  if (status === "ready" && hasUnseenHomeResult(thread)) return "finished";
  return null;
}

function pendingRequestAt(thread: HomeThread, userInput: boolean): string | null {
  const request = thread.source?.pendingRuntimeRequest;
  if (request == null || (request.kind === "user_input") !== userInput) return null;
  return DateTime.formatIso(request.createdAt);
}

function waitingSince(thread: HomeThread, reason: WaitingReason): string | null {
  if (reason === "input") {
    const askedAt = thread.pendingUserInputAt ?? pendingRequestAt(thread, true);
    if (askedAt) return askedAt;
  }
  if (reason === "approval") {
    const requestedAt = pendingRequestAt(thread, false);
    if (requestedAt) return requestedAt;
  }
  // custom: (tkstang/needs-you-panel)
  if (reason === "blocked" && thread.openQuestions) return thread.openQuestions.since;
  if (reason === "finished" || reason === "blocked")
    return priorReportAt(thread) ?? thread.latestRun?.completedAt ?? null;
  // A runtime failure without a failed run: the run on record is older than the failure.
  if (reason === "failed" && thread.latestRun?.status !== "failed") return thread.updatedAt;
  return thread.latestRun?.completedAt ?? thread.latestRun?.startedAt ?? thread.updatedAt;
}

/**
 * Threads that need a person. Snooze follows T3's own rule (`effectiveSnoozed`): a snoozed
 * question stays hidden until a new request or failure raises a hand. Settle hides only unread
 * results and failures; a question or approval on a settled thread still shows.
 */
export function deriveWaitingForYou(
  threads: ReadonlyArray<HomeThread>,
  options: { readonly now: string; readonly includeFinished?: boolean },
): WaitingItem[] {
  const items: WaitingItem[] = [];
  for (const thread of threads) {
    if (thread.needsHeld || !isLive(thread)) continue;
    const reason = waitingReason(thread, resolveThreadListRowStatus(thread));
    if (reason === null) continue;
    if (reason === "finished" && options.includeFinished === false) continue;
    if (effectiveSnoozed(thread, { now: options.now })) continue;
    const blocking = reason === "approval" || reason === "input" || reason === "request";
    if (!blocking && !thread.openQuestions && thread.settledOverride === "settled") continue;
    items.push({
      environmentId: thread.environmentId,
      threadId: thread.id,
      projectId: thread.projectId,
      title: thread.title,
      reason,
      since: waitingSince(thread, reason),
    });
  }
  return items.sort(
    (a, b) =>
      WAITING_RANK[a.reason] - WAITING_RANK[b.reason] ||
      // Oldest wait first inside a group: it has waited longest.
      compareIso(a.since, b.since),
  );
}

/** Ascending by ISO time; nulls last. */
export function compareIso(a: string | null | undefined, b: string | null | undefined): number {
  const am = a ? Date.parse(a) : Number.NaN;
  const bm = b ? Date.parse(b) : Number.NaN;
  if (Number.isNaN(am) && Number.isNaN(bm)) return 0;
  if (Number.isNaN(am)) return 1;
  if (Number.isNaN(bm)) return -1;
  return am - bm;
}
