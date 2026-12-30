// Custom (tkstang/send-when-picked): shared by the panel and the card in a reply.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { CardNeed, NeedAnswer } from "./needsCard.logic.ts";
import {
  answerSelection,
  type OpenQuestion,
  type Picked,
  type PickGroup,
  questionChoices,
  questionThreadKey,
} from "./openQuestions.logic.ts";

/** Check the options still offered, including the usual Done, Yes and Looks good. */
export function allOptionsPicked<T extends OpenQuestion | CardNeed>(
  questions: readonly T[],
  answerAt: (
    question: T,
    index: number,
  ) => NeedAnswer | { readonly option: string } | null | undefined,
): boolean {
  return (
    questions.length > 0 &&
    questions.every((question, index) => {
      const answer = answerAt(question, index);
      if (!answer || "words" in answer) return false;
      return "choices" in question
        ? "reply" in answer && question.choices.some(({ reply }) => reply === answer.reply)
        : "option" in answer &&
            questionChoices(question).some(({ name }) => name === answer.option);
    })
  );
}

export function allCardOptionsPicked(
  needs: readonly CardNeed[],
  answers: Readonly<Record<number, NeedAnswer>>,
) {
  // A row that waits for its thread's place may still want an answer here.
  if (needs.some((need) => need.listed === "pending")) return false;
  const own = needs.filter((need) => !need.listed);
  return allOptionsPicked(own, (need) => answers[needs.indexOf(need)]);
}

export interface PanelAnswers {
  readonly picks: Readonly<Record<string, Picked>>;
  readonly sending: ReadonlySet<string>;
  readonly snoozing: readonly string[];
  /** Why the last send, or part of it, did not go out, by thread. */
  readonly problems: Readonly<Record<string, string>>;
}

/** A tap can complete only the thread whose list the user saw. A retry is always explicit. */
export function panelAnswersOnPick(
  shown: readonly OpenQuestion[],
  current: readonly OpenQuestion[],
  answers: PanelAnswers,
  uncertain: WeakMap<Picked, PickGroup>,
) {
  if (
    shown !== current ||
    current.some((q) => answers.sending.has(q.id) || answers.problems[questionThreadKey(q)])
  )
    return [];
  const own = answerSelection(current, answers.picks, uncertain);
  return own.length === current.length && allOptionsPicked(current, (_, at) => own[at]?.picked.pick)
    ? own
    : [];
}

export const availableForSend = ({ id }: OpenQuestion, answers: PanelAnswers) =>
  !answers.sending.has(id) && !answers.snoozing.includes(id);

/** Manual Send can take the remaining answers while another message is on its way.
 * A retry or swipe must still send its exact group, and a final pick its whole thread. */
export async function sendAnswerGroups(
  threads: readonly ScopedThreadRef[],
  read: (key: string) => readonly OpenQuestion[],
  answers: PanelAnswers,
  uncertain: WeakMap<Picked, PickGroup>,
  selection: PickGroup | { readonly onPick: readonly OpenQuestion[] } | undefined,
  send: (ref: ScopedThreadRef, own: ReturnType<typeof answerSelection>) => Promise<void>,
) {
  await Promise.all(
    threads.map(async (ref) => {
      const shown = read(questionThreadKey(ref));
      const own =
        selection && "onPick" in selection
          ? panelAnswersOnPick(selection.onPick, shown, answers, uncertain)
          : answerSelection(
              shown.filter((q) => availableForSend(q, answers)),
              answers.picks,
              uncertain,
              selection,
            );
      if (own.length) await send(ref, own);
    }),
  );
}

/** Only an unexpected replacement needs a pause. An arrow or the step after a pick names its target. */
export function createQuestionPickGuard() {
  let current: string | undefined;
  let readyAt = 0;
  return {
    show(key: string, expected = false, now = performance.now()) {
      if (key === current) return;
      readyAt = current === undefined || expected ? now : now + 500;
      current = key;
    },
    canPick: (key: string, now = performance.now()) => key === current && now >= readyAt,
  };
}

// A second tap can land on a new question or its Send button, even across card remounts.
type TapPosition = { readonly pageX: number; readonly pageY: number };
let lastTap: { at: number; x: number; y: number } | undefined;
export function acceptAnswerTap(position?: TapPosition, now = performance.now()): boolean {
  const { pageX: x = NaN, pageY: y = NaN } = position ?? {};
  // Without coordinates (e.g. VoiceOver), keep the time guard alone.
  if (lastTap && now - lastTap.at < 300) {
    const distance = Math.hypot(x - lastTap.x, y - lastTap.y);
    if (!Number.isFinite(distance) || distance < 44) return false;
  }
  lastTap = { at: now, x, y };
  return true;
}
