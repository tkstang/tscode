// Custom (tkstang/voice): voice's read tools, ported from Switchboard src/core/voice/tools.ts at
// 782442c onto the page's reads. See fork/features/voice.md.
import type { ThreadNeed } from "@t3tools/client-runtime/state/models";

import { isOnlyNeeds, needUrgency } from "../mobileSpaces/replyNeeds.logic.ts";
import {
  FIELDS,
  excerptBudget,
  excerpts,
  field,
  questionView,
  threadView,
  type ExcerptView,
  type QuestionView,
  type ThreadView,
} from "./fields.logic.ts";
import type { HandleTable } from "./handles.logic.ts";
import { redactClip } from "./redact.logic.ts";
import {
  NEEDS_YOU,
  machineConnected,
  questionSignature,
  threadItemKey,
  type VoiceMachine,
  type VoiceMessage,
  type VoiceOpenThread,
  type VoiceReads,
  type VoiceThreadItem,
  type VoiceThreadKind,
  type VoiceThreadState,
} from "./voiceReads.logic.ts";

/** Closed tool error codes; the model is told the code, never a message. */
export type VoiceToolErrorCode = "input-invalid" | "thread-missing" | "thread-not-found";

export interface VoiceToolError {
  readonly error: VoiceToolErrorCode;
}

export function isToolError(value: unknown): value is VoiceToolError {
  return typeof value === "object" && value !== null && "error" in value;
}

export type Coverage = "full" | "partial" | "none";

/**
 * The connected environments, and a sentence naming each one that couldn't be read, or nothing
 * when every environment that should be on was read. Labels are free text, so redacted.
 */
/** Spoken when `items` leaves out every thread that doesn't need Thomas. */
export const LIMITED_SENTENCE =
  "Only threads that need him could be listed, because what he hides isn't known yet. Others may be running or finished.";

const UNREAD_SENTENCE =
  "Some finished threads' replies haven't been checked yet, so one of those may need something too.";

export function machineCoverage(machines: readonly VoiceMachine[]): {
  readonly coverage: Coverage;
  readonly sentence?: string;
} {
  const missed = machines.filter((machine) => !machine.connected && !machine.expectedOffline);
  if (missed.length === 0) return { coverage: "full" };
  const anyRead = machines.some((machine) => machine.connected);
  const names = missed.map((machine) => field("machine", machine.label));
  return {
    coverage: anyRead ? "partial" : "none",
    sentence: `${anyRead ? "Coverage is partial" : "Nothing could be read"}: couldn't reach ${names.join(", ")}.`,
  };
}

export const ATTENTION_DEFAULT_LIMIT = 10;
export const ATTENTION_MAX_LIMIT = 20;

export interface AttentionResult {
  /**
   * Needs-you threads, then ones that say what they need, then failed or usage-limited ones,
   * together at most `limit`.
   */
  readonly needsYou: readonly AskedThreadView[];
  /** Left out when there are none. */
  readonly statedNeeds?: readonly StatedNeedsView[];
  /** Not called `blocked`: voice then said nothing was, while threads waited on him. */
  readonly failedOrLimited: readonly ThreadView[];
  readonly counts: {
    readonly needsYou: number;
    readonly statedNeeds: number;
    readonly failedOrLimited: number;
    /** This and `working` without those in `statedNeeds`. */
    readonly finished: number;
    readonly working: number;
  };
  /** Left out when full: voice read it out, though told not to. */
  readonly coverage?: Exclude<Coverage, "full">;
  /** Present unless coverage is full: speak it. */
  readonly coverageSentence?: string;
}

const RANK: Record<VoiceThreadKind, number> = {
  approval: 0,
  input: 0,
  request: 1,
  failed: 2,
  limited: 3,
  finished: 4,
  working: 5,
  quiet: 6,
};

const bySince = (a: VoiceThreadItem, b: VoiceThreadItem) =>
  RANK[a.kind] - RANK[b.kind] || (a.since ?? a.updatedAt).localeCompare(b.since ?? b.updatedAt);

/** A thread with the subagents or side chats whose requests it carries, each by its own handle. */
interface AskedThreadView extends ThreadView {
  readonly askedBy?: readonly ThreadView[];
  /** How many more ask than `askedBy` names. */
  readonly askedByMore?: number;
}

const ASKED_BY_MAX = 5;

/** `reachable` is read at most once, however many threads carry requests. */
function askedThreadViews(reads: Pick<VoiceReads, "reachable">, handles: HandleTable) {
  let byKey: ReadonlyMap<string, VoiceThreadItem> | undefined;
  return (item: VoiceThreadItem): AskedThreadView => {
    const view = threadView(item, handles);
    if (item.askedBy === undefined) return view;
    byKey ??= new Map(reads.reachable().map((each) => [each.key, each]));
    const asking = item.askedBy.flatMap((key) => byKey?.get(key) ?? []);
    if (asking.length === 0) return view;
    return {
      ...view,
      askedBy: asking.slice(0, ASKED_BY_MAX).map((each) => threadView(each, handles)),
      ...(asking.length > ASKED_BY_MAX ? { askedByMore: asking.length - ASKED_BY_MAX } : {}),
    };
  };
}

/** A thread with what its last reply says it needs, or what it asked and left open. */
interface StatedNeedsView extends ThreadView {
  readonly needs: readonly {
    readonly kinds: ThreadNeed["kinds"];
    readonly time?: string;
    readonly noRush?: true;
    readonly what?: string;
  }[];
  readonly needsMore?: number;
}

function statedNeedsView(
  item: VoiceThreadItem,
  needs: readonly ThreadNeed[],
  asking: boolean,
  handles: HandleTable,
): StatedNeedsView {
  const max = FIELDS.need.perThread;
  return {
    ...threadView(item, handles),
    // One he has looked at is quiet by itself. One with a question left open may have failed.
    ...(item.kind === "quiet" && !asking ? { status: "finished" as const } : {}),
    needs: needs.slice(0, max).map(({ kinds, time, noRush, what }) => ({
      kinds,
      ...(time === null ? {} : { time }),
      ...(noRush ? { noRush } : {}),
      ...(what === "" ? {} : { what: field("need", what) }),
    })),
    ...(needs.length > max ? { needsMore: needs.length - max } : {}),
  };
}

/** What `statedNeeds` last said, in the handle table's record of thread text already given. */
const STATED_NEEDS_KEY = "get_attention";

export function getAttention(
  input: unknown,
  reads: Pick<VoiceReads, "items" | "reachable" | "machines" | "limited" | "replies">,
  handles: HandleTable,
): AttentionResult | VoiceToolError {
  const args = objectArgs(input, ["limit"]);
  const limit = optionalInteger(args?.limit, 1, ATTENTION_MAX_LIMIT, ATTENTION_DEFAULT_LIMIT);
  if (args === undefined || limit === undefined) return { error: "input-invalid" };
  const listed = reads.items();
  // As in the Inbox: a subagent's request shows on the thread it works for, not as its own.
  const items = listed.filter((item) => item.inside !== true);
  const needsYou = items.filter((item) => NEEDS_YOU.has(item.kind)).sort(bySince);
  const replies = reads.replies?.();
  const asks = (item: VoiceThreadItem) => replies?.asking.has(item.key) === true;
  const stated = listed
    .flatMap((item) => {
      const needs = replies?.needs.get(item.key);
      // No other thread carries a question left open, so one inside another shows it itself.
      const stands = asks(item)
        ? !NEEDS_YOU.has(item.kind)
        : item.inside !== true && (item.kind === "finished" || item.kind === "quiet");
      return stands && needs?.length ? [{ item, needs }] : [];
    })
    .sort((a, b) => needUrgency(a.needs[0]!) - needUrgency(b.needs[0]!) || bySince(a.item, b.item));
  const others = items.filter((item) => !stated.some((each) => each.item === item));
  const stopped = others
    .filter((item) => item.kind === "failed" || item.kind === "limited")
    .sort(bySince);
  const shown = needsYou.slice(0, limit);
  const shownStated = stated.slice(0, limit - shown.length);
  const view = askedThreadViews(reads, handles);
  const machines = machineCoverage(reads.machines());
  const limited = reads.limited?.() === true;
  const unread = [...(replies?.unreadOn ?? [])].some((id) =>
    machineConnected(reads.machines(), id),
  );
  const questionsStale = replies?.questionsStale;
  const coverage =
    (limited || unread || questionsStale) && machines.coverage === "full"
      ? "partial"
      : machines.coverage;
  const sentence =
    [
      machines.sentence,
      limited && LIMITED_SENTENCE,
      unread && UNREAD_SENTENCE,
      questionsStale && "Open questions may be missing.",
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const needsYouShown = shown.map(view);
  const statedNeeds = shownStated.map(({ item, needs }) =>
    statedNeedsView(item, needs, asks(item), handles),
  );
  const result: AttentionResult = {
    needsYou: needsYouShown,
    ...(statedNeeds.length === 0 ? {} : { statedNeeds }),
    failedOrLimited: stopped.slice(0, limit - shown.length - shownStated.length).map(view),
    counts: {
      needsYou: needsYou.length,
      statedNeeds: stated.length,
      failedOrLimited: stopped.length,
      finished: others.filter((item) => item.kind === "finished").length,
      working: others.filter((item) => item.kind === "working").length,
    },
    ...(coverage === "full" ? {} : { coverage }),
    ...(sentence === undefined ? {} : { coverageSentence: sentence }),
  };
  if (shownStated.length > 0)
    handles.statusGiven(STATED_NEEDS_KEY, result, {
      all: JSON.stringify(shownStated.map(({ item, needs }) => [item.key, needs])),
    });
  return result;
}

export const FIND_MAX_CANDIDATES = 5;
const DESCRIPTION_LIMIT = 200;
/** A message-text match ranks below any title, project or machine word. */
const SEARCH_HIT_SCORE = 0.5;

export interface FindThreadsResult {
  /** Best first: word overlap, then a message match, then attention, then recency. */
  readonly candidates: readonly ThreadView[];
  /** More than one candidate shares the best score: ask which. */
  readonly ambiguous: boolean;
  /** Environments whose messages couldn't be searched. */
  readonly coverageSentence?: string;
}

const STOP_WORDS: ReadonlySet<string> = new Set([
  "a",
  "about",
  "an",
  "and",
  "for",
  "in",
  "is",
  "it",
  "of",
  "on",
  "one",
  "session",
  "status",
  "the",
  "thread",
  "to",
  "what",
  "whats",
  "with",
]);

export async function findThreads(
  input: unknown,
  reads: VoiceReads,
  handles: HandleTable,
): Promise<FindThreadsResult | VoiceToolError> {
  const args = objectArgs(input, ["description", "limit"]);
  const description = args?.description;
  const limit = optionalInteger(args?.limit, 1, FIND_MAX_CANDIDATES, FIND_MAX_CANDIDATES);
  if (
    typeof description !== "string" ||
    description.trim() === "" ||
    description.length > DESCRIPTION_LIMIT ||
    limit === undefined
  ) {
    return { error: "input-invalid" };
  }
  const wanted = words(description);
  const machines = reads.machines().filter((machine) => machine.connected);
  // T3 matches message text only for a word of three or more letters.
  const searchable = wanted.some((word) => word.length >= 3);
  const searched = searchable
    ? await Promise.all(
        machines.map(async (machine) => ({
          machine,
          result: await reads
            .search(machine.environmentId, description.trim())
            .catch(() => "unavailable" as const),
        })),
      )
    : [];
  const hits = new Set<string>();
  const failed: string[] = [];
  for (const { machine, result } of searched) {
    if (result === "unavailable") failed.push(field("machine", machine.label));
    else for (const match of result) hits.add(`${machine.environmentId}:${match.threadId}`);
  }
  // Read after the search: Thomas may have hidden one meanwhile.
  const scored = reads
    .items()
    .map((item) => ({
      item,
      score: overlap(wanted, itemWords(item)) + (hits.has(item.key) ? SEARCH_HIT_SCORE : 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        RANK[a.item.kind] - RANK[b.item.kind] ||
        Date.parse(b.item.updatedAt) - Date.parse(a.item.updatedAt),
    );
  const ambiguous = scored.length > 1 && scored[0]?.score === scored[1]?.score;
  return {
    // A tie needs at least two choices even when the requested limit is one.
    candidates: scored
      .slice(0, ambiguous ? Math.max(2, limit) : limit)
      .map(({ item }) => threadView(item, handles)),
    ambiguous,
    ...(failed.length === 0 && reads.limited?.() !== true
      ? {}
      : {
          coverageSentence: [
            ...(failed.length === 0
              ? []
              : [`Messages on ${failed.join(", ")} couldn't be searched.`]),
            ...(reads.limited?.() === true ? [LIMITED_SENTENCE] : []),
          ].join(" "),
        }),
  };
}

/** Lower-case words of two or more characters, stop words dropped. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
}

function itemWords(item: VoiceThreadItem): string[] {
  return [...words(item.title), ...words(item.project ?? ""), ...words(item.machine)];
}

/**
 * How many wanted words the item has: equal, or one a prefix of the other when both have at least
 * four letters ("webhook" and "webhooks").
 */
export function overlap(wanted: readonly string[], have: readonly string[]): number {
  return wanted.filter((word) =>
    have.some(
      (candidate) =>
        candidate === word ||
        (Math.min(word.length, candidate.length) >= 4 &&
          (candidate.startsWith(word) || word.startsWith(candidate))),
    ),
  ).length;
}

export interface ThreadStatusResult {
  readonly thread: AskedThreadView;
  readonly lastActivityAt: string;
  /** A question with its text and options, or, for an approval, only what kind of thing it is. */
  readonly pending?:
    | { readonly kind: "question"; readonly questions: readonly QuestionView[] }
    | Extract<VoiceThreadState["pending"], { readonly kind: "needs-you-in-app" }>;
  /** The last 3 user or assistant messages up to the last reply, bounded and redacted. */
  readonly excerpts: readonly ExcerptView[];
  readonly closing?: ClosingView;
  readonly excerptsUnavailable?: "thread-unavailable";
}

export const HANDLE_PATTERN = /^t[1-9]\d{0,5}$/u;

/** The item a handle this session issued names, if it still exists. */
export function itemOfHandle(
  handle: unknown,
  items: readonly VoiceThreadItem[],
  handles: HandleTable,
): VoiceThreadItem | VoiceToolError {
  if (handle == null || handle === "") return { error: "thread-missing" };
  if (typeof handle !== "string" || !HANDLE_PATTERN.test(handle)) return { error: "input-invalid" };
  const key = handles.itemKey(handle);
  const item = key === undefined ? undefined : items.find((candidate) => candidate.key === key);
  return item ?? { error: "thread-not-found" };
}

export async function getThreadStatus(
  input: unknown,
  reads: VoiceReads,
  handles: HandleTable,
  /** The thread a single-thread session is about, when `thread` is left out. */
  focus?: string,
): Promise<ThreadStatusResult | VoiceToolError> {
  const args = objectArgs(input, ["thread"]);
  if (args === undefined) return { error: "input-invalid" };
  const item = itemOfHandle(args.thread ?? focus, reads.reachable(), handles);
  if (isToolError(item)) return item;
  const base = {
    thread: askedThreadViews(reads, handles)(item),
    lastActivityAt: item.updatedAt,
  };
  const needsYou = NEEDS_YOU.has(item.kind);
  const state = await reads
    .read(item.environmentId, item.threadId)
    .catch(() => "thread-unavailable" as const);
  if (typeof state === "string") {
    return {
      ...base,
      ...(needsYou ? { pending: { kind: "needs-you-in-app" as const } } : {}),
      excerpts: [],
      excerptsUnavailable: state,
    };
  }
  const pending = state.pending;
  const signature = questionSignature(state);
  // Kept when nothing is open: a late answer to it must still not reach the next question.
  if (signature !== undefined) handles.questionsRead.set(item.key, signature);
  if (pending !== undefined) handles.asked.add(item.key);
  const { at, closing } = lastReply(state.messages);
  const messages = state.messages.slice(0, at + 1).slice(-FIELDS.statusExcerpt.perThread);
  const result: ThreadStatusResult = {
    ...base,
    ...(pending === undefined
      ? {}
      : {
          pending:
            pending.kind === "question"
              ? {
                  kind: "question" as const,
                  questions: pending.questions.map((question, at) =>
                    questionView(question, at + 1),
                  ),
                }
              : pending,
        }),
    excerpts: statusExcerpts(item.key, messages, handles),
    ...(closing === undefined ? {} : { closing: closingView(item.key, closing, handles) }),
  };
  handles.statusGiven(item.key, result, {
    ...(pending?.kind === "question" ? { question: JSON.stringify(pending) } : {}),
    all: JSON.stringify([pending, messages, closing]),
  });
  return result;
}

/** The message after a thread's last reply that only repeats what it needs. */
export interface ClosingView {
  readonly item: string;
  readonly at: string;
  readonly text: string;
  readonly cut?: true;
}

export function closingView(
  itemKey: string,
  { id, at, text: whole }: VoiceMessage,
  handles: HandleTable,
): ClosingView {
  const { text, clipped } = redactClip(whole, FIELDS.closing.limit);
  return {
    item: handles.readableHandle({ kind: "message", itemKey, messageId: id }),
    at,
    text,
    ...(clipped ? { cut: true as const } : {}),
  };
}

/**
 * Where the reply is that a person would call the thread's last. A stop check can make an agent end
 * a run with a message that only repeats what it needs: the reply is then the one before it that
 * says more, in the same run and with no words of the user's between, and `closing` the repeat.
 */
export function lastReply(messages: readonly VoiceMessage[]): {
  readonly at: number;
  readonly closing?: VoiceMessage;
} {
  const last = messages.length - 1;
  const closing = messages[last];
  if (closing?.role === "assistant" && isOnlyNeeds(closing.text)) {
    for (let at = last - 1; at >= 0; at -= 1) {
      const { role, runId, text } = messages[at]!;
      if (role !== "assistant" || runId !== closing.runId) break;
      if (!isOnlyNeeds(text)) return { at, closing };
    }
  }
  return { at: last };
}

/** The last messages' beginnings, each with what `read_thread` takes to read it whole. */
function statusExcerpts(
  itemKey: string,
  messages: readonly VoiceMessage[],
  handles: HandleTable,
): ExcerptView[] {
  const shown = excerpts("statusExcerpt", messages, excerptBudget("statusExcerpt"));
  const from = messages.slice(messages.length - shown.length);
  return shown.map((excerpt, at) => {
    const { id } = from[at]!;
    return {
      ...excerpt,
      item: handles.readableHandle({ kind: "message", itemKey, messageId: id }),
    };
  });
}

const OPEN_THREAD_HINTS = {
  "open-thread-unknown":
    "It can't be told which thread was open when he said that. Ask Thomas which thread he means.",
  "open-thread-changed":
    "Another thread was opened while he was speaking, so it isn't clear which he means. Ask Thomas which one, and don't act until he says.",
  "no-open-thread":
    "No thread was open in the main window when he began to speak. Tell Thomas, and ask which thread he means.",
  "not-a-t3-thread":
    "What was open is another app's session, not a T3 thread, so you can't read it or act on it. Tell Thomas.",
  "open-thread-unavailable":
    "A thread was open, but it can't be used from here: Thomas hides it, or it is archived. Tell him so, without guessing which. Voice started from that thread itself can.",
} as const;

/**
 * The thread that was open as he spoke, which one he opens afterwards can't replace, by the same
 * list as every other read. `open` holds several when he changed threads between parts of a request.
 */
export function getOpenThread(
  input: unknown,
  [open, ...others]: readonly VoiceOpenThread[],
  reads: Pick<VoiceReads, "items" | "limited">,
  handles: HandleTable,
):
  | { readonly thread: ThreadView }
  | { readonly error: keyof typeof OPEN_THREAD_HINTS; readonly hint: string }
  | VoiceToolError {
  if (objectArgs(input, []) === undefined) return { error: "input-invalid" };
  const refused = (
    error: keyof typeof OPEN_THREAD_HINTS,
    hint: string = OPEN_THREAD_HINTS[error],
  ) => ({
    error,
    hint,
  });
  if (open === undefined) return refused("open-thread-unknown");
  if (others.length > 0) return refused("open-thread-changed");
  if (open === "nothing") return refused("no-open-thread");
  if (open === "not-t3") return refused("not-a-t3-thread");
  const key = threadItemKey(open.environmentId, open.threadId);
  const item = reads.items().find((each) => each.key === key);
  if (item !== undefined) return { thread: threadView(item, handles) };
  return reads.limited?.() === true
    ? refused("open-thread-unavailable", `The open thread can't be used yet. ${LIMITED_SENTENCE}`)
    : refused("open-thread-unavailable");
}

/** An object with only the named keys (or nothing at all), else undefined. */
export function objectArgs(
  input: unknown,
  allowed: readonly string[],
): Record<string, unknown> | undefined {
  if (input === undefined) return {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const record = input as Record<string, unknown>;
  return Object.keys(record).every((key) => allowed.includes(key)) ? record : undefined;
}

function optionalInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number | undefined {
  if (value === undefined) return fallback;
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}
