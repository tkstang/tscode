// Custom (tkstang/needs-card): the needs a message closes with, as the card in the chat shows them:
// with the replies to pick from, and the names the message gives them.
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import { startsWithThreadLink } from "./listedNeeds.ts";
import {
  type NeedKind,
  type NeedLine,
  type NeedTime,
  NEED_TIMES,
  readClosingNeeds,
} from "./replyNeeds.logic.ts";

export interface NeedChoice {
  /** What picking it says, without the need's label: "A" or "done". */
  readonly reply: string;
  /** On its button: "A", or "Done". */
  readonly short: string;
  /** What the option is called, where the message says so. */
  readonly name: string | null;
}

export interface CardNeed {
  /** Another thread takes this answer in the panel, or we're waiting to find out. */
  readonly listed?: boolean | "pending";
  readonly kinds: readonly NeedKind[];
  readonly time: NeedTime | null;
  readonly noRush: boolean;
  readonly label: string | null;
  /** What it asks for, in the message's Markdown. Empty when the message doesn't say. */
  readonly words: string;
  readonly choices: readonly NeedChoice[];
  /** Whether it can be answered in words, which only one with a page of its own can't. */
  readonly takesWords: boolean;
  /** What its line says about replying that the choices don't, such as "or what to change". */
  readonly note: string | null;
  /** Answered elsewhere: `words` has the link. */
  readonly onPage: boolean;
  /** Whether the message explains it under its label, above the needs. */
  readonly explained: boolean;
}

export interface NeedsCard {
  /** The message up to its needs, and lines among them that are no need. */
  readonly before: string;
  /** What follows the needs, which is mostly nothing. */
  readonly after: string;
  /** The needs as written. */
  readonly source: string;
  /** What work waits on first, then the quickest. */
  readonly needs: readonly CardNeed[];
}

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const TABLE_ROW = /^\s*\|/;
const HEADING = /^\s*(#{1,6})\s/;
const BOLD = /\*\*|__/g;
/** Longer, it is an explanation and no name. */
const MAX_NAME = 80;

const capitalized = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
const indentOf = (line: string) => line.length - line.trimStart().length;

/** "Local, in stock (recommended)." as a name. Null when it is empty or too long for one. */
function nameOf(text: string): string | null {
  const name = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s*\((?:my |the )?(?:recommended|recommendation|default)\)/gi, "")
    .replace(/[\s.:;,–—-]+$/, "")
    .trim();
  return name === "" || name.length > MAX_NAME ? null : name;
}

/** The option a line starts with, such as "- **A: Local.** It is in stock." */
function optionOf(line: string): { readonly key: string; readonly name: string | null } | null {
  // Only a list item, a heading or bold text sets an option apart from a sentence.
  const isSetApart = LIST_ITEM.test(line) || HEADING.test(line) || /^\s*(?:\*\*|__)/.test(line);
  const text = line.replace(LIST_ITEM, "").replace(HEADING, "").trim();
  const found =
    /^(\*\*|__)?(?:[Oo]ption\s+)?\(?([A-Z])\)?(\*\*|__)?(?:\s*\((?:my |the )?(?:recommended|recommendation|default)\))?(\*\*|__)?\s*(?:[:.)–—]|\s-\s)\s*(.*)$/.exec(
      text,
    );
  if (!isSetApart || !found) return null;
  const [, opens, key = "", closes, closesLater, rest = ""] = found;
  // Bold around the letter and the name says where the name ends.
  const boldEnd = opens && !closes && !closesLater ? rest.search(BOLD) : -1;
  if (boldEnd > 0) return { key, name: nameOf(rest.slice(0, boldEnd)) };
  const open = rest.replace(/^(?:\*\*|__)\s*/, "");
  const ownBold = /^(?:\*\*|__)(.+?)(?:\*\*|__)/.exec(rest)?.[1];
  // Otherwise the first sentence is it.
  const sentence = /^(.+?)(?:[.:;](?=\s|$)|\s[–—-]\s|$)/.exec(open)?.[1] ?? "";
  return { key, name: nameOf(ownBold ?? sentence) };
}

const starts = (line: string, label: string) =>
  new RegExp(`^[*_\`\\s]*${label}(?![\\w-])`, "i").test(
    line.replace(TABLE_ROW, "").replace(LIST_ITEM, "").replace(HEADING, ""),
  );

const OPTIONS_CAPTION = /^\W*(?:the\s+)?(?:options?|choices?)\W*$/i;

/**
 * The options listed right after a line that names their question. Only that one list: what comes
 * after it, or after a line that starts something else, can belong to another question.
 */
function optionsAfter(lines: readonly string[], at: number, label: string) {
  const first = lines[at]!;
  const isItem = LIST_ITEM.test(first);
  // Under a title everything is about it. After a sentence, another question can follow.
  const isTitle = HEADING.test(first) || isItem || /^\s*(\*\*|__).+\1[\s:.]*$/.test(first);
  const options: Array<{ readonly key: string; readonly name: string | null }> = [];
  let indent = 0;
  for (const line of lines.slice(at + 1)) {
    if (line.trim() === "") continue;
    // What a list item says is indented under it.
    if (isItem && indentOf(line) <= indentOf(first)) break;
    const option = optionOf(line);
    if (option && (options.length === 0 || indentOf(line) === indent)) {
      indent = indentOf(line);
      options.push(option);
    } else if (options.length > 0) {
      if (indentOf(line) <= indent) break;
    } else {
      const others = line.match(/\bD\d+\b/gi) ?? [];
      const isSetApart = HEADING.test(line) || LIST_ITEM.test(line) || /^\s*(?:\*\*|__)/.test(line);
      if (others.some((other) => other.toUpperCase() !== label)) break;
      if (isSetApart && !OPTIONS_CAPTION.test(line)) break;
      if (!isTitle && line.includes("?")) break;
    }
  }
  return options;
}

/** The option names the message gives for `label`. One with two different names has none. */
function namesFor(label: string, lines: readonly string[]): ReadonlyMap<string, string> {
  const named = new Map<string, Set<string | null>>();
  for (const [at, line] of lines.entries()) {
    if (TABLE_ROW.test(line) || !starts(line, label)) continue;
    for (const { key, name } of optionsAfter(lines, at, label))
      named.set(key, (named.get(key) ?? new Set()).add(name));
  }
  return new Map(
    [...named].flatMap(([key, names]) => {
      const [name] = names;
      return names.size === 1 && name ? [[key, name] as const] : [];
    }),
  );
}

const QUOTED_REPLY = /["“]([^"“”]+)["”]/g;
/** Words between the quoted replies that say nothing of their own. */
const JOINS = /^[\s,;:/]*(?:(?:or|and|with)?[\s,;:/]*)$/i;

/**
 * The replies a line's bracket quotes, and what else it says. Null when it can't be shown as
 * choices, and so has to be shown as written.
 */
function readReplyPart(part: string, label: string | null) {
  const replies = [...part.matchAll(QUOTED_REPLY)].map(([, text = ""]) => text.trim());
  const [before = "", ...after] = part
    .replace(/^\w+/, "")
    .split(QUOTED_REPLY)
    .filter(
      // The split also gives what the quotes hold.
      (_, index) => index % 2 === 0,
    );
  const last = (after.pop() ?? "").trim();
  // Words before or between them can be a condition on one, which a button would hide.
  if (replies.length > 0 && ![before, ...after].every((text) => JOINS.test(text))) return null;
  const rest = replies.length > 0 ? last : before.trim();
  if (replies.length > 0 && !JOINS.test(rest) && !/^[,;]?\s*or\b/i.test(rest)) return null;
  const note = JOINS.test(rest) ? null : rest.replace(/^[,;\s]+/, "");
  const choices: NeedChoice[] = [];
  for (const text of replies) {
    const other = /^(D\d+)(?![\w-])/i.exec(text)?.[1]?.toUpperCase();
    // The reply to another question.
    if (other !== undefined && other !== label) return null;
    const said = label === null ? text : text.replace(new RegExp(`^${label}[\\s:,]+`, "i"), "");
    // Three dots stand for words of the user's own. After other words they can stand for anything.
    if (/^(?:…|\.{3})$/.test(said)) continue;
    if (/…|\.{3}/.test(said)) return null;
    const option = /^([A-Z])(?:\s*[:.–—-]\s*(.+))?$/.exec(said);
    const name = nameOf(option?.[2] ?? "");
    // Too long for a button, and it can hold a condition.
    if (option?.[2] && name === null) return null;
    const choice = option
      ? { reply: option[1]!, short: option[1]!, name }
      : { reply: said, short: capitalized(said), name: null };
    // Two that would send the same.
    if (choices.some(({ reply }) => reply.toLowerCase() === choice.reply.toLowerCase()))
      return null;
    choices.push(choice);
  }
  return { choices, note };
}

const USUAL_CHOICES: Readonly<Record<NeedKind, NeedChoice | null>> = {
  approve: { reply: "yes", short: "Yes", name: null },
  do: { reply: "done", short: "Done", name: null },
  review: { reply: "looks good", short: "Looks good", name: null },
  decide: null,
};

/** Its own label, or the one its quoted replies all start with. */
function withLabel(need: NeedLine): NeedLine {
  if (need.label !== null || need.replyPart === null) return need;
  const quoted = new Set(
    [...need.replyPart.matchAll(QUOTED_REPLY)].map(
      ([, text = ""]) => /^\s*(D\d+)(?![\w-])/i.exec(text)?.[1]?.toUpperCase() ?? null,
    ),
  );
  const [label = null] = quoted;
  return quoted.size === 1 ? { ...need, label } : need;
}

/** `earlier` are lines of messages before this one. */
function cardNeed(
  need: NeedLine,
  needs: readonly NeedLine[],
  before: readonly string[],
  earlier: readonly string[],
): CardNeed {
  const { kinds, time, noRush, label, words, onPage, replyPart } = need;
  const facts = { kinds, time, noRush, label, words, onPage, note: null };
  if (onPage) return { ...facts, choices: [], takesWords: false, explained: false };
  if (needs.length > 1 && label === null && !words)
    return { ...facts, choices: [], takesWords: true, note: replyPart, explained: false };
  const isLabelShared =
    label !== null && needs.some((other) => other !== need && other.label === label);
  const explained = label !== null && !isLabelShared && before.some((line) => starts(line, label));
  if (replyPart !== null) {
    const said = readReplyPart(replyPart, label);
    if (said === null)
      return { ...facts, choices: [], takesWords: true, note: replyPart, explained };
    const names =
      label === null || isLabelShared ? null : namesFor(label, [...earlier, "", ...before]);
    const choices = said.choices.map((choice) => ({
      ...choice,
      name: choice.name ?? names?.get(choice.reply) ?? null,
    }));
    return { ...facts, ...said, choices, takesWords: true, explained };
  }
  // The last kind is what ends it, but a choice needs its answer.
  const usual = kinds.includes("decide") ? null : USUAL_CHOICES[kinds.at(-1)!];
  return { ...facts, choices: usual ? [usual] : [], takesWords: true, explained };
}

/**
 * The card for a message, or null when it closes with no need, or with needs the card couldn't show
 * whole. `readEarlier` gives the run's messages before it, for needs repeated without their words.
 */
export function readNeedsCard(
  message: string,
  readEarlier: () => readonly string[] = () => [],
  listedDetails?: ReadonlySet<string>,
  pendingDetails?: ReadonlySet<string>,
): NeedsCard | null {
  if (!/needs you/i.test(message)) return null;
  let earlier: readonly string[] = [];
  const closing = readClosingNeeds(message, () => (earlier = readEarlier()), startsWithThreadLink);
  if (closing === null) return null;
  // Code can hold examples of options.
  const linesOf = (text: string) => text.replace(/```[\s\S]*?(?:```|$)/g, "").split(/\r\n?|\n/);
  const [before, linesBefore] = [linesOf(closing.before), earlier.flatMap(linesOf)];
  const needs = closing.needs.map(withLabel);
  const speed = ({ time }: CardNeed) =>
    time === null ? NEED_TIMES.length : NEED_TIMES.indexOf(time);
  return {
    before: [closing.before.trimEnd(), ...closing.others].filter(Boolean).join("\n\n"),
    after: closing.after.trim(),
    source: closing.source,
    needs: needs
      .map((need) => {
        const row = cardNeed(need, needs, before, linesBefore);
        if (listedDetails?.has(need.detail)) return { ...row, listed: true };
        return pendingDetails?.has(need.detail) ? { ...row, listed: "pending" as const } : row;
      })
      .sort((a, b) => Number(a.noRush) - Number(b.noRush) || speed(a) - speed(b)),
  };
}

/** Hiding a listed approval must never renumber the picks or shorten the context for replyFor. */
export function cardRows(needs: readonly CardNeed[], hideListed = false) {
  const shown = needs.flatMap((need, index) =>
    hideListed && need.listed === true ? [] : [{ need, index }],
  );
  const answerable = needs.some(
    (need) => !need.listed && (need.choices.length > 0 || need.takesWords),
  );
  return { shown, answerable };
}

/** An answer: the reply of a choice, or words of the user's own. */
export type NeedAnswer = { readonly reply: string } | { readonly words: string };

const isWords = (answer: NeedAnswer): answer is { readonly words: string } => "words" in answer;

/** The one message that gives these answers, by the need's place in the card. */
export function replyFor(
  needs: readonly CardNeed[],
  answers: Readonly<Record<number, NeedAnswer>>,
): string {
  const given = needs.flatMap((need, index) => {
    // A late attachment can move a row to the panel after the user made a pick.
    if (need.listed) return [];
    const answer = answers[index];
    const text = answer && (isWords(answer) ? answer.words : answer.reply).trim();
    if (!answer || !text) return [];
    const { label, words } = need;
    if (label !== null && needs.filter((other) => other.label === label).length === 1)
      return [`${label}${isWords(answer) ? ":" : ""} ${text}`];
    // Alone, or with a label of its own, it says which need it is for.
    if (needs.length === 1 && label === null) return [text];
    const which = [label, words].filter(Boolean).join(", ");
    if (!which) return isWords(answer) ? [text] : [];
    return [`${which}: ${text}`];
  });
  const hasWords = Object.values(answers).some((answer) => isWords(answer) && answer.words.trim());
  return given.join(hasWords ? "\n" : ", ");
}

/** The agent's messages of the same run before this one, oldest first. */
export function earlierMessages(
  messages: ThreadStructure["messages"],
  message: { readonly id: string; readonly runId?: string | null | undefined },
): string[] {
  const own = messages.filter(({ role, runId }) => role === "assistant" && runId === message.runId);
  const at = own.findIndex(({ id }) => id === message.id);
  return own.slice(0, Math.max(at, 0)).map(({ text }) => text);
}

/** Whether the user wrote since. */
export function isAnswered(structure: ThreadStructure | null, id: MessageId): boolean {
  // A queued message is no row yet, and an older one can have its row alone.
  const rows = structure?.visibleTurnItems ?? [];
  const row = rows.findIndex(
    ({ item }) => item.type === "assistant_message" && item.messageId === id,
  );
  const wrote =
    row >= 0 &&
    rows
      .slice(row + 1)
      .some(({ item }) => item.type === "user_message" && item.createdBy === "user");
  if (wrote) return true;
  const messages = structure?.messages ?? [];
  const at = messages.findIndex((message) => message.id === id);
  return (
    at >= 0 &&
    messages.slice(at + 1).some(({ role, createdBy }) => role === "user" && createdBy === "user")
  );
}

/** On a phone the explanation opens over the row, from the label onwards. */
export function explanationFrom(before: string, label: string) {
  const lines = before.split(/\r?\n/);
  const matches = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => starts(line, label));
  const match = matches.find(({ line }) => HEADING.test(line)) ?? matches[0];
  return match ? lines.slice(match.index).join("\n") : before;
}
