// Custom (tkstang/reply-asks): a thread that asks in prose, not with a question card, looks
// finished. These rules read its last reply and say whether it is blocked on Thomas.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThreadLineage } from "@t3tools/contracts";

/** What one finished run's last reply said. A newer run makes the record stale. */
export interface ReplyAskRecord {
  readonly runId: string;
  readonly asks: boolean;
  /** Thomas said this reply isn't waiting on him. */
  readonly dismissed?: boolean;
}

export type ReplyAskRecords = Readonly<Record<string, ReplyAskRecord>>;

// Asks sit at the end of a reply.
const TAIL_LENGTH = 32_000;
// Bullets, numbers, checkboxes, emoji, table bars and quote marks before a line's first word.
const LINE_START = String.raw`^[^\p{L}\n]*`;
const LINE_END = String.raw`[ \t*_)"”]*$`;
// A status line or heading: "**Needs you:** …", "Waiting on your approval", "## Waiting on Thomas".
const STATUS_LINE = new RegExp(
  `${LINE_START}(?:needs (?<needs>your?)|(?:waiting|blocked) (?:on|for) (?:(?<on>your?)|thomas)|` +
    String.raw`(?:what i need|needed) from you|decisions? needed|your call)\b(?<value>.*)$`,
  "gimu",
);
// "Nothing merges until you approve" and "No rush, but pick one" are asks. "Nothing required" isn't.
const NOTHING =
  /^(?:(?:nothing|none|no (?:action|decisions?|input)|n\/?a)\b(?!.*\b(?:until|unless) you\b)|(?:no|not (?:right )?now)[ \t*_`.!]*$|[-—–.]*$)/i;
const OPTION_LINE = new RegExp(`${LINE_START}([A-D])[*_]*(?:[):.]| \\()`, "gmu");
const OFFER = String.raw`\b(?:want me to|would you like|do you want|should (?:i|we)|shall (?:i|we)|which (?:option|one|approach)s?|(?:can|could|will|would) you)\b[^\n?]*\?`;
const ASKS = [
  /\breply (?:with\b|["“`])/i,
  /(?:^|[.!?,;:(—–-]\s*|\b(?:just|or|and|then) )say ["“`]/im,
  /\bplease (?:confirm|approve|decide|choose|pick|answer|advise)\b/i,
  // Not "let me know if you want…", the usual sign-off of a finished reply.
  /\blet me know (?:which|whether|what|how (?:you|to)|when you(?:'re|’re| are) ready)\b/i,
  /\bi(?:'ll|’ll)? need your?\b/i,
  /\bonce you(?:'ve|’ve)? (?:confirm|approve|decide|choose|pick|answer)/i,
  /(?<!(?:\b(?:nothing|none|not?|no longer)|n['’]t)(?: \w+){0,2} )\b(?:waiting|blocked) (?:on|for) (?:your?|thomas)\b/i,
  new RegExp(`${LINE_START}D[1-9]\\b[^\\n]*\\?`, "mu"),
  // Early in a reply, a question the agent goes on to answer on the same line isn't an ask.
  new RegExp(OFFER + LINE_END, "im"),
];
const CLOSING_OFFER = new RegExp(OFFER, "i");
const CLOSING_QUESTION = new RegExp(String.raw`^(?![ \t]*#)[^\n]*\?${LINE_END}`, "m");

/** Whether a finished reply leaves something only the user can answer. */
export function replyAsksUser(reply: string): boolean {
  const text = reply.replace(/```[\s\S]*?(?:```|$)/g, "").slice(-TAIL_LENGTH);

  let sawStatus = false;
  for (const match of text.matchAll(STATUS_LINE)) {
    const { needs, on, value = "" } = match.groups ?? {};
    let status = bareText(value);
    // "Waiting on your approval" says it all; under a heading, the next line with text does.
    if (/^[.\s]*$/.test(status)) {
      if ((needs ?? on)?.toLowerCase() === "your") return true;
      status = bareText(text.slice(match.index + match[0].length).trimStart());
    }
    // "Needs your input: none" puts its value after a second colon.
    const detail = bareText(status.slice(status.indexOf(":") + 1));
    if (!NOTHING.test(status) && (detail === "" || !NOTHING.test(detail))) return true;
    sawStatus = true;
  }
  // "Needs you: nothing" settles it, whatever optional follow-ups the reply also offers.
  if (sawStatus) return false;

  // Past the status lines, a quote is someone else's words.
  const own = text.replace(/^[ \t]*>.*$/gm, "");
  if (ASKS.some((pattern) => pattern.test(own))) return true;
  const options = new Set(Array.from(own.matchAll(OPTION_LINE), (match) => match[1]));
  if (options.size > 1 && /\brecommend/i.test(own)) return true;
  const paragraphs = own.trim().split(/\n\s*\n/);
  return (
    CLOSING_OFFER.test(paragraphs.slice(-2).join("\n")) ||
    CLOSING_QUESTION.test(paragraphs.slice(-3).join("\n"))
  );
}

function bareText(value: string): string {
  return (value.split("\n", 1)[0] ?? "").replace(/^[\s:*_#`>|—–-]+/, "").trim();
}

type RepliedThread = Pick<
  EnvironmentThreadShell,
  | "archivedAt"
  | "delegatedFrom"
  | "hasPendingUserInput"
  | "latestRun"
  | "lineage"
  | "runtime"
  | "settledOverride"
>;

/** A finished thread of the user's own whose latest reply hasn't been read yet. */
export function needsReplyRead(thread: RepliedThread, record: ReplyAskRecord | undefined): boolean {
  return (
    thread.latestRun?.status === "completed" &&
    record?.runId !== thread.latestRun.runId &&
    thread.runtime?.activeRunId == null &&
    !thread.hasPendingUserInput &&
    thread.archivedAt === null &&
    thread.settledOverride !== "settled" &&
    // These answer to the agent that started them.
    isListedThreadLineage(thread.lineage) &&
    thread.delegatedFrom == null
  );
}

type MarkableThread = Pick<
  EnvironmentThreadShell,
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "latestRun"
  | "pendingGuestMessageCount"
  | "pendingSubagentRequest"
  | "remoteWorking"
  | "runtime"
  | "settledOverride"
>;

/**
 * Whether `record` is about the thread's latest reply and that reply is where the thread stands. The
 * wording is a guess, so what T3 knows for certain wins: settled, still at work, or a real
 * request waiting, its own, a subagent's or a guest's.
 */
export function isCurrentRecord(
  thread: MarkableThread,
  record: ReplyAskRecord | undefined,
): record is ReplyAskRecord {
  return (
    thread.latestRun?.status === "completed" &&
    record?.runId === thread.latestRun.runId &&
    thread.settledOverride !== "settled" &&
    // Idle is a finished run parked on work it still waits for.
    thread.runtime?.status !== "idle" &&
    !thread.remoteWorking &&
    !thread.hasPendingApprovals &&
    !thread.hasPendingUserInput &&
    thread.pendingSubagentRequest == null &&
    (thread.pendingGuestMessageCount ?? 0) === 0
  );
}

const markedThreads = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();

/** The thread with `replyAsks` set while its latest reply waits on the user. */
export function markReplyAsk(
  thread: EnvironmentThreadShell,
  record: ReplyAskRecord | undefined,
): EnvironmentThreadShell {
  if (!isCurrentRecord(thread, record) || !record.asks || record.dismissed) return thread;
  // One copy per shell, so memoized rows and sorted lists keep their identity.
  let marked = markedThreads.get(thread);
  if (marked === undefined) {
    marked = { ...thread, replyAsks: true };
    markedThreads.set(thread, marked);
  }
  return marked;
}
