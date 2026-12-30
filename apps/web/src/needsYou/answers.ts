// Custom (tkstang/needs-you-panel): picks for open questions, and sending them. Outside React, so a
// pane that closes loses nothing, and a second click finds the first already sending.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { hashTelemetryId as sha256Hex } from "@t3tools/shared/telemetryId";
import {
  answerMessage,
  explainMessage,
  type OpenQuestion,
} from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { create } from "zustand";

import type { SendOutcome } from "../components/home/overviewSend";
import {
  currentQuestion,
  questionThreadKey,
  readQuestionsNow,
  readThreadQuestions,
  takeQuestions,
  threadKeyOf,
  useOpenQuestions,
} from "./openQuestions";

type Pick = { readonly option: string } | { readonly words: string };

interface Picked {
  /** Made for one revision of one thread's question: it says nothing about any other. */
  readonly revision: number;
  readonly threadKey: string;
  readonly pick: Pick;
}

interface SendProblem {
  readonly message: string;
  readonly revisions: ReadonlyMap<string, number>;
}

export const problemFor = (question: OpenQuestion, problem: SendProblem | undefined) =>
  problem?.revisions.get(question.id) === question.revision ? problem.message : undefined;

// Dismiss and Snooze hide a question. Undo must bring back its warning too.
const stillApplies = (key: string, problem: SendProblem) =>
  useOpenQuestions
    .getState()
    .list?.questions.some(
      (question) => questionThreadKey(question) === key && problemFor(question, problem),
    );

interface Answers {
  readonly picks: Readonly<Record<string, Picked>>;
  /** Threads whose answers are on their way. Others can go on, as with cards (tkstang/home-cards). */
  readonly sending: readonly string[];
  /** Questions whose snooze is being saved. Send waits, so an answer can't overtake it. */
  readonly snoozing: readonly string[];
  /** Why the last send, or part of it, did not go out, by thread. */
  readonly problems: Readonly<Record<string, SendProblem>>;
  /** Custom (tkstang/explain-question): the questions the user wants explained, and whether T3 took it. */
  readonly explains: Readonly<
    Record<string, { readonly revision: number; readonly isSent: boolean }>
  >;
}

export const useAnswers = create<Answers>(() => ({
  picks: {},
  sending: [],
  snoozing: [],
  problems: {},
  explains: {},
}));

const without = <T>(record: Readonly<Record<string, T>>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));

// Another Switchboard's questions are others, whatever their IDs.
useOpenQuestions.subscribe((state, previous) => {
  if (state.reader !== previous.reader)
    useAnswers.setState({ picks: {}, problems: {}, explains: {} });
  const { picks, problems } = useAnswers.getState();
  if (state.list !== previous.list) {
    const cleared = Object.keys(problems).filter((key) => !stillApplies(key, problems[key]!));
    if (cleared.length) useAnswers.setState({ problems: without(problems, cleared) });
  }
  if (state.allByThread === previous.allByThread) return;
  const dropped = Object.keys(picks).filter((id) =>
    state.allByThread
      .get(picks[id]!.threadKey)
      ?.some((question) => question.id === id && question.snoozedUntil !== null),
  );
  if (dropped.length) useAnswers.setState({ picks: without(picks, dropped) });
});

export function setPick(question: OpenQuestion, pick: Pick | null): void {
  const { id, revision } = question;
  const { picks, sending } = useAnswers.getState();
  if (sending.includes(questionThreadKey(question))) return;
  const rest = without(picks, [id]);
  useAnswers.setState({
    picks:
      pick === null
        ? rest
        : { ...rest, [id]: { revision, threadKey: questionThreadKey(question), pick } },
  });
}

/** One at a time for each question, or the first to end would let Send go during the other. */
export async function whileSnoozing<T>(id: string, save: () => Promise<T>): Promise<T | "changed"> {
  if (useAnswers.getState().snoozing.includes(id)) return "changed";
  useAnswers.setState(({ snoozing }) => ({ snoozing: [...snoozing, id] }));
  try {
    return await save();
  } finally {
    useAnswers.setState(({ snoozing }) => ({ snoozing: snoozing.filter((other) => other !== id) }));
  }
}

export function currentPick(question: OpenQuestion, picks: Answers["picks"]): Pick | null {
  const picked = picks[question.id];
  if (picked?.revision !== question.revision || picked.threadKey !== questionThreadKey(question))
    return null;
  return picked.pick;
}

/** What the user has answered, or null. Empty words are no answer. */
export function pickedAnswer(question: OpenQuestion, picks: Answers["picks"]): string | null {
  const pick = currentPick(question, picks);
  if (!pick) return null;
  const answer = "option" in pick ? pick.option : pick.words;
  return answer.trim() === "" ? null : answer.trim();
}

const explainOf = ({ id, revision }: OpenQuestion, explains: Answers["explains"]) =>
  explains[id]?.revision === revision ? explains[id] : undefined;

/** Its thread has the request, so its answer can wait. */
export const isExplained = (question: OpenQuestion, explains: Answers["explains"]) =>
  explainOf(question, explains)?.isSent === true;

/**
 * Asks the question's thread to explain it. The question stays open. One request per revision: T3
 * takes its ID once, so a repeat after a failure or a reload can't put it there twice. Null when
 * the user already asked.
 */
export async function explainQuestion(
  question: OpenQuestion,
  send: (text: string, id: string) => Promise<SendOutcome>,
): Promise<boolean | null> {
  const { id, revision } = question;
  const { explains: known, picks } = useAnswers.getState();
  if (explainOf(question, known)) return null;
  // An option picked before asking was no decision. Own words may be half written, so they stay.
  const pick = currentPick(question, picks);
  const cleared = pick && "option" in pick ? picks[id] : undefined;
  const asked = { revision, isSent: false };
  useAnswers.setState(({ explains, picks: now }) => ({
    explains: { ...explains, [id]: asked },
    ...(cleared ? { picks: without(now, [id]) } : {}),
  }));
  const outcome = await send(explainMessage(question), `needs-you-explain:${id}:${revision}`).catch(
    () => "unknown" as const,
  );
  const isSent = outcome === "sent";
  useAnswers.setState(({ explains, picks: now }) => {
    if (explains[id] !== asked) return {};
    if (isSent) return { explains: { ...explains, [id]: { revision, isSent } } };
    return {
      explains: without(explains, [id]),
      ...(cleared && !now[id] ? { picks: { ...now, [id]: cleared } } : {}),
    };
  });
  return isSent;
}

export function canSendOnPick() {
  return (
    useAnswers.getState().snoozing.length === 0 && useOpenQuestions.getState().staleSince === null
  );
}

const PROBLEMS: Readonly<Record<Exclude<SendOutcome, "sent">, string>> = {
  failed: "Couldn’t send it. Try again.",
  unknown: "T3 didn’t confirm it. Check the thread before sending again.",
};
const SNOOZED = "A question was snoozed. No answers went to its thread.";
const CHANGED = "A question changed or closed since. Look again, then send.";

/** The same answers to the same questions are one message, so a repeat can't put it there twice. */
const messageId = (threadKey: string, questions: readonly OpenQuestion[], text: string) =>
  `needs-you:${sha256Hex(
    JSON.stringify([threadKey, questions.map(({ id, revision }) => [id, revision]), text]),
  )}`;

/**
 * Sends each thread the answers to its questions, in one message. First looks whether a question
 * changed: then nothing goes to its thread. Only an explicit Send can use a stale list. Says
 * whether any thread got its answers.
 */
export async function sendAnswers(
  threads: ReadonlyArray<{
    readonly ref: ScopedThreadRef;
    readonly send: (text: string, id: string) => Promise<SendOutcome>;
  }>,
  /** Says it where the panel can't: it has no question of that thread left. */
  onMissing?: (message: string) => void,
  mode: "manual" | "automatic" = "manual",
  /** Custom (tkstang/home-cards): the answers to these questions, and no others. */
  only?: ReadonlySet<string>,
): Promise<boolean> {
  const { sending, picks } = useAnswers.getState();
  // What the user sees now, before the list is read again.
  const seen = threads.flatMap(({ ref, send }) => {
    const key = threadKeyOf(ref);
    if (sending.includes(key)) return [];
    const shown = readThreadQuestions(key);
    const answers = shown.flatMap((question) => {
      const answer = only?.has(question.id) === false ? null : pickedAnswer(question, picks);
      return answer === null ? [] : [{ question, answer }];
    });
    return answers.length === 0
      ? []
      : [{ key, send, shown, answers, taken: takeQuestions(answers) }];
  });
  if (seen.length === 0) return false;
  let isSent = false;
  const keys = seen.map(({ key }) => key);
  useAnswers.setState((state) => ({
    sending: [...state.sending, ...keys],
    problems: without(state.problems, keys),
  }));
  try {
    await readQuestionsNow();
    for (const { key, send, shown, answers, taken } of seen) {
      const setProblem = (message: string) => {
        const revisions = new Map(answers.map(({ question }) => [question.id, question.revision]));
        const problem = { message, revisions };
        if (!readThreadQuestions(key).some((q) => problemFor(q, problem))) onMissing?.(message);
        if (stillApplies(key, problem))
          useAnswers.setState(({ problems }) => ({ problems: { ...problems, [key]: problem } }));
      };
      if (!taken?.isCurrent()) {
        taken?.failed();
        const isSnoozed = answers.some(({ question }) => currentQuestion(question)?.snoozedUntil);
        setProblem(isSnoozed ? SNOOZED : CHANGED);
        continue;
      }
      // A new question can arrive on the last read even when every pick is still valid.
      if (mode === "automatic" && (!canSendOnPick() || readThreadQuestions(key) !== shown)) {
        taken.failed();
        setProblem(
          readThreadQuestions(key) !== shown
            ? "The questions changed. Press Send when ready."
            : "Couldn’t check the questions. Press Send when ready.",
        );
        continue;
      }
      const questions = answers.map(({ question }) => question);
      const text = answerMessage(answers);
      const outcome = await send(text, messageId(key, questions, text)).catch(
        () => "unknown" as const,
      );
      if (outcome !== "sent") {
        taken.failed();
        setProblem(PROBLEMS[outcome]);
        continue;
      }
      // Only now: a question closed without its message would be lost.
      taken.sent();
      isSent = true;
      useAnswers.setState((state) => ({
        picks: without(
          state.picks,
          questions.map((question) => question.id),
        ),
      }));
    }
  } finally {
    useAnswers.setState((state) => ({
      sending: state.sending.filter((key) => !keys.includes(key)),
    }));
  }
  return isSent;
}
