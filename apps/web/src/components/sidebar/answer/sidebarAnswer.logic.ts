/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/sidebar-answer): which waits a row can answer, and which request the answer
// goes to. See fork/features/sidebar-answer.md.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  PendingThreadRequests,
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";

/** What a waiting row's mark does. `requestId` is null when only the thread itself can answer. */
export interface SidebarRowWait {
  readonly requestId: RuntimeRequestId | null;
  readonly hint: string;
}

/**
 * Null for a row that waits on nothing. A subagent's request rolls up to its parent's row, and a
 * secret or link card, a step outside the thread and a guest's message have no question here.
 */
export function resolveSidebarRowWait(
  thread: Pick<EnvironmentThreadShell, "replyAsks" | "replyNeeds"> & {
    readonly source: Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest">;
  },
  status: ThreadListStatus,
): SidebarRowWait | null {
  const request = thread.source.pendingRuntimeRequest;
  const need = thread.replyNeeds?.[0];
  switch (status) {
    case "approval":
      return request &&
        request.kind !== "user_input" &&
        request.kind !== "auth_refresh" &&
        request.kind !== "dynamic_tool_call"
        ? { requestId: request.id, hint: "Needs approval. Answer here" }
        : { requestId: null, hint: "Needs approval. Opens the thread" };
    case "input":
      return request?.kind === "user_input" && request.userOnly !== true
        ? { requestId: request.id, hint: "Needs input. Answer here" }
        : { requestId: null, hint: "Needs input. Opens the thread" };
    case "action":
      return {
        requestId: null,
        hint: thread.replyAsks
          ? `${need ? needName(need) : "Blocked on your reply"}. Opens the thread`
          : "Needs you to do something. Opens the thread",
      };
    case "request":
      return { requestId: null, hint: "Guest request. Opens the thread" };
    default:
      return null;
  }
}

export type AnswerableRequest =
  | { readonly kind: "approval"; readonly request: ThreadPendingApproval }
  | { readonly kind: "input"; readonly request: ThreadPendingUserInput };

/** The thread's pending requests, questions first, as Home's Inbox takes them. */
export function answerableRequests(
  pending: PendingThreadRequests | null,
): ReadonlyArray<AnswerableRequest> {
  if (pending === null) return [];
  return [
    ...pending.userInputs.map((request) => ({ kind: "input" as const, request })),
    ...pending.approvals.map((request) => ({ kind: "approval" as const, request })),
  ];
}

/** False for a question with no choice to pick and no room to type, which only the thread shows. */
export function canAnswerInPlace(answerable: AnswerableRequest): boolean {
  if (answerable.kind === "approval") return true;
  const { questions } = answerable.request;
  const takesAnswer = (question: (typeof questions)[number]) =>
    question.options.length > 0 || question.allowCustomAnswer !== false;
  return (
    questions.some(takesAnswer) &&
    questions.every((question) => takesAnswer(question) || question.required === false)
  );
}
