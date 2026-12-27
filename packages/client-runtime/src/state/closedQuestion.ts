// Custom (tkstang/answer-notes): the words a closed question is answered with, and how to tell them.
// Here and not in @tscode/shared, because T3's threadRequests.ts reads them.
export const CLOSED = "I closed this question without choosing.";
export const REPLY_INSTEAD = `${CLOSED} My reply instead: `;
export const REPLY_IN_TEXT =
  "I closed this question without choosing. I'll reply in my own words in my next message. Don't guess an answer or ask again: end your turn now and wait for that message.";

/** Closed without choosing, here or by voice: what the user had typed for it was never sent. */
export function closedUnanswered(answers: unknown): boolean {
  return (
    isReplyInText(answers) ||
    (typeof answers === "object" &&
      answers !== null &&
      Object.values(answers).some(
        (answer) => typeof answer === "string" && answer.startsWith(REPLY_INSTEAD),
      ))
  );
}

/** Such an answer carries nothing the user typed, so their text goes back to the message box. */
export function isReplyInText(answers: unknown): boolean {
  return (
    typeof answers === "object" &&
    answers !== null &&
    Object.values(answers).some((answer) => answer === REPLY_IN_TEXT)
  );
}
