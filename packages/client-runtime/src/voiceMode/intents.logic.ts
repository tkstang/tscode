// Custom (tkstang/voice): the exact T3 request each voice act becomes, ported from Switchboard
// src/core/voice/intents.ts at 782442c. See fork/features/voice.md.
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";

import { normalizeSpoken } from "./readback.logic.ts";
import { maskSecrets } from "./redact.logic.ts";
import type { VoiceQuestion } from "./voiceReads.logic.ts";
import type { SnoozePreset } from "./window.logic.ts";

/** Reply, steer and launch prompt text by voice is at most this long. */
export const VOICE_TEXT_MAX = 2000;
/** A launched thread's title, from its prompt. */
const TITLE_MAX = 80;

export interface ShownAnswer {
  readonly question: string;
  readonly answer: string;
}

export interface ThreadTarget {
  readonly environmentId: string;
  readonly threadId: string;
}

/** What a confirmed act sends to T3; built before the read-back, sent unchanged. */
/** Thomas asked to be told when what an act starts is done. */
interface TellWhenDone {
  readonly tellWhenDone?: true;
}

export type VoiceActRequest =
  | (TellWhenDone & {
      readonly kind: "answer";
      readonly target: ThreadTarget;
      readonly requestId: string;
      /** The question set as read back (`questionSignature`); re-checked just before sending. */
      readonly signature: string;
      /** By question id: an option's value or label, several for a multi-select, or free text. */
      readonly answers: Readonly<Record<string, string | readonly string[]>>;
      /** Display only: each question and its answer, in words. */
      readonly shown?: readonly ShownAnswer[];
      /** It closes the question without choosing: his words instead, or "" for none. */
      readonly closes?: string;
    })
  | (TellWhenDone & {
      readonly kind: "reply" | "steer";
      readonly target: ThreadTarget;
      readonly text: string;
    })
  | { readonly kind: "snooze"; readonly target: ThreadTarget; readonly preset: SnoozePreset }
  | {
      readonly kind: "unsnooze" | "settle" | "unsettle" | "mark-read" | "mark-unread";
      readonly target: ThreadTarget;
    }
  | (TellWhenDone & {
      readonly kind: "launch";
      readonly environmentId: string;
      readonly projectId: string;
      readonly title: string;
      readonly prompt: string;
      readonly modelSelection: ModelSelection;
      readonly runtimeMode: RuntimeMode;
      /** A skill run's skill: voice reads the thread's final message when it finishes. */
      readonly skill?: string;
    });

/** One question's answer, as Thomas said it. */
export interface VoiceAnswer {
  /** The 1-based question; may be left out when there is one. */
  readonly question?: number;
  /** Options by 1-based number or by label. */
  readonly options?: readonly (number | string)[];
  readonly text?: string;
}

/** Option labels are bounded and redacted for the read-back; free text is read in full. */
export type AnswerWords = { readonly question: VoiceQuestion; readonly index: number } &
  /** Each chosen option with its 1-based number, so a set can't sound like one option. */
  (
    | {
        readonly options: readonly {
          readonly number: number;
          readonly label: string;
          readonly description: string;
        }[];
      }
    | { readonly text: string }
  );

export type IntentResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: string };

/**
 * An answer as T3's question card sends it: per question, the chosen options' values (a list for
 * a multi-select) or trimmed free text. Options by number or label are resolved here; T3 checks
 * whether the answer is complete.
 */
export function answerValues(
  questions: readonly VoiceQuestion[],
  answers: readonly VoiceAnswer[],
  textMax = VOICE_TEXT_MAX,
): IntentResult<{
  readonly values: Record<string, string | readonly string[]>;
  /** Per question, what Thomas chose, for the read-back: option labels, or the free text. */
  readonly words: readonly AnswerWords[];
}> {
  const values: Record<string, string | readonly string[]> = {};
  const words: AnswerWords[] = [];
  for (const answer of answers) {
    const question =
      answer.question === undefined
        ? questions.length === 1
          ? questions[0]
          : undefined
        : questions[answer.question - 1];
    if (question === undefined) return { ok: false, code: "unknown-question" };
    if (values[question.id] !== undefined) return { ok: false, code: "question-answered-twice" };
    const chosen: VoiceQuestion["options"][number][] = [];
    for (const named of answer.options ?? []) {
      const option = optionNamed(question, named);
      if (option === undefined) return { ok: false, code: "unknown-option" };
      if (!chosen.includes(option)) chosen.push(option);
    }
    const text = answer.text?.trim() ?? "";
    if (text !== "") {
      if (!question.allowFreeText) return { ok: false, code: "free-text-not-allowed" };
      const refused = textRefusal(text, textMax);
      if (refused !== undefined) return refused;
    }
    if (chosen.length > 0 && text !== "") return { ok: false, code: "option-and-text" };
    if (chosen.length > 1 && !question.multiSelect) return { ok: false, code: "one-option-only" };
    // Said as an empty list, never inferred from an answer left out.
    const none = answer.options?.length === 0 && question.mayChooseNone === true;
    if (chosen.length === 0 && text === "" && !none) continue;
    const sent = chosen.map((option) => option.value ?? option.label);
    values[question.id] = text !== "" ? text : question.multiSelect ? sent : (sent[0] ?? "");
    const index = questions.indexOf(question);
    words.push(
      text !== ""
        ? { question, index, text }
        : {
            question,
            index,
            options: chosen.map((option) => ({
              number: question.options.indexOf(option) + 1,
              label: option.label,
              description: option.description,
            })),
          },
    );
  }
  if (Object.keys(values).length === 0) return { ok: false, code: "answer-empty" };
  // In question order, whatever order the model gave them in.
  return { ok: true, value: { values, words: [...words].sort((a, b) => a.index - b.index) } };
}

/**
 * An option by its 1-based number, or by its label when exactly one option has it. Failing that, by
 * how one label begins, since a long one is said short ("update them" for "Update them now
 * (Recommended)"). Never by words beyond the label: those are a condition that would be lost.
 */
function optionNamed(
  question: VoiceQuestion,
  named: number | string,
): VoiceQuestion["options"][number] | undefined {
  if (typeof named === "number") {
    return Number.isInteger(named) ? question.options[named - 1] : undefined;
  }
  const wanted = fold(named);
  const matches = question.options.filter((option) => fold(option.label) === wanted);
  if (matches.length > 0) return matches.length === 1 ? matches[0] : undefined;
  // Symbols count: "coverage < 90%" is not "coverage > 90%", nor "C" "C++".
  const short = wanted.replace(/[.!,]+$/u, "");
  if (short === "") return undefined;
  const begins = question.options.filter((option) => {
    const label = fold(option.label);
    return label.startsWith(short) && /^(?:$|[\s,;:(])/u.test(label.slice(short.length));
  });
  // "Option 2" is a place in the list; a bare "2" may be meant for a label that has a 2 in it.
  const place = /^(?:option|number) (.+)$/u.exec(short)?.[1];
  if (place === undefined && begins.length === 0 && /^\d+$/u.test(short)) {
    const said = new RegExp(`(?<!\\d)${short}(?!\\d)`, "u");
    return question.options.some((option) => said.test(option.label))
      ? undefined
      : question.options[Number(short) - 1];
  }
  if (begins.length > 0 || place === undefined)
    return begins.length === 1 && !/^\d+$/u.test(short) ? begins[0] : undefined;
  return question.options.find((_, at) =>
    [String(at + 1), normalizeSpoken(String(at + 1))].includes(place),
  );
}

function fold(text: string): string {
  return text.trim().replace(/\s+/gu, " ").toLowerCase();
}

/**
 * Text that may be sent: non-empty, at most `textMax`, and unchanged by masking. A read-back says
 * exactly what would be sent, so text redaction would change is refused rather than read out.
 */
export function textRefusal(
  text: string,
  textMax: number,
): { readonly ok: false; readonly code: string } | undefined {
  if (text.trim() === "") return { ok: false, code: "text-empty" };
  if (text.length > textMax) return { ok: false, code: "text-too-long" };
  return maskSecrets(text) === text ? undefined : { ok: false, code: "text-looks-secret" };
}

/** A launched thread's title: the prompt's words, cut at a word under 80. */
export function launchTitle(prompt: string): string {
  const words = prompt.trim().replace(/\s+/gu, " ");
  if (words.length <= TITLE_MAX) return words;
  const cut = words.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
