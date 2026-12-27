// Custom (tkstang/needs-kinds): what a finished reply needs from the user, how long that takes and
// which need comes first. Agents end such a reply with two lines per need:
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

const NEEDS_LINE = /^[^\p{L}]*needs you[ \t*_]*:[ \t*_]*(.+)$/iu;
// A time in the agent's own words says too little to sort by, and is no description either.
const OTHER_TIME = /^[^·]{0,30}\b(?:seconds?|minutes?|mins?|hours?|days?)$/i;
// It has no kind or time of its own, and reading the page is what comes first.
const ON_A_PAGE = /^answer on the page\b/i;

/** What to do, without the label and the reply to send, which the thread itself has. */
function bareWhat(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s*\((?:reply|say|answer)\b[^()]*\)[.*_\s]*$/i, "")
    .replace(/^D\d+\b[\s,:.·–—-]*/, "")
    .replace(/^[*_`\s]+|[*_`\s]+$/g, "");
}

/** The needs a message's lines name, in its order. A line of another form names none. */
export function parseNeeds(message: string): ThreadNeed[] {
  const lines = message.replace(/```[\s\S]*?(?:```|$)/g, "").split("\n");
  return lines.flatMap((text, at): ThreadNeed[] => {
    const line = NEEDS_LINE.exec(text)?.[1];
    if (line === undefined) return [];
    if (ON_A_PAGE.test(line)) {
      return [
        { kinds: ["review", "decide"], time: null, noRush: false, what: "Answer on the page" },
      ];
    }
    const [first = "", ...rest] = line.split("·").map((part) => part.replace(/[*_`]/g, "").trim());
    const kinds = first.split("+").map((kind) => kind.trim().toLowerCase());
    if (!kinds.every(isKind)) return [];
    const said = rest[0]?.toLowerCase();
    const time = isTime(said) ? said : null;
    if (time !== null || OTHER_TIME.test(said ?? "")) rest.shift();
    const noRush = /^no rush\b/i.test(rest[0] ?? "");
    if (noRush) rest.shift();
    const below = lines[at + 1] ?? "";
    const what = rest.length > 0 ? rest.join(" · ") : NEEDS_LINE.test(below) ? "" : below;
    return [{ kinds, time, noRush, what: bareWhat(what) }];
  });
}

const urgency = ({ kinds, noRush }: ThreadNeed) =>
  // The first kind is what the user does first.
  (noRush ? NEED_KINDS.length : 0) + NEED_KINDS.indexOf(kinds[0]!);

const isSame = (a: ThreadNeed, b: ThreadNeed) =>
  a.time === b.time && a.noRush === b.noRush && a.kinds.join() === b.kinds.join();

/**
 * The needs of a finished run, most urgent first. Its last message decides which there are. A stop
 * check can make an agent repeat its lines there in short, so the words come from the fullest one.
 */
export function needsOfRun(
  projection: Pick<OrchestrationV2ThreadProjection, "messages">,
  runId: string,
): readonly ThreadNeed[] {
  const messages = projection.messages.filter(
    (message) => message.role === "assistant" && message.runId === runId && !message.streaming,
  );
  const needs = parseNeeds(messages.at(-1)?.text ?? "");
  if (needs.length === 0) return needs;
  const earlier = messages.slice(0, -1).map((message) => parseNeeds(message.text));
  return needs
    .map((need, index) => {
      const place = needs.slice(0, index).filter((other) => isSame(other, need)).length;
      const words = earlier.flatMap(
        (said) => said.filter((other) => isSame(other, need))[place] ?? [],
      );
      const what = words.reduce(
        (longest, { what }) => (what.length > longest.length ? what : longest),
        need.what,
      );
      return { ...need, what };
    })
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
