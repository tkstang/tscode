// Custom (tkstang/answer-notes): text typed beside a picked option goes with it, and a question can
// be closed to reply in text. Upstream keeps a pick or the text, never both. The functions named
// like upstream's replace them. See apps/tscode-docs/docs/maintainer/features/answer-notes.md.
import { isClaudeResumeCompactionQuestion } from "@t3tools/shared/claudeCompaction";
import {
  isPendingUserInputOptionSelected as isOptionSelected,
  normalizeSelectedOptionValues,
  type PendingUserInputAnswer,
  type PendingUserInputDraftAnswer,
  type PendingUserInputQuestion,
  resolvePendingUserInputAnswer as resolveOne,
  setPendingUserInputCustomAnswer as setText,
  togglePendingUserInputOptionSelection as toggleOption,
} from "./state/pendingUserInput.ts";

type NoteQuestion = PendingUserInputQuestion & { readonly question?: string | undefined };
type Draft = PendingUserInputDraftAnswer | undefined;

/**
 * Whether the answer reaches the agent as plain text, so words can be added to a pick, as from
 * Claude and Codex. A provider that gives options values, or declares whether it takes free text or
 * needs an answer, matches the answer with its options first. So does Claude's resume question.
 */
export function takesNote(question: NoteQuestion): boolean {
  return (
    question.options.length > 0 &&
    question.allowCustomAnswer === undefined &&
    question.required === undefined &&
    question.initialAnswer === undefined &&
    question.options.every((option) => option.value === undefined) &&
    !isClaudeResumeCompactionQuestion(question.question ?? "")
  );
}

/** The message box beside such a question. */
export const ANSWER_OR_NOTE = "Type an answer, or a note to send with your pick";

const noteOf = (draft: Draft) => draft?.customAnswer?.trim() ?? "";

export function setPendingUserInputCustomAnswer(
  question: NoteQuestion,
  draft: Draft,
  customAnswer: string,
): PendingUserInputDraftAnswer {
  if (!takesNote(question)) return setText(question, draft, customAnswer);
  const selectedOptionValues = normalizeSelectedOptionValues(question, draft?.selectedOptionValues);
  return { customAnswer, ...(selectedOptionValues.length > 0 ? { selectedOptionValues } : {}) };
}

/** Beside a note, picking a chosen single option again unpicks it, which leaves the text alone. */
export function togglePendingUserInputOptionSelection(
  question: NoteQuestion,
  draft: Draft,
  optionValue: string,
): PendingUserInputDraftAnswer {
  if (!takesNote(question)) return toggleOption(question, draft, optionValue);
  const customAnswer = draft?.customAnswer ?? "";
  if (
    !question.multiSelect &&
    noteOf(draft) !== "" &&
    isPendingUserInputOptionSelected(question, draft, optionValue)
  ) {
    return { customAnswer };
  }
  return { ...toggleOption(question, draft, optionValue), customAnswer };
}

export function isPendingUserInputOptionSelected(
  question: NoteQuestion,
  draft: Draft,
  optionValue: string,
): boolean {
  const shown = takesNote(question) ? { ...draft, customAnswer: "" } : draft;
  return isOptionSelected(question, shown, optionValue);
}

export function resolvePendingUserInputAnswer(
  question: NoteQuestion,
  draft: Draft,
): PendingUserInputAnswer | null {
  const note = noteOf(draft);
  if (
    note === "" ||
    !takesNote(question) ||
    normalizeSelectedOptionValues(question, draft?.selectedOptionValues).length === 0
  ) {
    return resolveOne(question, draft);
  }
  const picked = resolveOne(question, { ...draft, customAnswer: "" });
  if (picked === null) return null;
  if (typeof picked !== "string") return [...picked, `Note: ${note}`];
  // oxlint-disable-next-line t3code/no-untranslated-copy -- the agent reads it, not the user
  return `${picked}\n\nNote: ${note}`;
}

/** Upstream's, over the answers above. */
export function buildPendingUserInputAnswers(
  questions: ReadonlyArray<NoteQuestion>,
  drafts: Record<string, PendingUserInputDraftAnswer>,
): Record<string, PendingUserInputAnswer> | null {
  const entries: Array<[string, PendingUserInputAnswer]> = [];
  for (const question of questions) {
    const draft = drafts[question.id];
    const answer = resolvePendingUserInputAnswer(question, draft);
    if (answer !== null) entries.push([question.id, answer]);
    else if (question.required !== false || draft?.attachmentsBlocked) return null;
  }
  return Object.fromEntries(entries);
}

const CLOSED = "I closed this question without choosing.";
const REPLY_INSTEAD = `${CLOSED} My reply instead: `;
const REPLY_IN_TEXT =
  "I closed this question without choosing. I'll reply in my own words in my next message. Don't guess an answer or ask again: end your turn now and wait for that message.";

/**
 * What closing a live question answers, since T3 refuses to dismiss one. Null when a program could
 * read any of the answers, such as a form an MCP server sent.
 */
export function replyInTextAnswers(request: {
  readonly responseCapability: string;
  readonly questions: ReadonlyArray<NoteQuestion>;
}): Record<string, string> | null {
  if (request.responseCapability !== "live" || !request.questions.every(takesNote)) return null;
  return Object.fromEntries(request.questions.map((question) => [question.id, REPLY_IN_TEXT]));
}

/**
 * What closing questions by voice answers: the user's words instead, or, with none, to wait for the
 * next message. Only for questions `takesNote` allows, whose answers the agent reads as text.
 */
export function closingAnswers(
  questionIds: readonly string[],
  words: string | undefined,
): Record<string, string> {
  // Claude's IDs are the questions' own text, so two can share one: the words take the first.
  return Object.fromEntries(
    [...new Set(questionIds)].map((id, at) => [
      id,
      words === undefined
        ? REPLY_IN_TEXT
        : at === 0
          ? `${REPLY_INSTEAD}${words}`
          : `${CLOSED} My reply is in the answer to another question here.`,
    ]),
  );
}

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
