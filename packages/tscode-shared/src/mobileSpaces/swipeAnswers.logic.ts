// Custom (tkstang/swipe-answers): a pass keeps its places even as the Inbox changes.
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { buildPendingUserInputAnswers } from "../answerNotes.ts";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { questionThreadKey, type OpenQuestion } from "./openQuestions.logic.ts";
import type { NeedKind } from "./replyNeeds.logic.ts";
import { readListedNeeds } from "./listedNeeds.ts";
import { readNeedsCard, type CardNeed } from "./needsCard.logic.ts";

export function swipeReply(
  projection: Pick<OrchestrationV2ThreadProjection, "messages">,
  runId: string,
  owner: ScopedThreadRef,
) {
  const messages = projection.messages.filter(
    (m) => m.runId === runId && m.role === "assistant" && !m.streaming,
  );
  const last = messages.at(-1);
  if (!last) return undefined;
  const listed = readListedNeeds(last.text, owner);
  const card = readNeedsCard(
    last.text,
    () => messages.slice(0, -1).map((m) => m.text),
    listed?.details,
  );
  return { messageId: last.id, needs: card?.needs ?? [] };
}

type Source =
  | { kind: "question"; question: OpenQuestion; reader: string | null }
  | { kind: "reply"; runId: string; messageId: string; needs: readonly CardNeed[]; index: number }
  | { kind: "input" | "approval"; requestId: RuntimeRequestId }
  | { kind: "thread"; reason: string };

export interface SwipeItem {
  readonly id: string;
  readonly revision: number;
  readonly threadKey: string;
  readonly ref: ScopedThreadRef;
  readonly title: string;
  readonly source: Source;
  readonly priorKey?: string;
  readonly away?: "closed" | "snoozed";
}

/** A new revision inherits its place, never a draft or a claim on an older version. */
export const keyOf = (page: SwipeItem, correction = false) =>
  JSON.stringify([page.id, page.revision, correction]);

export function swipeItems(
  threads: readonly Thread[],
  questions: {
    reader: string | null;
    byThread: ReadonlyMap<string, readonly OpenQuestion[]>;
    allByThread: ReadonlyMap<string, readonly OpenQuestion[]>;
  },
  records: ReadonlyMap<string, { runId: string; reply?: ReturnType<typeof swipeReply> }>,
) {
  const pages = new Map<string, SwipeItem>();
  for (const thread of threads) {
    const ref = { environmentId: thread.environmentId, threadId: thread.id };
    const threadKey = questionThreadKey(ref);
    const add = (key: unknown, source: Source, revision = 0) => {
      const id = JSON.stringify([threadKey, source.kind, key]);
      pages.set(id, { id, revision, threadKey, ref, title: thread.title, source });
    };
    const request = thread.source.pendingRuntimeRequest;
    if (thread.lineage.relationshipToParent === "subagent") {
      add("child", { kind: "thread", reason: "A subagent is waiting for your answer." });
      continue;
    }
    if (request && (thread.hasPendingApprovals || thread.hasPendingUserInput)) {
      if (
        request.userOnly ||
        request.kind === "auth_refresh" ||
        request.kind === "dynamic_tool_call"
      )
        add(request.id, {
          kind: "thread",
          reason: "A private request or sign-in is waiting in the thread.",
        });
      else
        add(request.id, {
          kind: request.kind === "user_input" ? "input" : "approval",
          requestId: request.id,
        });
    } else if (thread.hasPendingUserInput || thread.hasPendingApprovals) {
      add("action", {
        kind: "thread",
        reason: "The agent needs you to take a step in the thread.",
      });
    }
    if (thread.pendingSubagentRequest)
      add("child", { kind: "thread", reason: "A subagent is waiting for your answer." });
    if (thread.pendingGuestMessageCount)
      add("guest", { kind: "thread", reason: "A guest message is waiting for review." });
    for (const question of questions.byThread.get(threadKey) ?? [])
      add(
        [questions.reader, question.id],
        { kind: "question", question, reader: questions.reader },
        question.revision,
      );
    if (!thread.replyAsks || thread.openQuestions || questions.allByThread.has(threadKey)) continue;
    const record = records.get(threadKey);
    if (!record || record.runId !== thread.latestRun?.runId) continue;
    const { reply, runId } = record;
    if (!reply) {
      add(runId, { kind: "thread", reason: "A question closed before you could answer." });
      continue;
    }
    for (let index = 0; index < Math.max(1, reply.needs.length); index++) {
      // Only the asking thread gets a page. Keep the full reply for the other answers' wording.
      if (reply.needs[index]?.listed) continue;
      add([runId, reply.messageId, index], { kind: "reply", runId, ...reply, index });
    }
  }
  return [...pages.values()];
}

/** The Inbox resets its filter when the last match disappears. An open pass keeps its kind. */
export function pagesOfKind(pages: readonly SwipeItem[], kind: NeedKind | null) {
  if (!kind) return pages;
  return pages.filter(({ source }) =>
    source.kind === "question"
      ? source.question.kind === kind
      : source.kind === "reply" && source.needs[source.index]?.kinds.includes(kind),
  );
}

/** A new reply from the same thread gets a batch of its own. */
export const batchKey = (page: SwipeItem) =>
  JSON.stringify([
    page.threadKey,
    page.source.kind,
    page.source.kind === "reply" ? page.source.messageId : null,
  ]);

export function updatePass(
  previous: readonly SwipeItem[],
  incoming: readonly SwipeItem[],
  snoozed: (item: SwipeItem) => boolean,
  answeredHere?: ReadonlySet<string>,
) {
  const fresh = new Map(incoming.map((item) => [item.id, item]));
  const pages = previous.map((old): SwipeItem => {
    const next = fresh.get(old.id);
    fresh.delete(old.id);
    if (!next) {
      if (snoozed(old)) return { ...old, away: "snoozed" };
      if (old.source.kind === "reply" && answeredHere?.has(batchKey(old))) {
        const { away: _away, ...kept } = old;
        return kept;
      }
      return { ...old, away: "closed" };
    }
    const priorKey = old.revision === next.revision ? old.priorKey : keyOf(old);
    return priorKey ? { ...next, priorKey } : next;
  });
  return [...pages, ...fresh.values()];
}

export function formAnswers(entry: {
  input?: Pick<ThreadPendingUserInput, "questions">;
  fields?: Record<string, PendingUserInputDraftAnswer>;
  seen?: number;
}) {
  const questions = entry.input?.questions;
  return questions && (entry.seen ?? 0) >= questions.length
    ? buildPendingUserInputAnswers(questions, entry.fields ?? {})
    : null;
}

/** Only the exit sheet times out. The original sends keep their claims and can still finish. */
export async function waitForSends<T extends { state: SendState }>(
  flights: ReadonlyMap<
    Promise<readonly (readonly [string, T])[]>,
    readonly (readonly [string, T])[]
  >,
) {
  const outcomes = new Map<string, T>();
  const pending = [...flights].map(([flight, entries]) => {
    for (const [key, entry] of entries) outcomes.set(key, { ...entry, state: "unknown" });
    return flight.then((results) => {
      for (const [key, entry] of results) outcomes.set(key, entry);
    });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(pending),
      new Promise<void>((resolve) => {
        // oxlint-disable-next-line effecttsgo/global-timers -- the phone session runs outside Effect
        timer = setTimeout(resolve, 10_000);
      }),
    ]);
    return [...outcomes];
  } finally {
    clearTimeout(timer);
  }
}

/** A new revision can replace a page while X waits for the original send. */
export function finishProblems<T extends { state: SendState }>(
  current: Iterable<readonly [string, T | undefined]>,
  completed: Iterable<readonly [string, T]>,
) {
  const entries = new Map(current);
  for (const [key, outcome] of completed)
    if (outcome.state === "unknown") entries.set(key, outcome);
  return [...entries.values()].filter(
    (entry): entry is T => entry?.state === "failed" || entry?.state === "unknown",
  );
}

export type SendState = "panel" | "draft" | "ready" | "sending" | "sent" | "unknown" | "failed";
export type Flush =
  | { kind: "answer"; item: SwipeItem }
  | { kind: "leave"; from: SwipeItem; to: SwipeItem | undefined }
  | { kind: "background" | "end" | "close" | "retry" };

/** Empty fields have no state. Only an explicit retry may reclaim a known failure. */
export function sendGroups(
  pages: readonly SwipeItem[],
  state: (page: SwipeItem) => SendState | undefined,
  event: Flush,
) {
  const groups = new Map<string, SwipeItem[]>();
  for (const page of pages) {
    if (
      page.away ||
      page.source.kind === "thread" ||
      (page.source.kind === "reply" && page.source.needs[page.source.index]?.onPage)
    )
      continue;
    const status = state(page);
    if (
      status !== "ready" &&
      !(status === "draft" && event.kind === "close") &&
      !(status === "failed" && event.kind === "retry")
    )
      continue;
    const single = page.source.kind === "input" || page.source.kind === "approval";
    if (
      event.kind === "leave" &&
      (event.from.threadKey !== page.threadKey || event.to?.threadKey === page.threadKey)
    )
      continue;
    if (event.kind === "answer") {
      if (single ? page.id !== event.item.id : batchKey(page) !== batchKey(event.item)) continue;
      if (
        !single &&
        pages.some(
          (other) =>
            !other.away &&
            batchKey(other) === batchKey(page) &&
            !(other.source.kind === "reply" && other.source.needs[other.source.index]?.onPage) &&
            (state(other) === undefined || state(other) === "draft" || state(other) === "panel"),
        )
      )
        continue;
    }
    const key = single ? page.id : batchKey(page);
    const group = groups.get(key) ?? [];
    group.push(page);
    groups.set(key, group);
  }
  return [...groups.values()];
}
