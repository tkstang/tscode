import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import type { ThreadChoice } from "./needSnoozes.ts";

// Only the leading request has an ID on older shells. Use the run and the best available
// edge for aggregate signals. Never copy a reply, a guest message or error text into sync.
export function needIdentities(
  thread: Thread,
  sources?: readonly string[],
  includeReply = !!thread.replyAsks && !thread.openQuestions,
) {
  const request = thread.source?.pendingRuntimeRequest;
  const run = thread.latestRun?.runId ?? thread.runtime?.activeRunId ?? "";
  const names: Record<string, readonly string[]> = {};
  if (thread.hasPendingApprovals) names.approval = ["approval:" + (request?.id ?? run)];
  if (thread.pendingSubagentRequest)
    names.subagent = sources?.length
      ? sources
      : ["sub:" + thread.pendingSubagentRequest + ":" + run];
  if (thread.hasPendingUserInput) {
    const cards = (thread.pendingBackgroundTasks ?? [])
      .filter((t) => t.needsUserAction)
      .map((t) => "task:" + t.taskId + ":" + (t.needsUserActionAt ?? t.runId ?? run));
    if (request?.kind === "user_input") cards.push("card:" + request.id);
    if (!cards.length) cards.push("input:" + (thread.pendingUserInputAt ?? run));
    names.input = cards;
  }
  if (thread.pendingGuestMessageCount)
    names.guest = [
      "guest:" + thread.pendingGuestMessageCount + ":" + (thread.latestUserMessageAt ?? run),
    ];
  if (
    thread.runtime?.status === "failed" &&
    (thread.runtime.lastErrorClass === "usage_limit" ||
      thread.latestRun?.status !== "failed" ||
      hasUnseenRunFailure(thread))
  )
    names.failure = [
      "failure:" + (thread.latestRun?.status === "failed" ? run : thread.runtime.updatedAt),
    ];
  if (includeReply && run) names.reply = ["reply:" + run];
  return names;
}

export function heldKinds(
  thread: Thread,
  choice: ThreadChoice | undefined,
  sources?: readonly string[],
) {
  if (!choice) return;
  const mask: Record<string, true> = {};
  for (const [kind, ids] of Object.entries(needIdentities(thread, sources, true))) {
    if (ids.every((id) => (choice.holds[id] ?? 0) > 0)) mask[kind] = true;
  }
  return Object.keys(mask).length ? mask : undefined;
}
