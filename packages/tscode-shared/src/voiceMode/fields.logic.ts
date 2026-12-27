// Custom (tkstang/voice): ported from Switchboard src/core/voice/fields.ts at 782442c.
import type { HandleTable } from "./handles.logic.ts";
import { redact, redactClip } from "./redact.logic.ts";
import {
  NEEDS_YOU,
  type VoiceQuestion,
  type VoiceThreadItem,
  type VoiceThreadKind,
} from "./voiceReads.logic.ts";

/**
 * The field allowlist: the only text a voice tool result may carry, each field bounded and
 * redacted. No tool output, commands, diffs, images, request contents, IDs, URLs or tokens;
 * threads are named by per-session handles. Only `read_thread` gives a whole message or text file,
 * a part at a time.
 */

/** One text field's bounds, in characters. */
export interface FieldBound {
  /** Each value. */
  readonly limit: number;
  /** How many values per thread, newest first (excerpts). */
  readonly perThread?: number;
  /** All values of this field in one result together. */
  readonly total?: number;
  /** How much is read before redaction and the limit (a skill answer). */
  readonly read?: number;
}

/** The §9 table, one row per model-facing text field. */
export const FIELDS = {
  title: { limit: 200 },
  project: { limit: 200 },
  /** An environment's label: free text, so redacted like every other field. */
  machine: { limit: 200 },
  question: { limit: 1_000 },
  optionLabel: { limit: 200 },
  optionDescription: { limit: 400 },
  /** A launched skill's final message, read aloud when its thread finishes. */
  skillAnswer: { limit: 2_000, read: 8_000 },
  /**
   * `read_thread`: one part, about 1,000 tokens. That costs $0.004 to read and $0.0004 in each later
   * reply, and takes over four minutes to say, so a longer part would be paid for unheard.
   */
  documentPart: { limit: 4_000 },
  /** `read_thread`: a file's path as the message has it, and how an older message begins. */
  fileName: { limit: 200 },
  messageStart: { limit: 80 },
  /** What a thread says it needs in a last message of its own (`lastReply`). */
  closing: { limit: 1_000 },
  /** `get_attention`: the few words of one thing a finished thread says it needs. */
  need: { limit: 200, perThread: 5 },
  /** `get_thread_status`: the last 3 user or assistant messages. */
  statusExcerpt: { limit: 400, perThread: 3, total: 1_200 },
  /** `get_activity`: the last 2 assistant messages per thread, per call. */
  activityExcerpt: { limit: 300, perThread: 2, total: 6_000 },
} as const satisfies Record<string, FieldBound>;

export type TextField = keyof typeof FIELDS;

/** One model-facing text value: redacted, then within its field's limit. */
export function field(name: TextField, text: string): string {
  return redact(text, FIELDS[name].limit);
}

/** A thread as a tool result names it: handle, never a T3 ID or URL. */
export interface ThreadView {
  /** The per-session handle (`t1`, `t2`, …). */
  readonly handle: string;
  readonly title: string;
  readonly project?: string;
  readonly machine: string;
  /** Closed set: not masked. */
  readonly status: VoiceThreadKind;
  /** When the current wait or state began, when the runtime said. */
  readonly since?: string;
}

export function threadView(item: VoiceThreadItem, handles: HandleTable): ThreadView {
  if (NEEDS_YOU.has(item.kind)) handles.asked.add(item.key);
  return {
    handle: handles.handle(item.key),
    title: field("title", item.title),
    ...(item.project === undefined ? {} : { project: field("project", item.project) }),
    machine: field("machine", item.machine),
    status: item.kind,
    ...(item.since === undefined ? {} : { since: item.since }),
  };
}

export interface QuestionView {
  /** 1-based: what `answers[].question` names. */
  readonly number: number;
  readonly header?: string;
  readonly text: string;
  readonly options: readonly {
    readonly label: string;
    readonly description?: string;
  }[];
  readonly multiSelect: boolean;
  readonly allowFreeText: boolean;
  readonly required: boolean;
  readonly mayChooseNone?: true;
  readonly minSelections?: number;
}

export function questionView(question: VoiceQuestion, number: number): QuestionView {
  return {
    number,
    ...(question.header.trim() === "" ? {} : { header: field("optionLabel", question.header) }),
    text: field("question", question.text),
    options: question.options.map((option) => ({
      label: field("optionLabel", option.label),
      ...(option.description === ""
        ? {}
        : { description: field("optionDescription", option.description) }),
    })),
    multiSelect: question.multiSelect,
    allowFreeText: question.allowFreeText,
    required: question.required,
    ...(question.mayChooseNone === undefined ? {} : { mayChooseNone: question.mayChooseNone }),
    ...(question.minSelections === undefined ? {} : { minSelections: question.minSelections }),
  };
}

/** A user or assistant message, as an excerpt. */
export interface ExcerptView {
  readonly role: "user" | "assistant";
  readonly at: string;
  readonly text: string;
  /** What `read_thread` takes to read the whole message, in a status. */
  readonly item?: string;
  /** `text` is only its beginning. */
  readonly cut?: true;
}

export interface ExcerptSource {
  readonly role: "user" | "assistant";
  readonly at: string;
  readonly text: string;
}

/**
 * The newest `perThread` messages, oldest first, each redacted to the
 * field's limit, drawn from `budget` (the field's `total` across one
 * result). An excerpt the budget can't hold is clipped to what is left,
 * and nothing is added once it is spent.
 */
export function excerpts(
  name: "statusExcerpt" | "activityExcerpt",
  messages: readonly ExcerptSource[],
  budget: ExcerptBudget,
): ExcerptView[] {
  const bound = FIELDS[name];
  const newest = messages.slice(-bound.perThread).reverse();
  const out: ExcerptView[] = [];
  for (const message of newest) {
    if (budget.remaining <= 0) {
      break;
    }
    const { text, clipped } = redactClip(message.text, Math.min(bound.limit, budget.remaining));
    budget.remaining -= text.length;
    out.push({
      role: message.role,
      at: message.at,
      text,
      ...(clipped ? { cut: true as const } : {}),
    });
  }
  return out.reverse();
}

/** What is left of an excerpt field's `total` in one result. */
export interface ExcerptBudget {
  remaining: number;
}

export function excerptBudget(name: "statusExcerpt" | "activityExcerpt"): ExcerptBudget {
  return { remaining: FIELDS[name].total };
}
