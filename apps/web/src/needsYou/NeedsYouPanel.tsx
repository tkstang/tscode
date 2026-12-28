/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-you-panel): the questions agents left open, above the message box. They stay
// there until the user answers. See the maintainer page needs-you-panel.md.
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  type OpenQuestion,
  questionChoices,
  recommendedOption,
} from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";

import ChatMarkdown from "../components/ChatMarkdown";
import { NeedRow } from "../components/chat/needsCard/NeedRow";
import type { NeedsReply } from "../components/chat/needsCard/needsReply";
import { sendToThread } from "../components/home/overviewSend";
import { NEEDS_INPUT_INDIGO } from "../components/Sidebar.logic";
import { Button, InlineButton } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { useClientSettings } from "../hooks/useSettings";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import { formatShortTimestamp } from "../timestampFormat";
import { pickedAnswer, sendAnswers, setPick, useAnswers } from "./answers";
import { useLeadQuestions } from "./leadQuestions";
import {
  dismissQuestion,
  threadKeyOf,
  useOpenQuestions,
  useThreadQuestions,
} from "./openQuestions";
import { setPanelFolded, usePanelFolds } from "./panelFolds";

/** Dismissing waits this long, so that Undo can still take it back. */
const DISMISS_DELAY_MS = 8_000;

export function NeedsYouPanel(props: {
  readonly threadRef: ScopedThreadRef | null;
  /** Null where the user can't write to this thread. */
  readonly reply: NeedsReply | null;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
}) {
  const threadKey = props.threadRef && threadKeyOf(props.threadRef);
  const own = useThreadQuestions(threadKey);
  const under = useLeadQuestions(threadKey);
  if (threadKey === null || props.reply === null) return null;
  if (own.length === 0 && under.length === 0) return null;
  return (
    <Panel
      // Another thread's picks and folds are its own.
      key={threadKey}
      threadRef={props.threadRef!}
      threadKey={threadKey}
      reply={props.reply}
      own={own}
      under={under}
      onOpenThread={props.onOpenThread}
    />
  );
}

function Panel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
  readonly reply: NeedsReply;
  readonly own: readonly OpenQuestion[];
  readonly under: ReturnType<typeof useLeadQuestions>;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
}) {
  const { threadRef, threadKey, own, under } = props;
  const isNarrow = useMediaQuery("max-sm");
  const folds = usePanelFolds((state) => state.folds);
  const staleSince = useOpenQuestions((state) => state.staleSince);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { picks, sending, problems } = useAnswers();
  const underKey = `${threadKey}|under`;
  const isUnderFolded = folds[underKey] ?? true;
  // With nothing of its own, all of it is the one line for the threads under it.
  const isFolded =
    own.length > 0 ? (folds[threadKey] ?? isNarrow) : folds[threadKey] === true || isUnderFolded;
  const toggle = () => {
    setPanelFolded(threadKey, !isFolded);
    // Both, so that a first question of its own finds the panel as the user left it.
    if (own.length === 0) setPanelFolded(underKey, !isFolded);
  };
  const underCount = under.reduce((sum, { questions }) => sum + questions.length, 0);
  const inItsThreads = `${underCount} ${own.length > 0 ? "more " : ""}in its threads`;
  const threads = [
    { ref: threadRef, key: threadKey, questions: own, send: props.reply.send },
    ...under.flatMap(({ key, questions }) => {
      const ref = parseScopedThreadKey(key);
      return ref === null
        ? []
        : [
            {
              ref,
              key,
              questions,
              send: (text: string, id: string) => sendToThread(ref, text, id),
            },
          ];
    }),
  ];
  const answered = threads.map(({ questions }) =>
    questions.flatMap((question) => pickedAnswer(question, picks) ?? []),
  );
  const count = answered.flat().length;
  const shownProblems = [...new Set(threads.flatMap(({ key }) => problems[key] ?? []))];
  const sendRef = useRef<HTMLButtonElement>(null);
  const rows = (questions: readonly OpenQuestion[]) =>
    questions.map((question) => (
      <QuestionRow
        key={question.id}
        question={question}
        disabled={sending}
        onDone={() => sendRef.current?.focus()}
      />
    ));
  return (
    <section
      aria-label="Needs you"
      data-needs-you-panel=""
      className={cn(
        "@container mb-2 flex max-h-[45vh] flex-col overflow-hidden rounded-lg border border-border bg-popover text-sm text-popover-foreground shadow-sm",
      )}
    >
      <button
        type="button"
        aria-expanded={!isFolded}
        onClick={toggle}
        className="flex shrink-0 cursor-pointer items-center gap-2 px-3 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className={cn("shrink-0 font-semibold", NEEDS_INPUT_INDIGO.text)}>
          {own.length > 0 ? `Needs you · ${own.length}` : "Needs you"}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {own.length === 0
            ? inItsThreads
            : isFolded
              ? [own[0]!.question, ...(underCount > 0 ? [inItsThreads] : [])].join(" · ")
              : null}
        </span>
        {staleSince === null ? null : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {`From ${formatShortTimestamp(new Date(staleSince).toISOString(), timestampFormat)}`}
          </span>
        )}
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 text-icon-muted", isFolded && "-rotate-90")}
        />
      </button>
      {isFolded ? null : (
        <>
          <div
            className={cn(
              "min-h-0 overflow-y-auto border-t border-border py-1",
              // Switchboard isn't answering, so this can be out of date. It can still be answered.
              staleSince !== null && "opacity-60",
            )}
          >
            {own.length === 0 ? null : <div role="list">{rows(own)}</div>}
            {own.length === 0 || underCount === 0 ? null : (
              <button
                type="button"
                aria-expanded={!isUnderFolded}
                onClick={() => setPanelFolded(underKey, !isUnderFolded)}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <ChevronDownIcon
                  aria-hidden
                  className={cn("size-3 shrink-0", isUnderFolded && "-rotate-90")}
                />
                {inItsThreads}
              </button>
            )}
            {isUnderFolded
              ? null
              : under.map(({ key, shell, questions }) => (
                  <div key={key} className="pt-1">
                    <div className="px-3 text-xs">
                      <InlineButton
                        onClick={() => {
                          const ref = parseScopedThreadKey(key);
                          if (ref) props.onOpenThread(ref.threadId, ref.environmentId);
                        }}
                      >
                        {shell?.title.trim() || "A thread that isn’t loaded"}
                      </InlineButton>
                    </div>
                    <div role="list">{rows(questions)}</div>
                  </div>
                ))}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-3 py-1.5">
            <div role="status" className="min-w-0 flex-1 text-xs text-muted-foreground">
              {shownProblems.length > 0 ? (
                <span className="text-destructive">{shownProblems.join(" ")}</span>
              ) : count === 0 ? (
                "Nothing picked yet"
              ) : (
                `${count} ${count === 1 ? "answer" : "answers"}, as your own message`
              )}
            </div>
            <Button
              ref={sendRef}
              size="xs"
              disabled={count === 0 || sending}
              onClick={() => void sendAnswers(threads)}
            >
              {sending ? "Sending…" : "Send"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function QuestionRow(props: {
  readonly question: OpenQuestion;
  readonly disabled: boolean;
  /** Enter in the field. */
  readonly onDone: () => void;
}) {
  const { question } = props;
  const picked = useAnswers((state) => state.picks[question.id]);
  // Made for what the question was before it changed.
  const isStale = picked !== undefined && picked.revision !== question.revision;
  const pick = isStale ? undefined : picked?.pick;
  const isDropped = isStale && !("words" in picked.pick && picked.pick.words.trim() === "");
  const recommended = recommendedOption(question);
  const notes: ReactNode[] = [];
  if (isDropped || question.changedAt !== null)
    notes.push(
      <div key="changed" className="text-warning">
        {isDropped
          ? "This question changed, so your answer is gone."
          : "This question has changed."}
      </div>,
    );
  if (question.background !== null)
    notes.push(
      <ChatMarkdown
        key="background"
        text={question.background}
        cwd={undefined}
        className="text-xs"
      />,
    );
  if (question.recommendation !== null)
    notes.push(
      <div key="recommendation" className="text-xs wrap-anywhere">
        <span className="font-medium">Recommended: </span>
        {question.recommendation}
      </div>,
    );
  const dismiss = () => {
    const undo = dismissQuestion(question, DISMISS_DELAY_MS);
    const toast = toastManager.add({
      type: "info",
      title: `Dismissed ${question.label ?? "the question"}`,
      description: "Its thread isn’t told.",
      timeout: DISMISS_DELAY_MS - 1_000,
      actionProps: {
        children: "Undo",
        onClick: () => {
          undo();
          toastManager.close(toast);
        },
      },
    });
  };
  return (
    <NeedRow
      need={{ kinds: [question.kind], time: question.time, noRush: question.noRush }}
      label={question.label}
      words={question.question}
      wordsHoldLinks={false}
      onExplain={null}
      note={question.noRush ? "no rush" : null}
      {...(notes.length === 0
        ? {}
        : { details: <div className="flex flex-col gap-1 text-xs">{notes}</div> })}
      aside={
        <SharedTooltipTrigger
          label="Dismiss without an answer"
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={`Dismiss ${question.label ?? "this question"}`}
              disabled={props.disabled}
              onClick={dismiss}
            />
          }
        >
          <XIcon />
        </SharedTooltipTrigger>
      }
      choices={questionChoices(question).map(({ name, detail }) => ({
        id: name,
        label: name === recommended ? `${name} (recommended)` : name,
        detail,
      }))}
      picked={pick && "option" in pick ? pick.option : null}
      onPick={(option) =>
        setPick(question, pick && "option" in pick && pick.option === option ? null : { option })
      }
      typing={{
        value: pick && "words" in pick ? pick.words : null,
        onChange: (words) => setPick(question, words === null ? null : { words }),
        onDone: props.onDone,
      }}
      quiet={false}
      disabled={props.disabled}
    />
  );
}
