// Custom (tkstang/bulk-send): which threads a bulk message goes to, and what is said about it.
import {
  isProviderSkillUserInvocable,
  resolveProviderSkillsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import {
  effectiveSnoozed,
  hasQueuedTurnStart,
  type ThreadSnoozeShell,
} from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import {
  isProviderWorkspaceSnapshotPending,
  type ServerProvider,
  type ServerProviderSkill,
} from "@t3tools/contracts/server";
import { matchInlineSkills } from "@t3tools/shared/inlineSkills";

export const countOf = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/**
 * The skills a thread can run, or null while that is not known: its machine is not connected, or
 * its folder's scan has not finished. Unknown is never "missing": the message still goes there.
 */
export function knownSkills(input: {
  readonly connected: boolean;
  readonly provider: ServerProvider | undefined;
  readonly cwd: string | null;
}): ReadonlyArray<ServerProviderSkill> | null {
  const { connected, provider, cwd } = input;
  if (!connected || !provider || cwd === null) return null;
  const snapshot = provider.workspaceSnapshots?.find((candidate) => candidate.cwd === cwd);
  // A fallback snapshot lists another folder's skills.
  if (!snapshot || snapshot.fallbackCwd || isProviderWorkspaceSnapshotPending(snapshot)) {
    return null;
  }
  return resolveProviderSkillsForCwd(provider, cwd).filter(isProviderSkillUserInvocable);
}

/**
 * The skills `text` names. A `$word` counts once a thread the composer opened with has a skill by
 * that name, or it was picked from the list; any other is plain text, such as `$HOME`.
 */
export function skillsNamed(
  text: string,
  known: ReadonlyArray<Pick<ServerProviderSkill, "name">>,
): ReadonlyArray<string> {
  return [...new Set([...matchInlineSkills(text, known)].map((match) => match.skill.name))];
}

export type SendSource = "threads" | "group";
type ParkableThread = ThreadSnoozeShell & Pick<EnvironmentThreadShell, "settledOverride">;
type RecipientShell = ParkableThread &
  Parameters<typeof isThreadAwaitingUser>[0] &
  Pick<EnvironmentThreadShell, "archivedAt">;

/** Why a thread can't take the message, or null when it can. */
export function skipReason(input: {
  readonly source: SendSource;
  readonly now: string;
  readonly thread: RecipientShell | null;
  readonly readOnly: boolean;
  readonly skills: ReadonlyArray<Pick<ServerProviderSkill, "name">> | null;
  readonly named: ReadonlyArray<string>;
}): string | null {
  const { thread, skills } = input;
  if (thread === null || thread.archivedAt !== null) return "no longer listed";
  // Blocked on a reply has no open card, so a message is what it waits for (tkstang/reply-asks).
  const { replyAsks: _replyAsks, ...requests } = thread;
  if (isThreadAwaitingUser(requests)) return "waiting on your input";
  if (input.readOnly) return "read-only here";
  if (input.source === "group" && isSetAside(thread, input.now)) return "settled or snoozed";
  if (skills === null) return null;
  const missing = input.named.find((name) => !skills.some((skill) => skill.name === name));
  return missing === undefined ? null : `doesn't have $${missing}`;
}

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

export type SendResult = "sending" | "sent" | "queued" | "failed" | "unknown" | "skipped";

/** The one notice a finished send leaves. */
export function sendNotice(results: Iterable<SendResult>): string {
  const count = { sending: 0, sent: 0, queued: 0, failed: 0, unknown: 0, skipped: 0 };
  for (const result of results) count[result] += 1;
  return [
    `Sent to ${countOf(count.sent + count.queued, "thread")}.`,
    count.queued > 0
      ? `Queued in ${count.queued} that ${count.queued === 1 ? "is" : "are"} still working.`
      : "",
    count.failed > 0 ? `${count.failed} failed.` : "",
    count.unknown > 0 ? `${count.unknown} not confirmed.` : "",
    count.skipped > 0 ? `${count.skipped} skipped.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
