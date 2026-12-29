// Custom (tkstang/send-when-picked): shared by the panel and the card in a reply.
import type { CardNeed, NeedAnswer } from "./needsCard.logic.ts";
import { type OpenQuestion, questionChoices } from "./openQuestions.logic.ts";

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
