/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-you-panel): the questions agents left open, above the message box. They stay
// there until the user answers. See the maintainer page needs-you-panel.md.
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { allOptionsPicked } from "@tscode/shared/mobile-spaces/allOptionsPicked";
import {
  type OpenQuestion,
  type SnoozedQuestion,
  snoozedQuestions,
} from "@tscode/shared/mobile-spaces/openQuestions.logic";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  GalleryVerticalIcon,
  ListIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ComposerBanner } from "../components/chat/ComposerBanner";
import type { NeedsReply } from "../components/chat/needsCard/needsReply";
import { sendToThread } from "../components/home/overviewSend";
import { NEEDS_INPUT_INDIGO } from "../components/Sidebar.logic";
import { SnoozeWakeLabel } from "../components/sidebar/SidebarThreadRow";
import { Button, InlineButton } from "../components/ui/button";
import { toastManager } from "../components/ui/toast";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useStableCallback } from "../hooks/useStableCallback";
import { cn } from "../lib/utils";
import { formatShortTimestamp, formatUpcomingTimestamp } from "../timestampFormat";
import {
  canSendOnPick,
  currentPick,
  pickedAnswer,
  problemFor,
  sendAnswers,
  useAnswers,
} from "./answers";
import { useLeadQuestions } from "./leadQuestions";
import {
  threadKeyOf,
  useAllThreadQuestions,
  useOpenQuestions,
  useThreadQuestions,
} from "./openQuestions";
import { setPanelFolded, usePanelFolds } from "./panelFolds";
import { setOneAtATime, usePanelView } from "./panelView";
import { QuestionBody, QuestionMeta, QuestionWords, useChangeSnooze } from "./QuestionItem";

export function NeedsYouPanel(props: {
  readonly threadRef: ScopedThreadRef | null;
  /** Null where the user can't write to this thread. */
  readonly reply: NeedsReply | null;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
}) {
  const threadKey = props.threadRef && threadKeyOf(props.threadRef);
  const own = useThreadQuestions(threadKey);
  const all = useAllThreadQuestions(threadKey);
  const under = useLeadQuestions(threadKey);
  if (threadKey === null || props.reply === null) return null;
  if (all.length === 0 && under.length === 0) return null;
  const snoozed = snoozedQuestions(all);
  return (
    <Panel
      // Another thread's picks and folds are its own.
      key={threadKey}
      threadRef={props.threadRef!}
      threadKey={threadKey}
      reply={props.reply}
      own={own}
      snoozed={snoozed}
      under={under}
      onOpenThread={props.onOpenThread}
    />
  );
}

/** A pick shows for this long before the next question takes its place, as in T3's own panel. */
const ADVANCE_MS = 200;

function Panel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
  readonly reply: NeedsReply;
  readonly own: readonly OpenQuestion[];
  readonly snoozed: readonly SnoozedQuestion[];
  readonly under: ReturnType<typeof useLeadQuestions>;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
}) {
  const { threadRef, threadKey, own, under } = props;
  const isNarrow = useMediaQuery("max-sm");
  const folds = usePanelFolds((state) => state.folds);
  const prefersOne = usePanelView((state) => state.oneAtATime);
  const staleSince = useOpenQuestions((state) => state.staleSince);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { picks, sending, snoozing, problems } = useAnswers();
  const underKey = `${threadKey}|under`;
  const isUnderFolded = folds[underKey] ?? true;
  // With nothing of its own, all of it is the one line for the threads under it.
  const isFolded =
    own.length > 0 ? (folds[threadKey] ?? isNarrow) : folds[threadKey] === true || isUnderFolded;
  const advanceTimer = useRef<number | null>(null);
  const stopAdvance = () => {
    if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
  };
  /** Folding swaps the button that was used for another one, which then takes the focus. */
  const movesFocus = useRef(false);
  const focusMoved = (element: HTMLElement | null) => {
    if (element === null || !movesFocus.current) return;
    movesFocus.current = false;
    element.focus();
  };
  const toggle = () => {
    stopAdvance();
    movesFocus.current = true;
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
  const isAnswered = (question: OpenQuestion) => pickedAnswer(question, picks) !== null;
  const answered = threads.flatMap(({ questions }) => questions.filter(isAnswered));
  const count = answered.length;
  // Send takes them along, so the user has to see that they are there.
  const folded = isUnderFolded ? under.flatMap(({ questions }) => questions) : [];
  const foldedCount = folded.filter(isAnswered).length;
  const sendRef = useRef<HTMLButtonElement>(null);

  // Those open now, each with the thread that asked when that is another one.
  const items = [
    ...own.map((question) => ({ question, from: null })),
    ...(isUnderFolded
      ? []
      : under.flatMap((from) => from.questions.map((question) => ({ question, from })))),
  ];
  const shownProblems = [
    ...new Set(
      items.flatMap(
        ({ question, from }) => problemFor(question, problems[from?.key ?? threadKey]) ?? [],
      ),
    ),
  ];
  const isSeveral = items.length > 1;
  const isOneAtATime = isSeveral && (isNarrow || prefersOne);
  // By its ID, since others come and go. Its place finds the one to show once it is gone itself.
  const [current, setCurrent] = useState<{ readonly id: string | null; readonly at: number }>({
    id: null,
    at: 0,
  });
  const known = items.findIndex(({ question }) => question.id === current.id);
  const firstOpen = Math.max(
    items.findIndex(({ question }) => !isAnswered(question)),
    0,
  );
  const at =
    known >= 0 ? known : current.id === null ? firstOpen : Math.min(current.at, items.length - 1);
  // Held from the start: else the first letter of an answer would make another one the first open.
  const heldId = items[at]?.question.id;
  if (heldId !== undefined && (current.id !== heldId || current.at !== at))
    setCurrent({ id: heldId, at });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a pick's timer must not fire once the panel is gone
  useEffect(
    () => () => {
      if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
    },
    [],
  );
  const goTo = (index: number) => {
    stopAdvance();
    const next = items[index];
    if (next) setCurrent({ id: next.question.id, at: index });
  };
  const panelRef = useRef<HTMLDivElement>(null);
  /** On to the next one without an answer, or to Send when that was the last. */
  const advance = useStableCallback(() => {
    const { picks: now } = useAnswers.getState();
    const next = items
      .map((_, step) => (at + 1 + step) % items.length)
      .find((index) => index !== at && pickedAnswer(items[index]!.question, now) === null);
    const panel = panelRef.current;
    // Not from the message box, where the user can be by now.
    const hadFocus = panel?.contains(panel.ownerDocument.activeElement) ?? false;
    if (next === undefined) {
      if (hadFocus) sendRef.current?.focus();
      return;
    }
    flushSync(() => goTo(next));
    if (!hadFocus) return;
    // What had the focus went out of sight with its question.
    const words = panel?.querySelector<HTMLElement>("[data-question-words] button");
    (
      panel?.querySelector<HTMLElement>('[role="listitem"]:not([inert]) button[aria-pressed]') ??
      words
    )?.focus();
  });
  const step = (by: -1 | 1) => {
    flushSync(() => goTo(at + by));
    if (items[at + 2 * by] !== undefined) return;
    // The arrow that was used is off at the end, and would lose the focus.
    panelRef.current
      ?.querySelector<HTMLElement>(`[aria-label="${by === 1 ? "Previous" : "Next"} question"]`)
      ?.focus();
  };
  /** Only while the question that was picked still shows, with that pick. */
  const advanceFrom = useStableCallback((id: string) => {
    const question = items[at]?.question;
    if (!isOneAtATime || question?.id !== id) return;
    if (pickedAnswer(question, useAnswers.getState().picks) !== null) advance();
  });
  const send = (mode: "manual" | "automatic") => {
    stopAdvance();
    void sendAnswers(threads, (title) => toastManager.add({ type: "warning", title }), mode);
  };
  const afterPick = (question: OpenQuestion, isPicked: boolean) => {
    stopAdvance();
    if (!isPicked) return;
    const { picks: now, sending: busy } = useAnswers.getState();
    // Send includes folded picks. Require an explicit Send before answering a hidden question.
    if (
      !busy &&
      canSendOnPick() &&
      !items.some(({ from }) => problems[from?.key ?? threadKey]) &&
      !folded.some((q) => currentPick(q, now)) &&
      allOptionsPicked(
        items.map((item) => item.question),
        (q) => currentPick(q, now),
      )
    ) {
      send("automatic");
      return;
    }
    if (isOneAtATime)
      advanceTimer.current = window.setTimeout(() => advanceFrom(question.id), ADVANCE_MS);
  };
  const toSend = () => sendRef.current?.focus();

  const stale =
    staleSince === null ? null : (
      <span className="me-1 shrink-0 text-xs text-muted-foreground">
        {`From ${formatShortTimestamp(new Date(staleSince).toISOString(), timestampFormat)}`}
      </span>
    );
  const onlySnoozed = own.length === 0 && underCount === 0;
  const quiet = props.snoozed.length ? (
    <SnoozedQuestions key="snoozed" questions={props.snoozed} stale={onlySnoozed ? stale : null} />
  ) : null;
  if (onlySnoozed) return <PanelFrame>{quiet}</PanelFrame>;
  if (isFolded)
    return (
      <PanelFrame>
        <button
          ref={focusMoved}
          type="button"
          aria-expanded={false}
          onClick={toggle}
          className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-1.5 text-start text-sm outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className={cn("shrink-0 font-semibold", NEEDS_INPUT_INDIGO.text)}>
            {own.length > 1 ? `Needs you · ${own.length}` : "Needs you"}
          </span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {own.length === 0
              ? inItsThreads
              : [own[0]!.question, ...(underCount > 0 ? [inItsThreads] : [])].join(" · ")}
          </span>
          {stale}
          <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 rotate-180 text-icon-muted" />
        </button>
        {quiet}
      </PanelFrame>
    );

  const controls = (
    <>
      {stale}
      {isSeveral && !isNarrow ? (
        <SharedTooltipTrigger
          label={isOneAtATime ? "Show the full list" : "Show one at a time"}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={isOneAtATime ? "Show the full list" : "Show one at a time"}
              onClick={() => {
                if (!isOneAtATime) goTo(firstOpen);
                stopAdvance();
                setOneAtATime(!prefersOne);
              }}
            />
          }
        >
          {isOneAtATime ? <ListIcon /> : <GalleryVerticalIcon />}
        </SharedTooltipTrigger>
      ) : null}
      {isOneAtATime ? (
        <>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label="Previous question"
            disabled={at === 0}
            onClick={() => step(-1)}
          >
            <ChevronLeftIcon />
          </Button>
          <span className="min-w-10 text-center text-xs whitespace-nowrap tabular-nums max-sm:min-w-8">
            {`${at + 1} of ${items.length}`}
          </span>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label="Next question"
            disabled={at === items.length - 1}
            onClick={() => step(1)}
          >
            <ChevronRightIcon />
          </Button>
        </>
      ) : null}
      <Button
        ref={focusMoved}
        size="icon-xs"
        variant="ghost-muted"
        aria-label="Fold the questions"
        aria-expanded
        onClick={toggle}
      >
        <ChevronDownIcon />
      </Button>
    </>
  );
  const openFrom = (from: (typeof under)[number]) => (
    <div className="ps-6.5 text-xs">
      <InlineButton
        onClick={() => {
          const ref = parseScopedThreadKey(from.key);
          if (ref) props.onOpenThread(ref.threadId, ref.environmentId);
        }}
      >
        {from.shell?.title.trim() || "A thread that isn’t loaded"}
      </InlineButton>
    </div>
  );
  const underToggle =
    own.length === 0 || underCount === 0 ? null : (
      <button
        type="button"
        aria-expanded={!isUnderFolded}
        onClick={() => {
          stopAdvance();
          setPanelFolded(underKey, !isUnderFolded);
        }}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-md py-1 text-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="flex w-4 shrink-0 justify-center">
          <ChevronDownIcon
            aria-hidden
            className={cn("size-3 shrink-0", isUnderFolded && "-rotate-90")}
          />
        </span>
        {inItsThreads}
      </button>
    );
  // Switchboard isn't answering, so this can be out of date. It can still be answered.
  const dimmed = staleSince !== null && "opacity-60";
  const shown = items[at];
  const single = shown !== undefined && (isOneAtATime || !isSeveral) ? shown : null;
  return (
    <PanelFrame>
      <div ref={panelRef} className="flex flex-col gap-1 px-3 pt-0.5 pb-1.5">
        {single === null ? null : (
          <>
            <QuestionMeta
              question={single.question}
              heading="Needs you"
              leavesOutWant={isNarrow}
              disabled={sending}
            >
              {controls}
            </QuestionMeta>
            {/* All of them take the room of the tallest, so the arrows stay under the pointer. */}
            <div role="list" className={cn("grid", dimmed)}>
              {(isOneAtATime ? items : [single]).map(({ question, from }) => (
                <div
                  key={question.id}
                  role="listitem"
                  inert={question.id !== single.question.id}
                  className={cn(
                    "col-start-1 row-start-1 min-w-0",
                    question.id !== single.question.id && "invisible",
                  )}
                >
                  <ComposerBanner.Scroll className="max-h-(--needs-you-one)">
                    {from === null ? null : openFrom(from)}
                    <QuestionBody
                      question={question}
                      saysWant={isNarrow}
                      disabled={sending}
                      onPick={(isPicked) => afterPick(question, isPicked)}
                    />
                  </ComposerBanner.Scroll>
                </div>
              ))}
            </div>
          </>
        )}
        {single === null ? (
          <ComposerBanner.Scroll className={cn("max-h-(--needs-you-list)", dimmed)}>
            <div role="list" className="flex flex-col divide-y divide-border">
              {items.map(({ question, from }, index) => (
                <div
                  key={question.id}
                  role="listitem"
                  className="flex flex-col gap-1 py-1.5 first:pt-0"
                >
                  <QuestionMeta
                    question={question}
                    heading={index === 0 ? `Needs you · ${items.length}` : undefined}
                    disabled={sending}
                  >
                    {index === 0 ? controls : null}
                  </QuestionMeta>
                  {from !== null && from !== items[index - 1]?.from ? openFrom(from) : null}
                  <QuestionBody
                    question={question}
                    disabled={sending}
                    onPick={(isPicked) => afterPick(question, isPicked)}
                  />
                  <QuestionWords question={question} disabled={sending} onDone={toSend} />
                </div>
              ))}
            </div>
          </ComposerBanner.Scroll>
        ) : null}
        {underToggle}
        {/* The reason nothing went out, where a screen reader hears it. */}
        <div role="status" className="ps-6.5 text-xs text-destructive empty:hidden">
          {shownProblems.join(" ")}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
          {single === null ? null : (
            <QuestionWords
              key={single.question.id}
              question={single.question}
              disabled={sending}
              onToggle={stopAdvance}
              onDone={isOneAtATime ? advance : toSend}
            />
          )}
          {isSeveral || foldedCount > 0 ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {[
                ...(isSeveral
                  ? [`${count - foldedCount} of ${items.length}${isNarrow ? "" : " answered"}`]
                  : []),
                ...(foldedCount > 0
                  ? [`${foldedCount}${isNarrow ? "" : " answered"} in its threads`]
                  : []),
              ].join(" · ")}
            </span>
          ) : null}
          <Button
            ref={sendRef}
            onKeyDown={(event) => {
              if (event.repeat && event.key === "Enter") event.preventDefault();
            }}
            size="xs"
            disabled={count === 0 || sending || answered.some(({ id }) => snoozing.includes(id))}
            onClick={() => send("manual")}
          >
            {sending ? "Sending…" : "Send"}
          </Button>
        </div>
      </div>
      {quiet}
    </PanelFrame>
  );
}

function SnoozedQuestions(props: {
  readonly questions: readonly SnoozedQuestion[];
  readonly stale: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const { questions } = props;
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const now = Date.parse(`${useNowMinute()}Z`);
  const until = questions.length === 1 ? questions[0]!.snoozedUntil : null;
  return (
    <div
      data-snoozed-questions=""
      className={cn("px-3 text-xs text-muted-foreground", props.stale && "opacity-60")}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-md py-1.5 text-start outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ClockIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {`${questions.length} snoozed`}
          {until === null
            ? null
            : isIndefiniteSnooze(until)
              ? " indefinitely"
              : ` until ${formatUpcomingTimestamp(until, timestampFormat, now)}`}
        </span>
        {props.stale}
        <ChevronDownIcon aria-hidden className={cn("size-3 shrink-0", !expanded && "-rotate-90")} />
      </button>
      {expanded ? (
        <ComposerBanner.Scroll className="max-h-[15dvh]">
          {questions.map((question) => (
            <SnoozedRow key={question.id} question={question} isOnly={questions.length === 1} />
          ))}
        </ComposerBanner.Scroll>
      ) : null}
    </div>
  );
}

function SnoozedRow({ question, isOnly }: { question: SnoozedQuestion; isOnly: boolean }) {
  const isSaving = useAnswers(({ snoozing }) => snoozing.includes(question.id));
  const changeSnooze = useChangeSnooze();
  const name = [question.label, question.question].filter(Boolean).join(" ");
  return (
    <div className="flex items-center gap-2 py-1 ps-6">
      <span className="min-w-0 flex-1 wrap-anywhere text-foreground">{name}</span>
      {isOnly ? null : <SnoozeWakeLabel snoozedUntil={question.snoozedUntil} />}
      <Button
        size="xs"
        variant="ghost-muted"
        disabled={isSaving}
        aria-label={isOnly ? undefined : `Wake ${name}`}
        onClick={() => void changeSnooze(question, null)}
      >
        Wake
      </Button>
    </div>
  );
}

/** Joined to the top of the message box, as T3's own question is. */
function PanelFrame(props: { readonly children: ReactNode }) {
  return (
    <ComposerBanner.Attachment
      className={cn(
        "[--needs-you-list:min(40rem,50dvh)] [--needs-you-one:min(24rem,40dvh)]",
        // T3's own question is open below, and both have to fit with their buttons.
        "[&:has(+[data-slot=composer-banner-attachment])]:[--needs-you-list:20dvh] [&:has(+[data-slot=composer-banner-attachment])]:[--needs-you-one:20dvh]",
      )}
    >
      <ComposerBanner.Root role="region" aria-label="Needs you" data-needs-you-panel="">
        {props.children}
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}
