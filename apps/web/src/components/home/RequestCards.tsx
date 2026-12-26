/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox, tkstang/sidebar-answer): the cards that answer a thread's question or
// approval in place, in Home's Inbox and beside a sidebar row. Drafts and sends are shared by both.
import {
  ANSWER_OR_NOTE,
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  takesNote,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/answer-notes";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import {
  type AtomCommandResult,
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  seedUserInputDraftAnswers,
  type ThreadPendingApproval,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import { type Ref, useImperativeHandle } from "react";
import { create } from "zustand";

import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { cn } from "../../lib/utils";
import { ApprovalText } from "../chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { Button } from "../ui/button";
import { QUESTION_CARD } from "./homeStatusColors";

/** Keys the surface around a question hands it first; true when the question used the key. */
export interface RequestCardKeys {
  readonly key: (event: KeyboardEvent) => boolean;
}

export type RequestSendOutcome =
  /** `decision` for an approval. */
  | { readonly ok: true; readonly decision?: ProviderApprovalDecision }
  | { readonly ok: false; readonly message: string };

/**
 * By `environmentId:threadId:requestId`, so a draft survives moving to another row. A draft whose
 * question is no longer pending was never sent: `UnsentDraft` shows its text.
 */
const useRequestDrafts = create<{
  readonly drafts: Record<string, Record<string, PendingUserInputDraftAnswer>>;
  readonly questionIndex: Record<string, number>;
  /**
   * Requests this app is answering or has answered. Every surface reads it, and "sent" stays: a
   * request can still list as pending for a moment after the server took its answer.
   */
  readonly sends: Record<string, "sending" | "sent">;
  /** Why the last send failed, kept here so a card opened again meanwhile shows it. */
  readonly errors: Record<string, string>;
}>(() => ({ drafts: {}, questionIndex: {}, sends: {}, errors: {} }));

const requestKey = (environmentId: string, threadId: string, requestId: string) =>
  `${environmentId}:${threadId}:${requestId}`;

/** The answer may have arrived, so nothing may claim that it was not sent. */
const UNCONFIRMED = "T3 didn’t confirm this response. Check the thread before you answer again.";

/** False when the request is already being answered, so no request is answered twice. */
function claimSend(key: string): boolean {
  if (useRequestDrafts.getState().sends[key] !== undefined) return false;
  useRequestDrafts.setState(({ sends, errors }) => {
    const { [key]: previous, ...rest } = errors;
    return {
      sends: { ...sends, [key]: "sending" },
      errors: previous === UNCONFIRMED ? errors : rest,
    };
  });
  return true;
}

/** `error` is null for an answer the server took. */
function endSend(key: string, error: string): string;
function endSend(key: string, error: null): null;
function endSend(key: string, error: string | null) {
  // A refused retry says nothing about an earlier response whose acknowledgement was lost.
  const message =
    error !== null && useRequestDrafts.getState().errors[key] === UNCONFIRMED ? UNCONFIRMED : error;
  useRequestDrafts.setState(({ sends, errors }) => {
    if (message === null) {
      const { [key]: _error, ...rest } = errors;
      return { sends: { ...sends, [key]: "sent" }, errors: rest };
    }
    const { [key]: _send, ...rest } = sends;
    return { sends: rest, errors: { ...errors, [key]: message } };
  });
  return message;
}

function sendFailureMessage(
  result: Extract<AtomCommandResult<unknown, unknown>, { readonly _tag: "Failure" }>,
  fallback: string,
): string {
  if (isAtomCommandOutcomeUnknown(result)) {
    return UNCONFIRMED;
  }
  const failure = squashAtomCommandFailure(result);
  return failure instanceof Error ? failure.message : fallback;
}

/** Whether this app is answering the request, or has. */
export function useRequestSend(ref: ScopedThreadRef, requestId: string | null) {
  return useRequestDrafts((store) =>
    requestId === null
      ? undefined
      : store.sends[requestKey(ref.environmentId, ref.threadId, requestId)],
  );
}

/** Whether the last response may have arrived without confirmation. */
export function useRequestUnconfirmed(ref: ScopedThreadRef, requestId: string) {
  return useRequestDrafts(
    (store) => store.errors[requestKey(ref.environmentId, ref.threadId, requestId)] === UNCONFIRMED,
  );
}

function forgetDraft(key: string) {
  useRequestDrafts.setState(({ drafts, questionIndex }) => {
    const next = { ...drafts };
    delete next[key];
    const nextIndex = { ...questionIndex };
    delete nextIndex[key];
    return { drafts: next, questionIndex: nextIndex };
  });
}

function draftText(drafts: Record<string, PendingUserInputDraftAnswer> | undefined): string {
  return Object.values(drafts ?? {})
    .map((draft) => draft.customAnswer?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n");
}

/** Whether this question has typed text, here or beside a sidebar row, that hasn't been sent. */
export function hasUnsentCardAnswer(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  requestId: string,
): boolean {
  const key = requestKey(environmentId, threadId, requestId);
  const { drafts, sends } = useRequestDrafts.getState();
  return sends[key] === undefined && draftText(drafts[key]) !== "";
}

/**
 * What was typed for a question that closed unsent: the given request's, or without one that of
 * any of the thread's requests no longer pending.
 */
export function UnsentDraft(props: {
  readonly threadRef: ScopedThreadRef;
  readonly pendingIds: ReadonlySet<string>;
  readonly requestId?: string;
}) {
  const { environmentId, threadId } = props.threadRef;
  const prefix = requestKey(environmentId, threadId, "");
  const allDrafts = useRequestDrafts((store) => store.drafts);
  // An answer on its way, or taken, is not a dropped draft, even once its question has closed.
  const sends = useRequestDrafts((store) => store.sends);
  const droppedKey = Object.keys(allDrafts).find(
    (key) =>
      key.startsWith(prefix) &&
      (props.requestId === undefined || key === prefix + props.requestId) &&
      !props.pendingIds.has(key.slice(prefix.length)) &&
      sends[key] === undefined &&
      draftText(allDrafts[key]) !== "",
  );
  const unconfirmed = useRequestDrafts(
    (store) => droppedKey !== undefined && store.errors[droppedKey] === UNCONFIRMED,
  );
  if (droppedKey === undefined) return null;
  return (
    <div role="status" className="rounded-md border border-warning/40 p-2 text-xs">
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 font-medium text-warning">
          {unconfirmed
            ? "Question closed in T3 · your answer may have arrived"
            : "Question closed in T3 · your draft wasn’t sent"}
        </span>
        <button
          type="button"
          aria-label="Forget the draft"
          className="cursor-pointer text-muted-foreground hover:text-foreground"
          onClick={() => forgetDraft(droppedKey)}
        >
          ✕
        </button>
      </div>
      <p className="whitespace-pre-wrap select-text">{draftText(allDrafts[droppedKey])}</p>
    </div>
  );
}

export function QuestionCard(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly request: ThreadPendingUserInput;
  readonly keysRef: Ref<RequestCardKeys | null>;
  readonly onSendEnd?: ((outcome: RequestSendOutcome) => void) | undefined;
}) {
  const { request } = props;
  const key = requestKey(props.environmentId, props.threadId, request.requestId);
  const stored = useRequestDrafts((store) => store.drafts[key]);
  // Prefilled answers count as drafts, as in the composer.
  const drafts: Record<string, PendingUserInputDraftAnswer> = seedUserInputDraftAnswers(
    request.questions,
    stored ?? {},
  );
  const index = Math.min(
    useRequestDrafts((store) => store.questionIndex[key]) ?? 0,
    request.questions.length - 1,
  );
  const question = request.questions[index]!;
  const draft = drafts[question.id];
  const canRespond =
    useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope) &&
    request.responseCapability !== "not_resumable";
  const respond = useAtomCommand(threadEnvironment.respondToUserInput, { reportFailure: false });
  const sending = useRequestDrafts((store) => store.sends[key] !== undefined);
  const error = useRequestDrafts((store) => store.errors[key]);
  const setDraft = (next: PendingUserInputDraftAnswer) =>
    useRequestDrafts.setState(({ drafts: all }) => ({
      drafts: { ...all, [key]: { ...all[key], [question.id]: next } },
    }));
  const setIndex = (next: number) =>
    useRequestDrafts.setState(({ questionIndex }) => ({
      questionIndex: { ...questionIndex, [key]: next },
    }));
  const answers = buildPendingUserInputAnswers(request.questions, drafts);
  const answered = buildPendingUserInputAnswers([question], drafts) !== null;
  // An untouched multi-select or optional question already "answers" none; Enter waits for a touch.
  const touched = stored?.[question.id] !== undefined || question.initialAnswer !== undefined;
  const last = index >= request.questions.length - 1;

  const send = async () => {
    if (!canRespond || answers === null || !claimSend(key)) return;
    const result = await respond({
      environmentId: props.environmentId,
      input: { threadId: props.threadId, requestId: request.requestId, answers },
    });
    if (result._tag === "Failure") {
      const message = endSend(key, sendFailureMessage(result, "Couldn’t send the answer."));
      props.onSendEnd?.({ ok: false, message });
      return;
    }
    endSend(key, null);
    props.onSendEnd?.({ ok: true });
  };
  const advance = () => {
    if (!answered) return;
    if (last) void send();
    else setIndex(index + 1);
  };
  const pick = (optionIndex: number) => {
    const option = question.options[optionIndex];
    if (option)
      setDraft(
        togglePendingUserInputOptionSelection(question, draft, option.value ?? option.label),
      );
  };
  // A digit picks an option and Enter sends: one stray key never sends an answer (Thomas, S1).
  const handleKey = (event: KeyboardEvent): boolean => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return false;
    if (!canRespond || sending) return false;
    if (/^[1-9]$/.test(event.key)) {
      if (Number(event.key) > question.options.length) return false;
      pick(Number(event.key) - 1);
      return true;
    }
    if (event.key === "Enter" && answered && touched) {
      advance();
      return true;
    }
    return false;
  };
  useImperativeHandle(props.keysRef, () => ({ key: handleKey }));

  return (
    <section
      className={cn("flex flex-col gap-2 rounded-md border p-3", QUESTION_CARD.border)}
      aria-label="Question"
    >
      <p className={cn("text-2xs font-semibold", QUESTION_CARD.label)}>
        {request.questions.length > 1
          ? `Question ${index + 1} of ${request.questions.length}`
          : "Question"}
        {question.multiSelect ? " · Choose any" : ""}
      </p>
      <p className="text-sm font-semibold">{question.question}</p>
      <div className="flex flex-col gap-1.5">
        {question.options.map((option, at) => {
          const selected = isPendingUserInputOptionSelected(
            question,
            draft,
            option.value ?? option.label,
          );
          return (
            <button
              key={option.value ?? option.label}
              type="button"
              disabled={!canRespond || sending}
              aria-pressed={selected}
              onClick={(event) => {
                // The second click of a double click would unpick an option that has a note.
                if (event.detail < 2 || question.multiSelect) pick(at);
              }}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1.5 text-left text-sm hover:bg-accent/50 disabled:cursor-default",
                selected && "border-primary/60 bg-primary/10",
              )}
            >
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded bg-muted text-2xs font-bold">
                {at < 9 ? at + 1 : ""}
              </span>
              <span className="min-w-0">
                <span className="block">{option.label}</span>
                {option.description && option.description !== option.label ? (
                  <span className="block text-xs text-muted-foreground">{option.description}</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      {question.allowCustomAnswer === false ? null : (
        <textarea
          rows={2}
          value={draft?.customAnswer ?? ""}
          disabled={!canRespond || sending}
          placeholder={takesNote(question) ? ANSWER_OR_NOTE : "Type an answer…"}
          aria-label="Your answer"
          onChange={(event) =>
            setDraft(setPendingUserInputCustomAnswer(question, draft, event.target.value))
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              // The box stays for the next question, so a held key would answer that one too.
              if (!event.repeat) advance();
            }
          }}
          className="resize-none rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      )}
      <div className="flex items-center gap-2">
        {index > 0 ? (
          <Button variant="ghost" size="compact" onClick={() => setIndex(index - 1)}>
            Back
          </Button>
        ) : null}
        <span className="flex-1 text-xs text-muted-foreground">
          {canRespond ? "Pick with 1–9, send with ⏎" : "You can’t answer from here."}
        </span>
        <Button
          size="compact"
          disabled={!canRespond || sending || !answered}
          onKeyDown={(event) => {
            // A held Enter clicks again and again, and Next turns into Answer under it.
            if (event.key === "Enter" && event.repeat) event.preventDefault();
          }}
          onClick={(event) => {
            // The second click of a double click on Next would send a last question nobody read.
            if (last && event.detail > 1) return;
            advance();
          }}
        >
          {last ? (sending ? "Sending…" : "Answer") : "Next"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function ApprovalCard(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly approval: ThreadPendingApproval;
  readonly onSendEnd?: ((outcome: RequestSendOutcome) => void) | undefined;
}) {
  const { approval } = props;
  const key = requestKey(props.environmentId, props.threadId, approval.requestId);
  const canRespond = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const responding = useRequestDrafts((store) => store.sends[key] !== undefined);
  const error = useRequestDrafts((store) => store.errors[key]);
  return (
    <section
      className="flex flex-col gap-2 rounded-md border border-warning/40 p-3 text-sm"
      aria-label="Approval"
    >
      <p className="text-2xs font-semibold text-warning">Approval</p>
      <ApprovalText text={approval.detail || approval.requestKind} />
      {approval.reason ? <p className="text-xs text-muted-foreground">{approval.reason}</p> : null}
      {approval.responseCapability !== "live" ? (
        <p className="text-xs text-warning">
          The provider process is gone. Open the thread to interrupt or restart it.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <ComposerPendingApprovalActions
          environmentId={props.environmentId}
          requestId={approval.requestId}
          isResponding={responding}
          canRespond={approval.responseCapability === "live"}
          disabled={!canRespond}
          options={approval.options}
          onRespondToApproval={async (requestId, decision) => {
            if (!canRespond || !claimSend(key)) return;
            const result = await respond({
              environmentId: props.environmentId,
              input: { threadId: props.threadId, requestId, decision },
            });
            if (result._tag === "Failure") {
              const message = endSend(
                key,
                sendFailureMessage(result, "Couldn’t send the decision."),
              );
              props.onSendEnd?.({ ok: false, message });
              return result;
            }
            endSend(key, null);
            props.onSendEnd?.({ ok: true, decision });
            return result;
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
