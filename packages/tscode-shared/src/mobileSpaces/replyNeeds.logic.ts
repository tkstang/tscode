// Custom (tkstang/needs-kinds): what a finished reply needs from the user, from the lines it ends with:
//   Needs you: Review + Decide · 10+ minutes · no rush
//   D1, pick a layout (reply "D1 A" or "D1 B")
// Older sessions put the second line's words at the end of the first.
import type { ThreadNeed } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";

export type NeedKind = ThreadNeed["kinds"][number];
export type NeedTime = NonNullable<ThreadNeed["time"]>;

/** Most urgent first, among needs that work waits on alike. */
export const NEED_KINDS: readonly NeedKind[] = ["approve", "decide", "do", "review"];
export const NEED_NAMES: Readonly<Record<NeedKind, string>> = {
  approve: "Approve",
  decide: "Decide",
  review: "Review",
  do: "Do",
};
/** Quickest first. */
export const NEED_TIMES: readonly NeedTime[] = ["under a minute", "a few minutes", "10+ minutes"];

const isKind = (value: unknown): value is NeedKind => NEED_KINDS.some((kind) => kind === value);
const isTime = (value: unknown): value is NeedTime => NEED_TIMES.some((time) => time === value);

// Not in a quote, which is someone else's or an example.
const NEEDS_LINE = /^[^\p{L}>]*needs you[ \t*_]*:[ \t*_]*(.+)$/iu;
const QUOTED = /^\s*>/;
// A time in the agent's own words says too little to sort by, and is no description either.
const OTHER_TIME = /^[^·]{0,30}\b(?:seconds?|minutes?|mins?|hours?|days?)$/i;
// It has no kind or time of its own, and reading the page is what comes first.
const ON_A_PAGE = /^answer on the page\b/i;
const LABEL = /^[*_`\s]*(D\d+)\b[*_`]*[\s,:.·–—-]*/;

interface SaidNeed extends Omit<ThreadNeed, "label"> {
  readonly label: string | null;
}

/** Pairs only, and code as it is: a lone mark, or one inside a name, is part of the words. */
const withoutMarks = (text: string): string =>
  text.replace(/`([^`]+)`|\*\*((?:(?!\*\*).)+)\*\*/g, (_, code?: string, bold?: string) =>
    code === undefined ? withoutMarks(bold ?? "") : code,
  );

/** The reply a line asks for, in brackets at its end. */
const REPLY_PART = /\s*\(((?:reply|say|answer)\b[^()]*)\)[.*_\s]*$/i;

/** What to do, without the label and the reply to send, which the thread itself has. */
const bareWhat = (text: string): string =>
  withoutMarks(text.trim())
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(REPLY_PART, "")
    .replace(LABEL, "")
    .trim();

interface Line {
  readonly text: string;
  /** Where it starts in the message. */
  readonly at: number;
}

/** Stands for each character of code while lines are read. It is in no message. */
const CODE = "\uE000";

/** The lines without their code, so an example names no need, each with its place in the message. */
function linesOf(message: string): Line[] {
  const text = message.replace(/```[\s\S]*?(?:```|$)/g, (code) => CODE.repeat(code.length));
  return [...text.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)].map((line) => ({
    text: line[1]!.replaceAll(CODE, ""),
    at: line.index,
  }));
}

/**
 * The lines of a message's last block of needs, each paragraph's with a blank one after it. A
 * paragraph of anything else ends a block.
 */
function lastBlock(message: string): Line[] {
  let block: Line[] = [];
  let open = false;
  let paragraph: Line[] = [];
  const endParagraph = (blank: Line) => {
    if (paragraph.length === 0) return;
    const hasNeed = paragraph.some(({ text }) => NEEDS_LINE.test(text));
    if (hasNeed && !(open && NEEDS_LINE.test(paragraph[0]!.text))) block = [];
    if (hasNeed) block.push(...paragraph, { ...blank, text: "" });
    open = hasNeed;
    paragraph = [];
  };
  for (const line of linesOf(message)) {
    if (line.text.trim() === "") endParagraph(line);
    else paragraph.push(line);
  }
  endParagraph({ text: "", at: message.length });
  return block;
}

/** A line without marks that make it bold from end to end. */
const plainLine = (text: string) => /^\s*\*\*((?:(?!\*\*).)+)\*\*\s*$/.exec(text)?.[1] ?? text;

/** A need, and what of the message it was read from. */
interface ReadNeed extends SaidNeed {
  /** Its line in the block. */
  readonly index: number;
  /** Its words as written, with the label and the reply part. */
  readonly words: string;
  /** Whether those are on the line below. */
  readonly below: boolean;
  readonly onPage: boolean;
}

function readNeeds(lines: readonly Line[]): ReadNeed[] {
  return lines.flatMap(({ text }, index): ReadNeed[] => {
    const line = NEEDS_LINE.exec(plainLine(text))?.[1];
    if (line === undefined) return [];
    if (ON_A_PAGE.test(line)) {
      const what = "Answer on the page";
      const said = {
        kinds: ["review", "decide"],
        time: null,
        noRush: false,
        what,
        label: null,
      } as const;
      return [{ ...said, index, words: line, below: false, onPage: true }];
    }
    const [first = "", ...rest] = line.split("·").map((part) => part.trim());
    const plain = (part: string | undefined) => (part ?? "").replace(/[*_`]/g, "").trim();
    const kinds = plain(first)
      .split("+")
      .map((kind) => kind.trim().toLowerCase());
    if (!kinds.every(isKind)) return [];
    const said = plain(rest[0]).toLowerCase();
    const time = isTime(said) ? said : null;
    if (time !== null || OTHER_TIME.test(said)) rest.shift();
    const noRush = /^no rush\b/i.test(plain(rest[0]));
    if (noRush) rest.shift();
    const next = lines[index + 1]?.text ?? "";
    const below = rest.length === 0 && !NEEDS_LINE.test(next) && !QUOTED.test(next);
    const words = below ? next : rest.join(" · ");
    const label = LABEL.exec(words)?.[1] ?? null;
    const what = bareWhat(words);
    return [{ kinds, time, noRush, what, label, index, words, below, onPage: false }];
  });
}
const readSaidNeeds = (message: string) => readNeeds(lastBlock(message));

/** The needs a message closes with, in its order. A line of another form names none. */
export const parseNeeds = (message: string): ThreadNeed[] =>
  readSaidNeeds(message).map(({ kinds, time, noRush, what }) => ({ kinds, time, noRush, what }));

/** Whether a message says nothing but its needs, as one a stop check made an agent repeat does. */
export function isOnlyNeeds(message: string): boolean {
  const lines = message.trim().split(/\r\n?|\n/);
  return lines.every((line, at) => {
    if (NEEDS_LINE.test(plainLine(line))) return true;
    if (line.trim() === "") return at > 0;
    // Its words, when the line above is a need that has none of its own.
    return parseNeeds(lines[at - 1] ?? "")[0]?.what === "" && !QUOTED.test(line);
  });
}

/** Lower is more urgent: what work waits on, then by kind. */
export const needUrgency = ({ kinds, noRush }: ThreadNeed) =>
  // The first kind is what the user does first.
  (noRush ? NEED_KINDS.length : 0) + NEED_KINDS.indexOf(kinds[0]!);

type NeedFacts = Pick<ThreadNeed, "kinds" | "time" | "noRush">;
const isSame = (a: NeedFacts, b: NeedFacts) =>
  a.time === b.time && a.noRush === b.noRush && a.kinds.join() === b.kinds.join();

/**
 * The needs of a finished run, most urgent first. Its last message decides which there are. A stop
 * check can make an agent repeat them there without their words, which then come from before. They
 * are left out when it isn't certain whose they are.
 */
export function needsOfRun(
  projection: Pick<OrchestrationV2ThreadProjection, "messages">,
  runId: string,
): readonly ThreadNeed[] {
  const messages = projection.messages.filter(
    (message) => message.role === "assistant" && message.runId === runId && !message.streaming,
  );
  const needs = readSaidNeeds(messages.at(-1)?.text ?? "");
  const words = needWords(needs, () =>
    messages.slice(0, -1).flatMap((message) => readSaidNeeds(message.text)),
  );
  return needs
    .map(({ kinds, time, noRush, label }, index) => ({
      kinds,
      time,
      noRush,
      what: words[index]!,
      ...(label === null ? {} : { label: label.toUpperCase() }),
    }))
    .sort((a, b) => needUrgency(a) - needUrgency(b));
}

/** What each need asks for, from the ones before where it doesn't say. */
function needWords(needs: readonly SaidNeed[], readEarlier: () => readonly SaidNeed[]): string[] {
  const earlier = needs.some(({ what }) => what === "") ? readEarlier() : [];
  const byLabel = (need: SaidNeed) =>
    earlier.findLast(
      ({ label, kinds, what }) =>
        what !== "" && label === need.label && kinds.join() === need.kinds.join(),
    )?.what ?? "";
  const taken = needs.map((need) => need.what || (need.label === null ? "" : byLabel(need)));
  const wordsFor = (need: SaidNeed) => {
    if (need.label !== null) return byLabel(need);
    const isUnnamed = (other: SaidNeed) =>
      other.what === "" && other.label === null && isSame(other, need);
    const free = earlier.filter(
      (other) => other.what !== "" && !taken.includes(other.what) && isSame(other, need),
    );
    const words = new Set(free.map(({ what }) => what));
    const isCertain = words.size === 1 && needs.filter(isUnnamed).length === 1;
    return isCertain ? (free[0]?.what ?? "") : "";
  };
  return needs.map((need) => need.what || wordsFor(need));
}

/** Custom (tkstang/needs-card): a need as its line says it. */
export interface NeedLine extends SaidNeed {
  /** What it asks for, in the message's Markdown, without the label and the reply part. */
  readonly words: string;
  /** All of "(reply …)" but the brackets. */
  readonly replyPart: string | null;
  readonly onPage: boolean;
}

/** Without a mark whose other half was taken away with the label or the reply. */
const withPairedBold = (text: string) =>
  text.split("**").length % 2 === 0 ? text.replace("**", "") : text;

/** "answer on the page with Send: <link>" */
const PAGE_LINK = /^answer on the page\b[^:]*:\s*(.*(?:https?:|\]\().*)$/i;
const LISTED = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|\|)/;

/**
 * Custom (tkstang/needs-card): the needs a message closes with, and the rest of it. Null without a
 * need, or when code or a list among them would get lost.
 */
export function readClosingNeeds(message: string, readEarlier: () => readonly string[]) {
  const block = lastBlock(message);
  const needs = readNeeds(block);
  const firstLine = block.findIndex(({ text }) => NEEDS_LINE.test(text));
  if (needs.length === 0 || firstLine < 0) return null;
  const start = block[firstLine]!.at;
  const end = block.at(-1)!.at;
  if (message.slice(start, end).includes("```")) return null;
  const known = needWords(needs, () => readEarlier().flatMap(readSaidNeeds));
  const others: string[] = [];
  const own: string[] = [];
  let current: { readonly runOn: string[] } | null = null;
  const lines = new Map(
    needs.map((need) => [need.index, { ...need, read: need, runOn: [] as string[] }]),
  );
  for (let index = firstLine; index < block.length; index += 1) {
    const { text } = block[index]!;
    const need = lines.get(index);
    if (need?.onPage && !PAGE_LINK.test(need.words)) {
      lines.delete(index);
      current = null;
      others.push(text);
    } else if (need) {
      current = need;
      own.push(text);
      if (need.below) own.push(block[++index]?.text ?? "");
    } else if (text.trim() === "") {
      current = null;
      own.push("");
    } else if (current === null || NEEDS_LINE.test(text) || QUOTED.test(text)) {
      // A need of another form, with its words, or a quote.
      current = null;
      others.push(text);
    } else if (LISTED.test(text)) return null;
    else {
      current.runOn.push(text.trim());
      own.push(text);
    }
  }
  if (lines.size === 0) return null;
  return {
    before: message.slice(0, start),
    after: message.slice(end),
    /** The needs as written, without the others. */
    source: own
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    /** Lines among the needs that are none. */
    others,
    needs: [...lines.values()].map((need): NeedLine => {
      const { kinds, time, noRush, what, label, onPage, runOn } = need;
      const said = [plainLine(need.words).trim(), ...runOn].filter(Boolean).join(" ");
      const own = onPage
        ? PAGE_LINK.exec(said)![1]!
        : withPairedBold(plainLine(said.replace(REPLY_PART, "")).replace(LABEL, ""));
      return {
        kinds,
        time,
        noRush,
        what,
        label: label?.toUpperCase() ?? null,
        onPage,
        replyPart: onPage ? null : (REPLY_PART.exec(said)?.[1] ?? null),
        words: own.trim() || known[needs.indexOf(need.read)]!,
      };
    }),
  };
}

export const needName = ({ kinds }: Pick<ThreadNeed, "kinds">) =>
  kinds.map((kind) => NEED_NAMES[kind]).join(" + ");

/** Saved needs, or none when they aren't what this build writes. */
export function decodeNeeds(value: unknown): readonly ThreadNeed[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const needs = value.filter(
    (need): need is ThreadNeed =>
      typeof need === "object" &&
      need !== null &&
      Array.isArray(need.kinds) &&
      need.kinds.length > 0 &&
      need.kinds.every(isKind) &&
      (need.time === null || isTime(need.time)) &&
      typeof need.noRush === "boolean" &&
      typeof need.what === "string" &&
      (need.label === undefined || typeof need.label === "string"),
  );
  return needs.length === value.length ? needs : undefined;
}
