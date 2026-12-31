/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-you-panel): the questions agents left open, above the message box. They stay
// there until the user answers. See the maintainer page needs-you-panel.md.
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { mainQuestions } from "@tscode/shared/mobile-spaces/listedNeeds";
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
  EyeIcon,
  EyeOffIcon,
  GalleryVerticalIcon,
  ListIcon,
} from "lucide-react";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
import { readThreadShell } from "../state/entities";
import { cn } from "../lib/utils";
import { formatShortTimestamp, formatUpcomingTimestamp } from "../timestampFormat";
import {
  canSendOnPick,
  currentPick,
  explainQuestion,
  isExplained,
  pickedAnswer,
  problemFor,
  sendAnswers,
  useAnswers,
} from "./answers";
import { useLeadQuestions } from "./leadQuestions";
import {
  questionThreadKey,
  readThreadQuestions,
  threadKeyOf,
  useAllThreadQuestions,
  useOpenQuestions,
  useThreadQuestions,
} from "./openQuestions";
import { setPanelFolded, usePanelFolds } from "./panelFolds";
import { setOneAtATime, usePanelView } from "./panelView";
import {
  QuestionBody,
  QuestionBrief,
  QuestionMeta,
  QuestionWords,
  useChangeSnooze,
} from "./QuestionItem";

interface PanelProps {
  // custom: only Home hides held questions, including a captain’s reports (tkstang/snooze-needs)
  readonly heldKeys?: ReadonlySet<string>;
  readonly threadRef: ScopedThreadRef | null;
  /** Null where the user can't write to this thread. */
  readonly reply: NeedsReply | null;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
  /** Custom (tkstang/home-needs-you): a card of its own, where no message box is right below it. */
  readonly detached?: boolean;
  /** Custom (tkstang/home-needs-you): answers went out, and none of the questions shown is left. */
  readonly onAllAnswered?: () => void;
  /** Custom (tkstang/home-cards): the question to answer next, whenever it is another one. */
  readonly onShown?: (question: OpenQuestion | null) => void;
  /** Custom (tkstang/home-cards): for the card in front. Null once another one is. */
  readonly handleRef?: Ref<QuestionsHandle>;
  readonly sourceReply?: { readonly questionId: string; readonly show: () => void } | undefined;
}

/** Custom (tkstang/home-cards): what a card's keys do to its questions. */
export interface QuestionsHandle {
  /** Sends the options just picked here, as the card goes. */
  readonly leave: () => void;
  /**
   * To an option of the question to answer, by its number. Enter then picks it: a pick can send, and
   * one stray key never may (Thomas, S1). False without such a question.
   */
  readonly toOption: (number: number) => boolean;
  readonly toOwnWords: () => boolean;
  readonly isSending: () => boolean;
}

export function NeedsYouPanel(props: PanelProps) {
  const threadKey = props.threadRef && threadKeyOf(props.threadRef);
  const own = useThreadQuestions(threadKey);
  const all = useAllThreadQuestions(threadKey);
  const groups = useLeadQuestions(threadKey);
  const held = props.heldKeys;
  if (threadKey === null || props.reply === null || held?.has(threadKey)) return null;
  const listed = held?.size ? groups.listed.filter((from) => !held.has(from.key)) : groups.listed;
  const under = held?.size ? groups.under.filter((from) => !held.has(from.key)) : groups.under;
  if (all.length === 0 && listed.length === 0 && under.length === 0) return null;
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
      listed={listed}
      under={under}
      onOpenThread={props.onOpenThread}
      detached={props.detached ?? false}
      onAllAnswered={props.onAllAnswered}
      onShown={props.onShown}
      handleRef={props.handleRef}
      sourceReply={props.sourceReply}
    />
  );
}

/** A pick shows for this long before the next question takes its place, as in T3's own panel. */
const ADVANCE_MS = 200;

/** Custom (tkstang/home-needs-you): also from a folded panel, which opens. */
export function openFirstAnswer(panel: HTMLElement) {
  const folded = panel.querySelector<HTMLElement>("[data-questions-folded]");
  if (folded) flushSync(() => folded.click());
  focusFirstAnswer(panel);
}

function focusFirstAnswer(panel: HTMLElement) {
  const option = panel.querySelector<HTMLElement>(
    // Explain, a button of the shared kind, is pressed or not as well.
    '[role="listitem"]:not([inert]) button[aria-pressed]:not([data-slot])',
  );
  (option ?? panel.querySelector<HTMLElement>("[data-question-words] button"))?.focus();
}

function Panel(
  props: ReturnType<typeof useLeadQuestions> & {
    readonly threadRef: ScopedThreadRef;
    readonly threadKey: string;
    readonly reply: NeedsReply;
    readonly own: readonly OpenQuestion[];
    readonly snoozed: readonly SnoozedQuestion[];
    readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
    readonly detached: boolean;
    readonly onAllAnswered: (() => void) | undefined;
    readonly onShown: PanelProps["onShown"];
    readonly handleRef: PanelProps["handleRef"];
    readonly sourceReply: PanelProps["sourceReply"];
  },
) {
  const { threadRef, threadKey, own, listed, under, detached, onAllAnswered } = props;
  const isNarrow = useMediaQuery("max-sm");
  const folds = usePanelFolds((state) => state.folds);
  const prefersOne = usePanelView((state) => (detached ? state.inInbox : state.oneAtATime));
  const staleSince = useOpenQuestions((state) => state.staleSince);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { picks, sending: sendingThreads, snoozing, problems } = useAnswers();
  const underKey = `${threadKey}|under`;
  const isUnderFolded = folds[underKey] ?? true;
  const main = mainQuestions(own, listed);
  // A narrow panel opened by a report stays open as its listed questions leave.
  const [hadListed, setHadListed] = useState(listed.length > 0);
  if (listed.length > 0 && !hadListed) setHadListed(true);
  const isFolded =
    main.length > 0
      ? (folds[threadKey] ?? (isNarrow && !hadListed))
      : folds[threadKey] === true || isUnderFolded;
  /** The question a pick was just made on, until the next one takes its place. */
  const advancing = useRef<{ readonly timer: number; readonly from: string } | null>(null);
  const stopAdvance = () => {
    if (advancing.current !== null) window.clearTimeout(advancing.current.timer);
    advancing.current = null;
  };
  /** Folding swaps the button that was used for another one, which then takes the focus. */
  const movesFocus = useRef(false);
  const focusMoved = (element: HTMLElement | null) => {
    if (element === null || !movesFocus.current) return;
    movesFocus.current = false;
    element.focus();
  };
  /** The one the list went to when the user opened the other threads' questions, until the view changes. */
  const openedInList = useRef<string | null>(null);
  const toggle = () => {
    stopAdvance();
    movesFocus.current = true;
    openedInList.current = null;
    setPanelFolded(threadKey, !isFolded);
    // Both, so that a first question of its own finds the panel as the user left it.
    if (main.length === 0) setPanelFolded(underKey, !isFolded);
  };
  const underCount = under.reduce((sum, { questions }) => sum + questions.length, 0);
  const inItsThreads = `${underCount} ${main.length > 0 ? "more " : ""}in its threads`;
  const threads = [
    { ref: threadRef, key: threadKey, questions: own, send: props.reply.send },
    ...[...listed, ...under].map(({ ref, key, questions }) => ({
      ref,
      key,
      questions,
      send: (text: string, id: string) => sendToThread(ref, text, id),
    })),
  ];
  const isBusy = (question: OpenQuestion) => sendingThreads.includes(questionThreadKey(question));
  const sending = threads.some(({ key }) => sendingThreads.includes(key));
  const isAnswered = (question: OpenQuestion) => pickedAnswer(question, picks) !== null;
  const answered = threads.flatMap(({ questions }) => questions.filter(isAnswered));
  const count = answered.length;
  // Send takes them along, so the user has to see that they are there.
  const folded = isUnderFolded ? under.flatMap(({ questions }) => questions) : [];
  const foldedCount = folded.filter(isAnswered).length;
  const sendRef = useRef<HTMLButtonElement>(null);

  // Those open now, each with the thread that asked when that is another one.
  const items = [
    ...main,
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
  const [current, setCurrent] = useState<{
    readonly id: string | null;
    readonly at: number;
    readonly next?: string;
  }>({
    id: null,
    at: 0,
  });
  const known = items.findIndex(({ question }) => question.id === current.id);
  const firstOpen = Math.max(
    items.findIndex(({ question }) => !isAnswered(question)),
    0,
  );
  const nextOpen = current.next
    ? items.findIndex(({ question }) => question.id === current.next)
    : -1;
  const fallback = current.id === null ? firstOpen : Math.min(current.at, items.length - 1);
  const at = known >= 0 ? known : nextOpen >= 0 ? nextOpen : fallback;
  // Held from the start: else the first letter of an answer would make another one the first open.
  const heldId = items[at]?.question.id;
  if (heldId !== undefined && (current.id !== heldId || current.at !== at))
    setCurrent({ id: heldId, at });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a pick's timer must not fire once the panel is gone
  useEffect(
    () => () => {
      if (advancing.current !== null) window.clearTimeout(advancing.current.timer);
    },
    [],
  );
  const goTo = (index: number) => {
    stopAdvance();
    const next = items[index];
    if (next) setCurrent({ id: next.question.id, at: index });
  };
  const panelRef = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState<{ id: string; revision: number } | null>(null);
  const brief =
    reading && !isFolded && (!detached || props.handleRef)
      ? (items.find(
          ({ question }, index) =>
            question.id === reading.id &&
            question.revision === reading.revision &&
            question.brief &&
            (!isOneAtATime || at === index),
        )?.question ?? null)
      : null;
  if (reading && !brief) setReading(null);
  const briefScroll = useRef<{ viewport: Element; top: number } | null>(null);
  const briefTrigger = () =>
    panelRef.current?.querySelector<HTMLButtonElement>('[data-brief-toggle][aria-expanded="true"]');
  const closeBrief = () => {
    const trigger = briefTrigger();
    flushSync(() => setReading(null));
    const saved = briefScroll.current;
    if (saved) saved.viewport.scrollTop = saved.top;
    briefScroll.current = null;
    trigger?.focus({ preventScroll: true });
  };
  const toggleBrief = (question: OpenQuestion, trigger: HTMLButtonElement) => {
    if (brief) return closeBrief();
    stopAdvance();
    const viewport = trigger.closest('[data-slot="scroll-area-viewport"]');
    briefScroll.current =
      viewport && panelRef.current?.contains(viewport)
        ? { viewport, top: viewport.scrollTop }
        : null;
    flushSync(() => setReading({ id: question.id, revision: question.revision }));
    trigger.focus({ preventScroll: true });
    if (viewport && panelRef.current?.contains(viewport))
      viewport.scrollTop +=
        trigger.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  };
  const nextUnanswered = () => {
    const { picks: now, explains } = useAnswers.getState();
    const isOpen = (question: OpenQuestion) =>
      pickedAnswer(question, now) === null && !isExplained(question, explains);
    return items
      .map((_, step) => (at + 1 + step) % items.length)
      .find((index) => index !== at && isOpen(items[index]!.question));
  };
  const focusAfterSend = useRef<Element | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- disabled buttons lose focus until the send finishes and the next question is mounted
  useLayoutEffect(() => {
    if (sending) return;
    const from = focusAfterSend.current;
    focusAfterSend.current = null;
    const panel = panelRef.current;
    if (!from || from.isConnected || !panel) return;
    const doc = panel.ownerDocument;
    if (doc.activeElement === doc.body) focusFirstAnswer(panel);
  }, [sending, panelRef]);
  /** On to the next one without an answer, or to Send when that was the last. */
  const advance = useStableCallback(() => {
    const next = nextUnanswered();
    const panel = panelRef.current;
    // Not from the message box, where the user can be by now.
    const hadFocus = panel?.contains(panel.ownerDocument.activeElement) ?? false;
    if (next === undefined) {
      if (hadFocus) sendRef.current?.focus();
      return;
    }
    flushSync(() => goTo(next));
    if (hadFocus && panel) focusFirstAnswer(panel);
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
    advancing.current = null;
    const question = items[at]?.question;
    if (!isOneAtATime || question?.id !== id) return;
    if (pickedAnswer(question, useAnswers.getState().picks) !== null) advance();
  });
  /** With the threads shown by now: another one can have asked during the send. */
  const finish = useStableCallback((isSent: boolean) => {
    const shown = [
      threadKey,
      ...[...listed, ...(isUnderFolded ? [] : under)].map(({ key }) => key),
    ];
    // Read again, since the last one leaves before the panel does.
    if (isSent && shown.every((key) => readThreadQuestions(key).length === 0)) onAllAnswered?.();
  });
  const send = (only?: (typeof threads)[number]) => {
    stopAdvance();
    void sendAnswers(
      only ? [only] : threads,
      (title) => toastManager.add({ type: "warning", title }),
      only ? "automatic" : "manual",
    ).then(finish);
  };
  // custom: the card this panel is on (tkstang/home-cards). Only a pick made on it just now can go
  // out as it leaves: the very same one, still in sight, and never own words, which can be half written.
  const freshPicks = useRef(new Map<string, unknown>());
  const { handleRef } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a card that comes back to the front starts without fresh picks
  useEffect(() => {
    if (!handleRef) freshPicks.current.clear();
  }, [handleRef]);
  const leave = useStableCallback(() => {
    if (brief) return;
    const { picks: now, problems: known } = useAnswers.getState();
    const isReady = (question: OpenQuestion) => {
      const pick = currentPick(question, now);
      return (
        pick !== null &&
        "option" in pick &&
        freshPicks.current.get(question.id) === now[question.id] &&
        !isBusy(question) &&
        !known[questionThreadKey(question)]
      );
    };
    const ready = (isFolded ? [] : items).map(({ question }) => question).filter(isReady);
    if (ready.length === 0) return;
    stopAdvance();
    const keys = new Set(ready.map(questionThreadKey));
    void sendAnswers(
      threads.filter(({ key }) => keys.has(key)),
      undefined,
      "automatic",
      new Set(ready.map(({ id }) => id)),
    ).then((isSent) => {
      finish(isSent);
      const failed = useAnswers.getState().problems;
      if (isSent && ![...keys].some((key) => failed[key])) return;
      toastManager.add({
        type: "warning",
        title: `Not all answers to “${readThreadShell(threadRef)?.title ?? "the thread"}” went out`,
        description: "They are still picked there.",
      });
    });
  });
  /** The question the card's keys mean, once a pick's step to the next one is done. */
  const questionForKeys = () => {
    if (isFolded || brief) return undefined;
    if (!isOneAtATime) {
      const open = items.filter((item) => !isAnswered(item.question));
      const opened = open.find(({ question }) => question.id === openedInList.current);
      return (opened ?? open[0] ?? items[0])?.question;
    }
    const shown = items[at]?.question;
    const from = advancing.current?.from;
    const next = from !== undefined && from === shown?.id ? nextUnanswered() : undefined;
    if (next === undefined) return shown;
    flushSync(() => goTo(next));
    return items[next]?.question;
  };
  const elementOf = (question: OpenQuestion) =>
    panelRef.current?.querySelector(`[data-question="${CSS.escape(question.id)}"]`);
  const toOption = useStableCallback((number: number) => {
    const question = questionForKeys();
    if (question === undefined) return false;
    // Picking an option would replace what the user wrote.
    const pick = currentPick(question, useAnswers.getState().picks);
    if (pick !== null && "words" in pick && pick.words.trim() !== "") return false;
    const options = elementOf(question)?.querySelectorAll<HTMLElement>('[role="group"] button');
    const option = options?.[number - 1];
    option?.focus();
    return option !== undefined;
  });
  const toOwnWords = useStableCallback(() => {
    const question = questionForKeys();
    if (question === undefined) return false;
    const words =
      elementOf(question)?.querySelector("[data-question-words]") ??
      panelRef.current?.querySelector("[data-question-words]");
    const field = words?.querySelector<HTMLElement>("input, textarea");
    if (field) field.focus();
    else words?.querySelector<HTMLElement>("button")?.click();
    return words != null;
  });
  const isSendingNow = useStableCallback(() => sending);
  useImperativeHandle(handleRef, () => ({ leave, toOption, toOwnWords, isSending: isSendingNow }), [
    leave,
    toOption,
    toOwnWords,
    isSendingNow,
  ]);
  const nextToAnswer = brief ?? items[at]?.question ?? null;
  const reportShown = useStableCallback((question: OpenQuestion | null) =>
    props.onShown?.(question),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the conversation above scrolls to where the question comes from
  useEffect(() => reportShown(nextToAnswer), [nextToAnswer, reportShown]);
  const threadOf = (question: OpenQuestion) =>
    threads.find(({ key }) => key === questionThreadKey(question));
  /** Its thread, once every answer it waits for is picked. */
  const completedThread = (question: OpenQuestion) => {
    const { picks: now, sending: busy, explains } = useAnswers.getState();
    const thread = threadOf(question);
    // One that waits for its explanation doesn't hold up the others (tkstang/explain-question).
    const due = thread?.questions.filter((q) => currentPick(q, now) || !isExplained(q, explains));
    return thread &&
      !busy.includes(thread.key) &&
      canSendOnPick() &&
      !problems[thread.key] &&
      readThreadQuestions(thread.key) === thread.questions &&
      allOptionsPicked(due ?? [], (q) => currentPick(q, now))
      ? thread
      : undefined;
  };
  const afterPick = (question: OpenQuestion, isPicked: boolean) => {
    stopAdvance();
    // As for the send after a last pick: one made on an old list waits for Send.
    if (canSendOnPick() && !problems[questionThreadKey(question)])
      freshPicks.current.set(question.id, useAnswers.getState().picks[question.id]);
    if (!isPicked) return;
    const thread = completedThread(question);
    if (thread) {
      if (isOneAtATime) {
        // Wait for the sent questions to leave. A refusal keeps this one in view.
        focusAfterSend.current =
          panelRef.current?.querySelector('[role="listitem"]:not([inert]):focus-within') ?? null;
        const next = nextUnanswered();
        if (next !== undefined) setCurrent({ id: question.id, at, next: items[next]!.question.id });
      }
      send(thread);
      return;
    }
    if (isOneAtATime)
      advancing.current = {
        timer: window.setTimeout(() => advanceFrom(question.id), ADVANCE_MS),
        from: question.id,
      };
  };
  // custom: the question stays open and the others go on (tkstang/explain-question)
  const afterExplain = useStableCallback((question: OpenQuestion) => {
    // Folded, dismissed or changed by now, so the picks wait for Send.
    const isStillOpen = readThreadQuestions(questionThreadKey(question)).some(
      ({ id, revision }) => id === question.id && revision === question.revision,
    );
    if (panelRef.current === null || !isStillOpen || brief) return;
    const shows = isOneAtATime && items[at]?.question.id === question.id;
    const isOpen = pickedAnswer(question, useAnswers.getState().picks) === null;
    if (shows && isOpen && nextUnanswered() !== undefined) {
      stopAdvance();
      advance();
    }
    const thread = completedThread(question);
    if (thread) send(thread);
  });
  const explain = (question: OpenQuestion) => {
    const thread = threadOf(question);
    if (!thread) return;
    // Queued even where the user's messages join a running turn: the explanation is its own reply.
    void explainQuestion(question, (text, id) => sendToThread(thread.ref, text, id)).then(
      (isSent) => {
        if (isSent && !brief) afterExplain(question);
        else if (isSent === false)
          toastManager.add({
            type: "error",
            title: `Couldn’t ask about ${question.label ?? "the question"}. Try again.`,
          });
      },
    );
  };
  const toSend = () => sendRef.current?.focus();
  const decisionBrief = (question: OpenQuestion) => (
    <QuestionBrief
      question={question}
      onShowReply={
        props.sourceReply?.questionId === question.id ? props.sourceReply.show : undefined
      }
      onOpenThread={
        detached || questionThreadKey(question) !== threadKey
          ? () => {
              const ref = threadOf(question)?.ref;
              if (ref) props.onOpenThread(ref.threadId, ref.environmentId);
            }
          : undefined
      }
      onExplain={() => {
        briefTrigger()?.focus({ preventScroll: true });
        explain(question);
      }}
    />
  );

  const stale =
    staleSince === null ? null : (
      <span className="me-1 shrink-0 text-xs text-muted-foreground">
        {`From ${formatShortTimestamp(new Date(staleSince).toISOString(), timestampFormat)}`}
      </span>
    );
  const onlySnoozed = main.length === 0 && underCount === 0;
  const quiet = props.snoozed.length ? (
    <SnoozedQuestions key="snoozed" questions={props.snoozed} stale={onlySnoozed ? stale : null} />
  ) : null;
  if (onlySnoozed) return <PanelFrame detached={detached}>{quiet}</PanelFrame>;
  if (isFolded)
    return (
      <PanelFrame detached={detached}>
        <button
          ref={focusMoved}
          type="button"
          data-questions-folded=""
          aria-expanded={false}
          onClick={toggle}
          className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-1.5 text-start text-sm outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className={cn("shrink-0 font-semibold", NEEDS_INPUT_INDIGO.text)}>
            {main.length > 1 ? `Needs you · ${main.length}` : "Needs you"}
          </span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {main.length === 0
              ? inItsThreads
              : [main[0]!.question.question, ...(underCount > 0 ? [inItsThreads] : [])].join(" · ")}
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
                openedInList.current = null;
                setOneAtATime(!prefersOne, detached);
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
    <div className="ps-6.5 text-xs text-muted-foreground">
      {"Asked by "}
      <InlineButton onClick={() => props.onOpenThread(from.ref.threadId, from.ref.environmentId)}>
        {from.title || "A thread that isn’t loaded"}
      </InlineButton>
    </div>
  );
  /** Goes to the first of them: at the end of the list, or behind the arrows, they would go unseen. */
  const toggleUnder = () => {
    stopAdvance();
    const first = under[0]!.questions[0]!;
    const shownFrom = items[at]?.from ?? null;
    openedInList.current = isUnderFolded && !isNarrow && !prefersOne ? first.id : null;
    flushSync(() => {
      setPanelFolded(underKey, !isUnderFolded);
      if (isUnderFolded) setCurrent({ id: first.id, at: main.length });
      else if (under.some((from) => from === shownFrom)) setCurrent({ id: null, at: 0 });
    });
    // Only the list itself: scrollIntoView would also shift a deck of cards that is still turning.
    const row = isUnderFolded ? elementOf(first) : null;
    const list = row?.closest('[data-slot="scroll-area-viewport"]');
    if (row && list && panelRef.current?.contains(list))
      list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  };
  // Not a chevron: nothing opens below the line, the questions join the others (Thomas, 2026-12-30).
  const UnderIcon = isUnderFolded ? EyeIcon : EyeOffIcon;
  const underToggle =
    main.length === 0 || underCount === 0 ? null : (
      <button
        type="button"
        onClick={toggleUnder}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-md py-1 text-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="flex w-4 shrink-0 justify-center">
          <UnderIcon aria-hidden className="size-3 shrink-0" />
        </span>
        {`${isUnderFolded ? "Show" : "Hide"} ${underCount} in its threads`}
      </button>
    );
  // Switchboard isn't answering, so this can be out of date. It can still be answered.
  const dimmed = staleSince !== null && "opacity-60";
  const shown = items[at];
  const single = shown !== undefined && (isOneAtATime || !isSeveral) ? shown : null;
  return (
    <PanelFrame detached={detached}>
      <div
        ref={panelRef}
        className="flex flex-col gap-1 px-3 pt-0.5 pb-1.5"
        onKeyDown={(event) => {
          if (brief && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeBrief();
          }
        }}
      >
        {single === null ? null : (
          <>
            <QuestionMeta
              question={single.question}
              heading="Needs you"
              leavesOutWant={isNarrow}
              disabled={isBusy(single.question)}
              readingBrief={brief !== null}
              onToggleBrief={(trigger) => toggleBrief(single.question, trigger)}
              onExplain={() => explain(single.question)}
            >
              {controls}
            </QuestionMeta>
            {/* All of them take the room of the tallest, so the arrows stay under the pointer. */}
            <div role="list" className={cn("grid", dimmed)}>
              {(isOneAtATime ? items : [single]).map(({ question, from }) => (
                <div
                  key={question.id}
                  data-question={question.id}
                  role="listitem"
                  inert={question.id !== single.question.id}
                  className={cn(
                    "col-start-1 row-start-1 min-w-0",
                    question.id !== single.question.id && "invisible",
                  )}
                >
                  {brief === question ? (
                    <ComposerBanner.Scroll className="max-h-(--needs-you-one)">
                      {decisionBrief(question)}
                    </ComposerBanner.Scroll>
                  ) : null}
                  <div hidden={brief === question}>
                    <ComposerBanner.Scroll className="max-h-(--needs-you-one)">
                      {from === null ? null : openFrom(from)}
                      <QuestionBody
                        question={question}
                        saysWant={isNarrow}
                        disabled={isBusy(question)}
                        onPick={(isPicked) => afterPick(question, isPicked)}
                      />
                    </ComposerBanner.Scroll>
                  </div>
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
                  data-question={question.id}
                  role="listitem"
                  inert={brief !== null && brief !== question}
                  className="flex flex-col gap-1 py-1.5 first:pt-0 inert:opacity-50"
                >
                  <QuestionMeta
                    question={question}
                    heading={index === 0 ? `Needs you · ${items.length}` : undefined}
                    disabled={isBusy(question)}
                    readingBrief={brief === question}
                    onToggleBrief={(trigger) => toggleBrief(question, trigger)}
                    onExplain={() => explain(question)}
                  >
                    {index === 0 ? controls : null}
                  </QuestionMeta>
                  {brief === question ? decisionBrief(question) : null}
                  <div className={brief === question ? "hidden" : "contents"}>
                    {from !== null && (index < main.length || from !== items[index - 1]?.from)
                      ? openFrom(from)
                      : null}
                    <QuestionBody
                      question={question}
                      disabled={isBusy(question)}
                      onPick={(isPicked) => afterPick(question, isPicked)}
                    />
                    <QuestionWords
                      question={question}
                      disabled={isBusy(question)}
                      onDone={toSend}
                    />
                  </div>
                </div>
              ))}
            </div>
          </ComposerBanner.Scroll>
        ) : null}
        {brief ? null : underToggle}
        {/* The reason nothing went out, where a screen reader hears it. */}
        <div role="status" className="ps-6.5 text-xs text-destructive empty:hidden">
          {shownProblems.join(" ")}
        </div>
        <div
          className={cn(
            "flex flex-wrap items-center justify-end gap-x-2 gap-y-1",
            brief && "hidden",
          )}
        >
          {single === null ? null : (
            <QuestionWords
              key={single.question.id}
              question={single.question}
              disabled={isBusy(single.question)}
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
            disabled={answered.every(isBusy) || answered.some(({ id }) => snoozing.includes(id))}
            onClick={() => send()}
          >
            {sending && answered.every(isBusy) ? "Sending…" : "Send"}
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

/** Joined to the top of the message box, as T3's own question is, or a card of its own. */
function PanelFrame(props: { readonly detached: boolean; readonly children: ReactNode }) {
  if (props.detached)
    return (
      <ComposerBanner.Root
        detached
        role="region"
        aria-label="Needs you"
        data-needs-you-panel=""
        // With its heading and Send, about half the window: what the thread said keeps the rest.
        className="[--needs-you-list:max(6rem,calc(50dvh-9rem))] [--needs-you-one:max(6rem,calc(50dvh-9rem))]"
      >
        {props.children}
      </ComposerBanner.Root>
    );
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
