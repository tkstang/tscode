// Custom (tkstang/reply-asks): a thread that asks in prose, not with a question card, looks
// finished. These rules read its last reply and say whether it is blocked on Thomas.
import type { RunId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";

import * as DateTime from "effect/DateTime";

import { isReplyInText } from "../answerNotes.ts";
import { markOpenQuestions, type OpenQuestion } from "./openQuestions.logic.ts";
import { needsOfRun } from "./replyNeeds.logic.ts";
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";

/** What one finished run's last reply said. A newer run makes the record stale. */
export interface ReplyAskRecord {
  readonly runId: string;
  readonly asks: boolean;
  /** What it asks for, most urgent first, when its closing lines say. */
  readonly needs?: readonly ThreadNeed[] | undefined;
  /** From before needs were kept. It is read again if it is ever to show. */
  readonly unread?: boolean;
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
  `${LINE_START}(?:needs (your?)|(?:waiting|blocked) (?:on|for) (?:(your?)|thomas)|` +
    String.raw`(?:what i need|needed) from you|decisions? needed|your call)\b(.*)$`,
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
    // Hermes preserves positional captures in matchAll but can drop named groups.
    const [, needs, on, value = ""] = match;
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

/**
 * What became of the run's last question, unless the user has written since. "lost": Switchboard
 * cancelled it to deliver another agent's message, and it wasn't asked again. "set-aside": the user
 * closed it here to reply in text. See the maintainer page for how T3's records tell them apart.
 */
export function closedQuestion(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "runtimeRequests">,
  runId: string,
): "lost" | "set-aside" | null {
  const run = projection.runs.find((candidate) => candidate.id === runId);
  const startedAt = run?.startedAt;
  if (run?.status !== "completed" || !startedAt) return null;
  const last = projection.runtimeRequests
    .filter(
      (request) =>
        request.kind === "user_input" &&
        DateTime.isGreaterThanOrEqualTo(request.createdAt, startedAt),
    )
    .sort((a, b) => DateTime.Order(a.createdAt, b.createdAt))
    .at(-1);
  const closedAt = last?.resolvedAt;
  if (last?.responseCapability.type !== "live" || last.status !== "resolved" || !closedAt) {
    return null;
  }
  const replied = projection.messages.some(
    (message) =>
      message.runId === runId &&
      message.role === "user" &&
      message.createdBy === "user" &&
      // Another agent's message, and what T3 records itself, such as feedback on an approval.
      message.creationSource !== "mcp" &&
      message.creationSource !== "server" &&
      DateTime.isGreaterThan(message.createdAt, closedAt),
  );
  if (replied) return null;
  if (isReplyInText(last.answers)) return "set-aside";
  return last.decision === "cancel" && last.answers === undefined ? "lost" : null;
}

/** Whether a finished run waits on the user, from its last question, or else its reply's wording. */
export function runAsksUser(
  projection: Parameters<typeof closedQuestion>[0],
  runId: string,
  reply: string,
): boolean {
  const closed = closedQuestion(projection, runId);
  return closed === null ? replyAsksUser(reply) : closed === "lost";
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
> & { readonly source?: Pick<EnvironmentThreadShell["source"], "latestRunQuiet"> };

/** A finished thread of the user's own whose latest reply hasn't been read yet. */
export function needsReplyRead(thread: RepliedThread, record: ReplyAskRecord | undefined): boolean {
  return (
    thread.latestRun?.status === "completed" &&
    // A scheduled run that had nothing to say has no reply.
    thread.source?.latestRunQuiet !== true &&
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

/** A real request always takes precedence over an inference from wording. */
export function canMarkReplyAsk(thread: MarkableThread): boolean {
  return (
    thread.latestRun?.status === "completed" &&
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

export function isCurrentRecord(
  thread: MarkableThread,
  record: ReplyAskRecord | undefined,
): record is ReplyAskRecord {
  return (
    record !== undefined && record.runId === thread.latestRun?.runId && canMarkReplyAsk(thread)
  );
}

type ReplyAskProjection = Pick<
  OrchestrationV2ThreadProjection,
  "runs" | "messages" | "plans" | "runtimeRequests"
>;

/** A bounded read with no final reply for the expected run is inconclusive. */
export function replyAskFromProjection(
  projection: ReplyAskProjection,
  runId: RunId,
): ReplyAskRecord | undefined {
  const run = projection.runs.find((candidate) => candidate.id === runId);
  if (
    run?.status !== "completed" ||
    !run.completedAt ||
    projection.runs.some((candidate) => candidate.ordinal > run.ordinal)
  ) {
    return undefined;
  }
  if (closedQuestion(projection, runId) === "lost") return { runId, asks: true };
  const proposesPlan = projection.plans.some(
    (plan) => plan.runId === runId && plan.kind === "proposed_plan" && plan.status === "active",
  );
  if (proposesPlan) return { runId, asks: false };

  const text = projection.messages
    .findLast(
      (message) => message.role === "assistant" && message.runId === runId && !message.streaming,
    )
    ?.text.trim();
  if (!text) return undefined;
  const asks = runAsksUser(projection, runId, text);
  const needs = asks ? needsOfRun(projection, runId) : [];
  return { runId, asks, ...(needs.length > 0 ? { needs } : {}) };
}

const sameNeeds = (a: readonly ThreadNeed[] = [], b: readonly ThreadNeed[] = []) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

const markedThreads = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();

/**
 * The thread with `replyAsks` set while its latest reply waits on the user. `inPlace` keeps it out
 * of Needs you.
 */
export function markReplyAsk(
  thread: EnvironmentThreadShell,
  record: ReplyAskRecord | undefined,
  inPlace = false,
): EnvironmentThreadShell {
  if (!isCurrentRecord(thread, record) || !record.asks || record.dismissed) return thread;
  // In place it lifts nothing, so a session that failed since then still says so.
  if (inPlace && thread.runtime?.status === "failed") return thread;
  // One copy per shell, so memoized rows and sorted lists keep their identity.
  let marked = markedThreads.get(thread);
  if (
    marked === undefined ||
    (marked.replyAsksInPlace === true) !== inPlace ||
    !sameNeeds(marked.replyNeeds, record.needs)
  ) {
    const { needs } = record;
    marked = {
      ...thread,
      replyAsks: true,
      ...(inPlace ? { replyAsksInPlace: true } : {}),
      ...(needs?.length ? { replyNeeds: needs } : {}),
    };
    markedThreads.set(thread, marked);
  }
  return marked;
}

// custom: even a snoozed question takes the place of its reply text (tkstang/needs-you-snooze)
export function markThread(
  thread: EnvironmentThreadShell,
  record: ReplyAskRecord | undefined,
  hasQuestions: boolean,
  open: readonly OpenQuestion[] | undefined,
  inPlace = false,
) {
  return hasQuestions ? markOpenQuestions(thread, open) : markReplyAsk(thread, record, inPlace);
}
