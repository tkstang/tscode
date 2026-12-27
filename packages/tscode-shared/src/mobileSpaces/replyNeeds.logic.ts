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
// A time in the agent's own words says too little to sort by, and is no description either.
const OTHER_TIME = /^[^·]{0,30}\b(?:seconds?|minutes?|mins?|hours?|days?)$/i;
// It has no kind or time of its own, and reading the page is what comes first.
const ON_A_PAGE = /^answer on the page\b/i;
const LABEL = /^[*_`\s]*(D\d+)\b[*_`]*[\s,:.·–—-]*/;

interface SaidNeed extends ThreadNeed {
  /** The label its thread gave it, such as D1. */
  readonly label: string | null;
}

/** What to do, without the label and the reply to send, which the thread itself has. */
function bareWhat(text: string): string {
  return (
    text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\s*\((?:reply|say|answer)\b[^()]*\)[.*_\s]*$/i, "")
      .replace(LABEL, "")
      // Pairs only: a lone mark or one inside a name is part of the words.
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/^[*\s]+|[*\s]+$/g, "")
  );
}

/** The lines of a message's last block of needs. Any other text ends a block. */
function lastBlock(message: string): string[] {
  let block: string[] = [];
  let open = false;
  const lines = message.replace(/```[\s\S]*?(?:```|$)/g, "").split(/\r\n?|\n/);
  for (const [at, line] of lines.entries()) {
    const isNeed = NEEDS_LINE.test(line);
    if (isNeed && !open) block = [];
    if (isNeed) open = true;
    else if (line.trim() !== "" && !NEEDS_LINE.test(lines[at - 1] ?? "")) open = false;
    if (open) block.push(line);
  }
  return block;
}

function readNeeds(message: string): SaidNeed[] {
  const lines = lastBlock(message);
  return lines.flatMap((text, at): SaidNeed[] => {
    const line = NEEDS_LINE.exec(text)?.[1];
    if (line === undefined) return [];
    if (ON_A_PAGE.test(line)) {
      const what = "Answer on the page";
      return [{ kinds: ["review", "decide"], time: null, noRush: false, what, label: null }];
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
    const below = lines[at + 1] ?? "";
    const words = rest.length > 0 ? rest.join(" · ") : NEEDS_LINE.test(below) ? "" : below;
    const label = LABEL.exec(words)?.[1] ?? null;
    return [{ kinds, time, noRush, what: bareWhat(words), label }];
  });
}

/** The needs a message closes with, in its order. A line of another form names none. */
export const parseNeeds = (message: string): ThreadNeed[] =>
  readNeeds(message).map(({ label: _label, ...need }) => need);

const urgency = ({ kinds, noRush }: ThreadNeed) =>
  // The first kind is what the user does first.
  (noRush ? NEED_KINDS.length : 0) + NEED_KINDS.indexOf(kinds[0]!);

const isSame = (a: ThreadNeed, b: ThreadNeed) =>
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
  const needs = readNeeds(messages.at(-1)?.text ?? "");
  const wordless = needs.some(({ what }) => what === "");
  const earlier = wordless
    ? messages.slice(0, -1).flatMap((message) => readNeeds(message.text))
    : [];
  const wordsFor = (need: SaidNeed) => {
    const said = earlier.filter(
      (other) =>
        other.what !== "" &&
        other.kinds.join() === need.kinds.join() &&
        (need.label !== null ? other.label === need.label : isSame(other, need)),
    );
    const words = new Set(said.map(({ what }) => what));
    // A label names one need, so what was said last about it holds.
    return need.label !== null || words.size === 1 ? (said.at(-1)?.what ?? "") : "";
  };
  return needs
    .map(({ label, ...need }) => ({
      ...need,
      what: need.what || wordsFor({ ...need, label }),
    }))
    .sort((a, b) => urgency(a) - urgency(b));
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
      typeof need.what === "string",
  );
  return needs.length === value.length ? needs : undefined;
}
