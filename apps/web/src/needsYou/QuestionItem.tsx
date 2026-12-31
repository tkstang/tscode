/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-you-panel): one question's parts. The panel puts them together, as a list or
// one at a time.
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import {
  type OpenQuestion,
  questionChoices,
  recommendationReason,
  recommendedOption,
} from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { ArrowLeftIcon, FileTextIcon, CircleHelpIcon, PencilIcon, XIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import ChatMarkdown from "../components/ChatMarkdown";
import { OptionRadio } from "../components/chat/ComposerPendingUserInputPanel";
import { WriteInField } from "../components/chat/needsCard/WriteInField";
import { NEEDS_INPUT_INDIGO } from "../components/Sidebar.logic";
import { useClientSettings } from "../hooks/useSettings";
import { SnoozeMenuButton, TopStatusIcon } from "../components/sidebar/SidebarThreadRow";
import { Button, InlineButton } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { cn } from "../lib/utils";
import { isExplained, setPick, useAnswers, whileSnoozing } from "./answers";
import { dismissQuestion, setQuestionSnooze, useOpenQuestions } from "./openQuestions";

/** Dismissing waits this long, so that Undo can still take it back. */
const DISMISS_DELAY_MS = 8_000;

/** Such as "Decide · under a minute · no rush". */
const wantOf = ({ kind, time, noRush }: OpenQuestion) =>
  [needName({ kinds: [kind] }), time, ...(noRush ? ["no rush"] : [])].join(" · ");

function usePick(question: OpenQuestion) {
  const picked = useAnswers((state) => state.picks[question.id]);
  // Made for what the question was before it changed.
  const isStale = picked !== undefined && picked.revision !== question.revision;
  return {
    pick: isStale ? undefined : picked?.pick,
    isDropped: isStale && !("words" in picked.pick && picked.pick.words.trim() === ""),
  };
}

/** Snoozes, or wakes with null. Says so when that failed. */
export function useChangeSnooze() {
  const reader = useOpenQuestions((state) => state.reader);
  return async (question: OpenQuestion, until: string | null) => {
    const result = await whileSnoozing(question.id, () =>
      setQuestionSnooze(question, until, reader),
    );
    if (result === "failed" || result === "outdated")
      toastManager.add({
        type: "error",
        title:
          result === "outdated"
            ? "Update Switchboard to snooze questions."
            : `Couldn’t ${until === null ? "wake" : "snooze"} the question. Try again.`,
      });
    return result;
  };
}

function SnoozeQuestion({ question, disabled }: { question: OpenQuestion; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const isSaving = useAnswers(({ snoozing }) => snoozing.includes(question.id));
  const changeSnooze = useChangeSnooze();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const label = `Snooze ${question.label ?? "this question"}`;
  return (
    <SnoozeMenuButton
      label={label}
      trigger={{
        render: <Button size="icon-xs" variant="ghost-muted" aria-label={label} />,
        disabled: disabled || isSaving,
      }}
      open={open}
      onOpenChange={setOpen}
      onDismissWoke={null}
      timestampFormat={timestampFormat}
      environmentId={EnvironmentId.make(question.environmentId)}
      onSnooze={async ({ snoozedUntil }) => {
        const result = await changeSnooze(question, snoozedUntil);
        if (result !== "snoozed") return;
        const toast = toastManager.add({
          type: "info",
          title: `Snoozed ${question.label ?? "the question"}`,
          timeout: DISMISS_DELAY_MS - 1_000,
          actionProps: {
            children: "Undo",
            onClick: async () => {
              if ((await changeSnooze({ ...question, snoozedUntil }, null)) !== "failed")
                toastManager.close(toast);
            },
          },
        });
      }}
    />
  );
}

/** The line above a question: what kind it is and what it takes, then what acts on it. */
export function QuestionMeta(props: {
  readonly question: OpenQuestion;
  /** Such as "Needs you · 8", on the panel's first line. */
  readonly heading?: string | undefined;
  /** The body says it, where this line has no room. */
  readonly leavesOutWant?: boolean;
  readonly disabled: boolean;
  /** Custom (tkstang/explain-question): asks its thread for more depth. */
  readonly onExplain: () => void;
  readonly readingBrief: boolean;
  readonly onToggleBrief: (trigger: HTMLButtonElement) => void;
  /** Before the button that dismisses it. */
  readonly children?: ReactNode;
}) {
  const { question, heading } = props;
  const explained = useAnswers(({ explains }) => isExplained(question, explains));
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
    <div className="flex min-h-6 items-center gap-2.5 text-xs text-muted-foreground max-sm:gap-1.5">
      <span aria-hidden className={cn("flex w-4 shrink-0 justify-center", NEEDS_INPUT_INDIGO.text)}>
        <TopStatusIcon icon={question.kind} className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">
        {heading === undefined ? null : (
          <span className={cn("font-semibold", NEEDS_INPUT_INDIGO.text)}>{heading}</span>
        )}
        {heading === undefined || props.leavesOutWant ? null : " · "}
        {props.leavesOutWant ? null : wantOf(question)}
      </span>
      <span className="flex shrink-0 items-center">
        {props.readingBrief ? null : props.children}
        {question.brief ? (
          <Button
            size="xs"
            variant="ghost"
            aria-expanded={props.readingBrief}
            data-brief-toggle=""
            disabled={props.disabled && !props.readingBrief}
            onKeyDown={(event) => {
              if (event.repeat && event.key === "Enter") event.preventDefault();
            }}
            onClick={(event) => {
              if (event.detail <= 1) props.onToggleBrief(event.currentTarget);
            }}
          >
            {props.readingBrief ? <ArrowLeftIcon /> : <FileTextIcon />}
            {props.readingBrief ? "Back" : "Show brief"}
          </Button>
        ) : (
          <SharedTooltipTrigger
            label={explained ? "Explanation requested" : "Ask for more detail"}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={`Explain ${question.label ?? "this question"}`}
                aria-pressed={explained}
                disabled={props.disabled}
                onKeyDown={(event) => {
                  if (event.repeat && event.key === "Enter") event.preventDefault();
                }}
                // One at a time, a second click would land on the next question.
                onClick={(event) => {
                  if (event.detail <= 1) props.onExplain();
                }}
              />
            }
          >
            <CircleHelpIcon />
          </SharedTooltipTrigger>
        )}
        {!props.readingBrief && (
          <>
            <SnoozeQuestion key={question.id} question={question} disabled={props.disabled} />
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
          </>
        )}
      </span>
    </div>
  );
}

export function QuestionBrief(props: {
  readonly question: OpenQuestion;
  readonly onExplain: () => void;
  readonly onOpenThread: (() => void) | undefined;
  readonly onShowReply: (() => void) | undefined;
}) {
  const { question } = props;
  const asked = useAnswers(({ explains }) => explains[question.id]);
  const explaining = asked?.revision === question.revision;
  return (
    <section
      data-decision-brief=""
      aria-label="Decision brief"
      className="flex flex-col gap-2 ps-6.5 text-sm"
    >
      <h3 className="font-semibold wrap-anywhere">
        <span className={cn("me-2 text-xs", NEEDS_INPUT_INDIGO.text)}>Decision brief</span>
        {question.label && <span className="me-2">{question.label}</span>}
        {question.question}
      </h3>
      <div dir="auto" className="whitespace-pre-wrap wrap-anywhere select-text">
        {question.brief}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" variant="outline" disabled={explaining} onClick={props.onExplain}>
          <CircleHelpIcon />
          {explaining ? "Explanation requested" : "Ask agent to explain"}
        </Button>
        {props.onShowReply ? (
          <InlineButton onClick={props.onShowReply}>Show asking reply</InlineButton>
        ) : props.onOpenThread ? (
          <InlineButton onClick={props.onOpenThread}>Open thread</InlineButton>
        ) : null}
      </div>
    </section>
  );
}

/** The question, what is behind it, and its options. */
export function QuestionBody(props: {
  readonly question: OpenQuestion;
  readonly saysWant?: boolean;
  readonly disabled: boolean;
  /** After a click on an option: false when that took it back. */
  readonly onPick: (isPicked: boolean) => void;
}) {
  const { question } = props;
  const { pick, isDropped } = usePick(question);
  const explained = useAnswers(({ explains }) => isExplained(question, explains));
  const recommended = recommendedOption(question);
  const reason = recommendationReason(question);
  const choices = questionChoices(question);
  return (
    <div className="flex flex-col gap-1.5 ps-6.5 text-sm">
      {props.saysWant ? (
        <div className="text-xs text-muted-foreground">{wantOf(question)}</div>
      ) : null}
      <div className="font-semibold wrap-anywhere">
        {question.label === null ? null : (
          <span className="me-2 tabular-nums">{question.label}</span>
        )}
        {question.question}
      </div>
      {isDropped || question.changedAt !== null ? (
        <div className="text-xs text-warning">
          {isDropped
            ? "This question changed, so your answer is gone."
            : "This question has changed."}
        </div>
      ) : null}
      {explained ? (
        <div role="status" className="text-xs text-muted-foreground">
          Explanation requested. It comes as a reply in the thread that asked.
        </div>
      ) : null}
      {question.background === null ? null : (
        <ChatMarkdown
          text={question.background}
          cwd={undefined}
          className="text-sm text-muted-foreground"
        />
      )}
      {question.recommendation === null || recommended !== null ? null : (
        <div className="wrap-anywhere text-muted-foreground">
          <span className={cn("font-medium", NEEDS_INPUT_INDIGO.text)}>Recommended: </span>
          {question.recommendation}
        </div>
      )}
      {choices.length === 0 ? null : (
        <div
          role="group"
          aria-label={`Answers${question.label === null ? "" : ` for ${question.label}`}`}
          className="-ms-1.5"
        >
          {choices.map(({ name, detail }) => {
            const isPicked = pick !== undefined && "option" in pick && pick.option === name;
            const details = [name === recommended ? reason : null, detail].filter(
              (line) => line !== null,
            );
            return (
              <button
                key={name}
                type="button"
                aria-pressed={isPicked}
                disabled={props.disabled}
                onKeyDown={(event) => {
                  if (event.repeat && event.key === "Enter") event.preventDefault();
                }}
                onClick={(event) => {
                  if (event.detail > 1) return;
                  setPick(question, isPicked ? null : { option: name });
                  props.onPick(!isPicked);
                }}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-md px-1.5 py-1 text-start outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
              >
                <span className="flex h-5 shrink-0 items-center">
                  <OptionRadio checked={isPicked} />
                </span>
                <span className="min-w-0 wrap-anywhere">
                  <span className="font-medium">{name}</span>{" "}
                  {name === recommended ? (
                    <span className={cn("ms-1 text-xs font-medium", NEEDS_INPUT_INDIGO.text)}>
                      Recommended
                    </span>
                  ) : null}{" "}
                  {details.map((line) => (
                    <span key={line} className="block text-xs text-muted-foreground">
                      {`${line} `}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Own words, behind a pencil until the user wants them. */
export function QuestionWords(props: {
  readonly question: OpenQuestion;
  readonly disabled: boolean;
  /** The pencil opened or closed the field. */
  readonly onToggle?: () => void;
  /** Enter in the field. */
  readonly onDone: () => void;
}) {
  const { question } = props;
  const { pick } = usePick(question);
  const words = pick && "words" in pick ? pick.words : null;
  const isClickedRef = useRef(false);
  const pencilRef = useRef<HTMLButtonElement>(null);
  const setWords = (value: string | null) =>
    setPick(question, value === null ? null : { words: value });
  const toggle = () => {
    props.onToggle?.();
    isClickedRef.current = words === null;
    setWords(words === null ? "" : null);
  };
  const isOpen = words !== null;
  return (
    <div data-question-words="" className="flex min-w-40 flex-1 items-center gap-1 ps-5">
      <Button
        ref={pencilRef}
        size={isOpen ? "icon-xs" : "xs"}
        variant="ghost-muted"
        aria-label={isOpen ? "Close your own words" : undefined}
        aria-expanded={isOpen}
        disabled={props.disabled}
        onKeyDown={(event) => {
          if (event.repeat && event.key === "Enter") event.preventDefault();
        }}
        onClick={toggle}
      >
        <PencilIcon />
        {isOpen ? null : "In your own words"}
      </Button>
      {words === null ? null : (
        <div className="min-w-0 flex-1">
          <WriteInField
            label={question.label}
            placeholder="In your own words"
            value={words}
            disabled={props.disabled}
            isClickedRef={isClickedRef}
            onChange={setWords}
            onDone={props.onDone}
            onClose={() => {
              pencilRef.current?.focus();
              setWords(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
