/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox): the Inbox's preview of the selected thread. It subscribes only that
// thread, answers its question or approval in place, and keeps a draft a closed question drops.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  seedUserInputDraftAnswers,
  type ThreadPendingApproval,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { type ReactNode, type Ref, useImperativeHandle, useState } from "react";
import { create } from "zustand";

import { useEnvironmentScope } from "../../state/session";
import {
  environmentThreadDetails,
  threadEnvironment,
  useEnvironmentThread,
} from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { ApprovalText } from "../chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { Button } from "../ui/button";
import { type InboxRow } from "./homeInbox.logic";

/** Keys the Inbox hands the preview first; true when the preview used the key. */
export interface InboxPreviewKeys {
  readonly key: (event: KeyboardEvent) => boolean;
}

/**
 * Drafts by `environmentId:threadId:requestId`, so a draft survives moving to another row. A
 * draft whose question is no longer pending was never sent: the preview shows its text.
 */
const useInboxDrafts = create<{
  readonly drafts: Record<string, Record<string, PendingUserInputDraftAnswer>>;
  readonly questionIndex: Record<string, number>;
}>(() => ({ drafts: {}, questionIndex: {} }));

const draftKey = (environmentId: string, threadId: string, requestId: string) =>
  `${environmentId}:${threadId}:${requestId}`;

function forgetDraft(key: string) {
  useInboxDrafts.setState(({ drafts, questionIndex }) => {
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

export function HomeInboxPreview(props: {
  readonly row: InboxRow;
  readonly shell: EnvironmentThreadShell | undefined;
  readonly project: string | null;
  readonly environment: string | null;
  readonly actions: ReactNode;
  readonly keysRef: Ref<InboxPreviewKeys | null>;
}) {
  const { row } = props;
  const ref = scopeThreadRef(row.environmentId, row.threadId);
  const state = useEnvironmentThread(row.environmentId, row.threadId);
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const projection = Option.getOrNull(state.data);
  const latest = projection?.messages.findLast((message) => message.role === "assistant");
  const userInput = pending?.userInputs[0];
  const approval = pending?.approvals[0];
  const pendingIds = new Set<string>([
    ...(pending?.userInputs ?? []).map((input) => input.requestId),
    ...(pending?.approvals ?? []).map((entry) => entry.requestId),
  ]);
  const prefix = `${row.environmentId}:${row.threadId}:`;
  const allDrafts = useInboxDrafts((store) => store.drafts);
  // Only once the thread has loaded, so a reconnect never shows a draft as dropped.
  const droppedKey =
    projection === null
      ? undefined
      : Object.keys(allDrafts).find(
          (key) =>
            key.startsWith(prefix) &&
            !pendingIds.has(key.slice(prefix.length)) &&
            draftText(allDrafts[key]) !== "",
        );
  const dropped = droppedKey === undefined ? null : draftText(allDrafts[droppedKey]);
  const meta = [props.project, props.environment].filter(Boolean).join(" · ");

  return (
    <div
      className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4"
      data-custom="home-inbox-preview"
    >
      <header className="min-w-0">
        <h2 className="truncate text-sm font-semibold">{row.title}</h2>
        {meta ? <p className="truncate text-xs text-muted-foreground">{meta}</p> : null}
      </header>
      {props.actions}
      {dropped ? (
        <div role="status" className="rounded-md border border-warning/40 p-2 text-xs">
          <div className="mb-1 flex items-center gap-2">
            <span className="flex-1 font-medium text-warning">
              Question closed in T3 · your draft wasn’t sent
            </span>
            <button
              type="button"
              aria-label="Forget the draft"
              className="cursor-pointer text-muted-foreground hover:text-foreground"
              onClick={() => droppedKey !== undefined && forgetDraft(droppedKey)}
            >
              ✕
            </button>
          </div>
          <p className="whitespace-pre-wrap select-text">{dropped}</p>
        </div>
      ) : null}
      {latest ? (
        <div className="max-h-72 min-h-0 overflow-y-auto border-l-2 pl-3 text-sm text-muted-foreground">
          <ChatMarkdown
            text={latest.text}
            cwd={undefined}
            environmentId={row.environmentId}
            threadRef={ref}
            isStreaming={latest.streaming}
          />
        </div>
      ) : projection === null ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : null}
      {userInput && userInput.questions.length > 0 ? (
        <QuestionCard
          key={userInput.requestId}
          environmentId={row.environmentId}
          threadId={row.threadId}
          request={userInput}
          keysRef={props.keysRef}
        />
      ) : null}
      {approval && !(userInput && userInput.questions.length > 0) ? (
        <ApprovalCard
          key={approval.requestId}
          environmentId={row.environmentId}
          threadId={row.threadId}
          approval={approval}
        />
      ) : null}
    </div>
  );
}

function QuestionCard(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly request: ThreadPendingUserInput;
  readonly keysRef: Ref<InboxPreviewKeys | null>;
}) {
  const { request } = props;
  const key = draftKey(props.environmentId, props.threadId, request.requestId);
  const stored = useInboxDrafts((store) => store.drafts[key]);
  // Prefilled answers count as drafts, as in the composer.
  const drafts: Record<string, PendingUserInputDraftAnswer> = seedUserInputDraftAnswers(
    request.questions,
    stored ?? {},
  );
  const index = Math.min(
    useInboxDrafts((store) => store.questionIndex[key]) ?? 0,
    request.questions.length - 1,
  );
  const question = request.questions[index]!;
  const draft = drafts[question.id];
  const canRespond =
    useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope) &&
    request.responseCapability !== "not_resumable";
  const respond = useAtomCommand(threadEnvironment.respondToUserInput, { reportFailure: false });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setDraft = (next: PendingUserInputDraftAnswer) =>
    useInboxDrafts.setState(({ drafts: all }) => ({
      drafts: { ...all, [key]: { ...all[key], [question.id]: next } },
    }));
  const setIndex = (next: number) =>
    useInboxDrafts.setState(({ questionIndex }) => ({
      questionIndex: { ...questionIndex, [key]: next },
    }));
  const answers = buildPendingUserInputAnswers(request.questions, drafts);
  const answered = buildPendingUserInputAnswers([question], drafts) !== null;
  // An untouched multi-select or optional question already "answers" none; Enter waits for a touch.
  const touched = stored?.[question.id] !== undefined || question.initialAnswer !== undefined;
  const last = index >= request.questions.length - 1;

  const send = async () => {
    if (!canRespond || sending || answers === null) return;
    setSending(true);
    setError(null);
    // Taken out first, so a request that closes before the reply never shows it as dropped.
    const before = useInboxDrafts.getState().drafts[key];
    forgetDraft(key);
    const result = await respond({
      environmentId: props.environmentId,
      input: { threadId: props.threadId, requestId: request.requestId, answers },
    });
    if (result._tag === "Failure") {
      if (before !== undefined)
        useInboxDrafts.setState(({ drafts: all }) => ({ drafts: { ...all, [key]: before } }));
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setError(failure instanceof Error ? failure.message : "Couldn’t send the answer.");
      }
    }
    setSending(false);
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
      className="flex flex-col gap-2 rounded-md border border-warning/40 p-3"
      aria-label="Question"
    >
      <p className="text-2xs font-semibold text-warning">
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
              onClick={() => pick(at)}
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
          placeholder="Type an answer…"
          aria-label="Your answer"
          onChange={(event) =>
            setDraft(setPendingUserInputCustomAnswer(question, draft, event.target.value))
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              advance();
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
        <Button size="compact" disabled={!canRespond || sending || !answered} onClick={advance}>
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

function ApprovalCard(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly approval: ThreadPendingApproval;
}) {
  const { approval } = props;
  const canRespond = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
            if (!canRespond || responding) return;
            setResponding(true);
            setError(null);
            const result = await respond({
              environmentId: props.environmentId,
              input: { threadId: props.threadId, requestId, decision },
            });
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const failure = squashAtomCommandFailure(result);
              setError(failure instanceof Error ? failure.message : "Couldn’t send the decision.");
            }
            setResponding(false);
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
