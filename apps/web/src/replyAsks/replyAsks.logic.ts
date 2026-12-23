// Custom (tkstang/reply-asks): Cursor (Grok Build) threads can't raise a T3 question, so one that
// waits on Thomas looks finished. These rules read its last reply and say whether it asks him.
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
const LINE_START = String.raw`^[ \t>*_#\d.-]*`;
// A status line or heading: "**Needs you:** …", "Needs your go-ahead on:", "## Waiting on Thomas".
const STATUS_LINE = new RegExp(
  `${LINE_START}(?:needs you(?:r [a-z-]+)?|waiting (?:on|for) (?:you|thomas))\\b(.*)$`,
  "gim",
);
const NOTHING = /^(?:nothing|none|no action|n\/?a)\b|^[-—–.]*$/i;
const OPTION_LINE = new RegExp(`${LINE_START}\\(?([A-D])[*_]*(?:[):.]| \\()`, "gm");
const ASKS_ANYWHERE = [
  /\breply (?:with\b|["“`])/i,
  /\bwhich (?:option|one|approach)s? (?:do|would|should) you\b/i,
  /\bonce you(?:'ve|’ve)? (?:confirm|approve|decide|choose|pick|answer)/i,
  new RegExp(`${LINE_START}D[1-9]\\b[^\\n]*\\?`, "m"),
];
// Offers and approvals count only where a reply closes; earlier ones are usually rhetorical.
const ASKS_AT_THE_END = [
  /\b(?:want me to|should i|shall i|do you want)\b[^\n?]*\?/i,
  /\b(?:can|could|will|would|do) you (?:please )?(?:approve|confirm|merge|authori[sz]e)\b[^\n?]*\?/i,
];

/** Whether a finished reply leaves something only the user can answer. */
export function replyAsksUser(reply: string): boolean {
  const text = reply
    .slice(-TAIL_LENGTH)
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .replace(/^[ \t]*>.*$/gm, "");

  let sawStatus = false;
  for (const match of text.matchAll(STATUS_LINE)) {
    // Under a heading, the value is the next line with text.
    const inline = bareText(match[1] ?? "");
    const value = inline || bareText(text.slice(match.index + match[0].length).trimStart());
    if (!NOTHING.test(value)) return true;
    sawStatus = true;
  }
  // "Needs you: nothing" settles it, whatever optional follow-ups the reply also offers.
  if (sawStatus) return false;

  if (ASKS_ANYWHERE.some((pattern) => pattern.test(text))) return true;
  const options = new Set(Array.from(text.matchAll(OPTION_LINE), (match) => match[1]));
  if (options.size > 1 && /\brecommend/i.test(text)) return true;
  const closing = text
    .trim()
    .split(/\n\s*\n/)
    .slice(-2)
    .join("\n");
  return ASKS_AT_THE_END.some((pattern) => pattern.test(closing));
}

function bareText(value: string): string {
  return (value.split("\n", 1)[0] ?? "").replace(/^[\s:*_#—–-]+/, "").trim();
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

/** Whether `record` still describes the thread's latest reply. */
export function isCurrentRecord(
  thread: Pick<EnvironmentThreadShell, "latestRun">,
  record: ReplyAskRecord | undefined,
): record is ReplyAskRecord {
  return thread.latestRun?.status === "completed" && record?.runId === thread.latestRun.runId;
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
