// Custom (tkstang/reply-asks): a thread that asks in prose, not with a question card, looks
// finished. These rules read its last reply and say whether it is blocked on Thomas.
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { threadLinkCandidates } from "@t3tools/shared/threadLinks";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";

import * as DateTime from "effect/DateTime";

import { isReplyInText } from "../answerNotes.ts";
import { readListedNeeds, relatedQuestionThreads, type QuestionSources } from "./listedNeeds.ts";
import {
  markOpenQuestions,
  type OpenQuestion,
  type QuestionGroups,
  type QuestionList,
} from "./openQuestions.logic.ts";
import { needsInReportOrder, needUrgency } from "./replyNeeds.logic.ts";
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";

/** What one finished run's last reply said. A newer run makes the record stale. */
export interface ReplyAskRecord {
  readonly runId: string;
  readonly asks: boolean;
  /** What it asks for, most urgent first, when its closing lines say. */
  readonly needs?: readonly ThreadNeed[] | undefined;
  /** Candidate keys per closing need. An empty group keeps the lead's own need open. */
  readonly listed?: readonly (readonly string[])[] | undefined;
  /** Absent in older records, whose targets can stand in another order than their needs. */
  readonly paired?: true;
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
  owner?: ScopedThreadRef,
): ReplyAskRecord | undefined {
  const run = projection.runs.find((candidate) => candidate.id === runId);
  // A held, steered or compacting run can come after it. The caller compares with the shell's run.
  if (run?.status !== "completed" || !run.completedAt) return undefined;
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
  return replyAskFromText(projection, runId, text, owner);
}

export function replyAskFromText(
  projection: ReplyAskProjection,
  runId: string,
  text: string,
  owner?: ScopedThreadRef,
): ReplyAskRecord {
  const asks = runAsksUser(projection, runId, text);
  const said = asks ? needsInReportOrder(projection, runId) : [];
  if (!said.length) return { runId, asks };
  const order = said.map((_, i) => i).sort((a, b) => needUrgency(said[a]!) - needUrgency(said[b]!));
  const needs = order.map((i) => said[i]!);
  const listed = owner && readListedNeeds(text, owner);
  // The card reads only the last block. An earlier group or a bare heading can still need an answer.
  return listed &&
    !listed.others.length &&
    listed.targets.length === needs.length &&
    (text.match(/^[^\p{L}>\r\n]*needs you[ \t*_]*:/gimu)?.length ?? 0) === needs.length &&
    !listed.hasListedContinuation &&
    !replyAsksUser(listed.after)
    ? { runId, asks, needs, paired: true, listed: order.map((i) => listed.targets[i]!) }
    : { runId, asks, needs, paired: true };
}

/** Never recover a partial list: losing even one destination could hide its unanswered request. */
export function decodeListedNeeds(
  value: unknown,
  owner: string,
  count: number,
): ReplyAskRecord["listed"] {
  if (!Array.isArray(value) || !count || value.length !== count) return undefined;
  for (const keys of value) {
    if (Array.isArray(keys) && !keys.length) continue;
    if (!Array.isArray(keys) || typeof keys[0] !== "string" || keys.includes(owner))
      return undefined;
    try {
      const written = parseScopedThreadKey(keys[0]);
      if (!written) return undefined;
      const expected = threadLinkCandidates(written, written.environmentId);
      if (
        keys.length !== expected.length ||
        expected.some((ref, i) => scopedThreadKey(ref) !== keys[i])
      )
        return undefined;
    } catch {
      // An invalid branded ID must not take other saved replies down with it.
      return undefined;
    }
  }
  return value.some((keys) => keys.length) ? value : undefined;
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

type UnreadTarget = (key: string, thread: EnvironmentThreadShell) => void;
type RemainingReport = (
  thread: EnvironmentThreadShell,
  record: ReplyAskRecord,
) => ReplyAskRecord | undefined;
const indexes = new WeakMap<
  readonly EnvironmentThreadShell[],
  ReadonlyMap<string, EnvironmentThreadShell>
>();

/** The rows and lists share an index, built only when a report actually needs it. */
export function remainingReports(
  threads: readonly EnvironmentThreadShell[],
  records:
    | ReplyAskRecords
    | ((key: string, thread: EnvironmentThreadShell) => ReplyAskRecord | undefined),
  { byThread, allByThread }: QuestionGroups,
  onUnread?: UnreadTarget,
  sources?: QuestionSources,
  fresh = true,
): RemainingReport {
  const known = new Map<EnvironmentThreadShell, ReplyAskRecord | undefined>();
  const remaining: RemainingReport = (thread, record) => {
    const at = thread.latestRun?.completedAt;
    if (!record.listed?.length) return record;
    if (known.has(thread)) return known.get(thread);
    // A cycle can't prove that either report has been answered.
    known.set(thread, record);
    let index = indexes.get(threads);
    if (!index) {
      index = new Map(threads.map((item) => [`${item.environmentId}:${item.id}`, item]));
      indexes.set(threads, index);
    }
    // Saved reports keep the original links. Moving a thread can change who may answer it here.
    const related =
      sources &&
      relatedQuestionThreads(`${thread.environmentId}:${thread.id}`, record.listed.flat(), sources);
    const end = Date.parse(at ?? "");
    const hidden = new Set<number>();
    const handledTarget = (keys: readonly string[], i: number) => {
      // The panel looks for open questions as written, then under the decoded ID.
      const key =
        keys.find((candidate) => byThread.has(candidate)) ??
        keys.find((candidate) => index.has(candidate));
      if (!key) return false;
      const target = index.get(key);
      if (!target) return false;
      // Space membership is known even while the question reader is stale or incomplete.
      if (target.needsHeld || (!byThread.has(key) && (allByThread.has(key) || target.heldKinds))) {
        hidden.add(i);
        return true;
      }
      if (!at || !fresh || (related && !related.has(key))) return false;
      if (target.archivedAt != null || target.settledOverride === "settled") return true;
      if (
        byThread.has(key) ||
        target.hasPendingUserInput ||
        target.hasPendingApprovals ||
        (target.pendingGuestMessageCount ?? 0) > 0 ||
        target.pendingSubagentRequest != null ||
        !target.latestUserAuthoredMessageAt ||
        !(Date.parse(target.latestUserAuthoredMessageAt) > end)
      )
        return false;
      if (allByThread.has(key)) return true;
      const next = typeof records === "function" ? records(key, target) : records[key];
      if (needsReplyRead(target, next)) {
        onUnread?.(key, target);
        return false;
      }
      return (
        !isCurrentRecord(target, next) ||
        !next.asks ||
        next.dismissed === true ||
        remaining(target, next) === undefined
      );
    };
    const handled = record.listed.map(handledTarget).every(Boolean);
    const visible = handled
      ? undefined
      : hidden.size === 0 || (!record.paired && record.listed.length > 1)
        ? record
        : {
            ...record,
            needs: record.needs?.filter((_, i) => !hidden.has(i)),
            listed: record.listed.filter((_, i) => !hidden.has(i)),
          };
    known.set(thread, visible);
    return visible;
  };
  return remaining;
}

const quiet = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();
// custom: even a snoozed question takes the place of its reply text (tkstang/needs-you-snooze)
export function markThread(
  thread: EnvironmentThreadShell,
  record: ReplyAskRecord | undefined,
  all: readonly OpenQuestion[] | undefined,
  open: readonly OpenQuestion[] | undefined,
  inPlace = false,
  remaining?: RemainingReport,
) {
  if (all?.length) {
    if (open?.length) return markOpenQuestions(thread, open);
    // A later run may have its own unread result even with an older question still snoozed.
    const started = thread.latestRun?.startedAt ?? thread.latestRun?.requestedAt;
    if (started && all.every((q) => Date.parse(q.askedAt) < Date.parse(started))) return thread;
    const marked = quiet.get(thread) ?? { ...thread, quietQuestions: true as const };
    quiet.set(thread, marked);
    return marked;
  }
  if (thread.heldKinds?.reply) return thread;
  if (record?.listed && isCurrentRecord(thread, record) && remaining)
    return markReplyAsk(thread, remaining(thread, record), inPlace);
  return markReplyAsk(thread, record, inPlace);
}

/** Phone reads live in memory, but a dismissal can outlive the record it came from. */
export function markPhoneThreads(
  threads: readonly EnvironmentThreadShell[],
  {
    records,
    dismissals,
  }: {
    readonly records: ReadonlyMap<string, ReplyAskRecord>;
    readonly dismissals: ReadonlyMap<string, string>;
  },
  questions: QuestionGroups & {
    readonly list: QuestionList | null;
    readonly staleSince: number | null;
    readonly fresh: boolean;
  },
  include: (key: string, record: ReplyAskRecord) => boolean,
  targets = threads,
  onUnread?: UnreadTarget,
) {
  const { byThread, allByThread } = questions;
  const targetRecord = (key: string, thread: EnvironmentThreadShell) => {
    const runId = dismissals.get(key);
    if (runId !== undefined && runId === thread.latestRun?.runId)
      return { runId, asks: true, dismissed: true };
    const record = records.get(key);
    return record?.unread ? undefined : record;
  };
  const remaining =
    questions.fresh && questions.list?.truncated === false && questions.staleSince === null
      ? remainingReports(targets, targetRecord, questions, onUnread)
      : undefined;
  return threads.map((thread) => {
    const key = `${thread.environmentId}:${thread.id}`;
    const saved = records.get(key);
    const record =
      saved && dismissals.get(key) !== saved.runId && include(key, saved) ? saved : undefined;
    return markThread(thread, record, allByThread.get(key), byThread.get(key), false, remaining);
  });
}
