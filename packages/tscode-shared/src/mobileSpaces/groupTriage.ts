import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import {
  effectiveSnoozed,
  hasQueuedTurnStart,
  type ThreadSnoozeShell,
} from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
type ParkableThread = ThreadSnoozeShell & Pick<EnvironmentThreadShell, "settledOverride">;
/** A group's message leaves these alone, since it would bring them back. */
export const isSetAside = (thread: ParkableThread, now: string): boolean =>
  thread.settledOverride === "settled" || effectiveSnoozed(thread, { now });

/** Threads Settle finished takes: done or failed and seen, and not set aside already. */
export function isFinishedThread(thread: EnvironmentThreadShell, now: string): boolean {
  return (
    !isSetAside(thread, now) &&
    !isThreadAwaitingUser(thread) &&
    !hasQueuedTurnStart(thread, { now }) &&
    // A proposed plan is waiting on the user too, though its row reads as ready.
    !(thread.interactionMode === "plan" && thread.hasActionableProposedPlan) &&
    resolveThreadListRowStatus(thread) === "ready"
  );
}

/** The time that marks a thread read: the same one its row's status mark uses. */
export function readTime(thread: EnvironmentThreadShell): string {
  const completedAt = thread.latestRun?.completedAt ?? thread.updatedAt;
  return Date.parse(thread.updatedAt) > Date.parse(completedAt) ? thread.updatedAt : completedAt;
}
