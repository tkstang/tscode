/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  buildAutomationTaskIndex,
  classifyAutomationThread,
} from "@tscode/shared/mobile-spaces/automationThreads.logic";
import type { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import { isOnlyNeeds, parseNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import * as DateTime from "effect/DateTime";
import type { AutomationRow } from "./automations.logic";

export const outcomes = [
  "Done",
  "Nothing new",
  "Asked you",
  "Failed",
  "Running",
  "Queued",
  "Stopped",
] as const;
export type Outcome = (typeof outcomes)[number];

export interface Answer {
  readonly messageId: MessageId;
  readonly text: string;
}

export interface RunSource {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly revision: string;
}

export function runTaskId(messageId: string) {
  const prefix = "scheduled-task-message:";
  if (!messageId.startsWith(prefix)) return null;
  const key = messageId.slice(prefix.length);
  // Both task IDs and delivery IDs can contain colons.
  return (
    /^(.+):\d+:(?:scheduled|manual)$/.exec(key)?.[1] ?? /^(.+):webhook:.+$/.exec(key)?.[1] ?? null
  );
}

export function localDay(ms: number) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function lastWeek(now: number) {
  const today = new Date(now);
  return Array.from({ length: 7 }, (_, offset) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset).getTime(),
  );
}

export function newThreadCandidates(
  rows: readonly AutomationRow[],
  threads: ReadonlyMap<string, EnvironmentThreadShell>,
  since: number,
) {
  const tasks = new Map<EnvironmentId, AutomationRow["task"][]>();
  for (const { task, environmentId } of rows) {
    if (task.threadId !== null) continue;
    const group = tasks.get(environmentId) ?? [];
    group.push(task);
    tasks.set(environmentId, group);
  }
  const indexes = new Map([...tasks].map(([id, list]) => [id, buildAutomationTaskIndex(list)]));
  const matches: EnvironmentThreadShell[] = [];
  if (indexes.size)
    for (const thread of threads.values()) {
      const index = indexes.get(thread.environmentId);
      if (
        index &&
        thread.source.createdAt.epochMilliseconds >= since &&
        classifyAutomationThread(thread.source, index) === "scheduled-run"
      )
        matches.push(thread);
    }
  return matches;
}

export function runRecords(source: RunSource, runs: readonly OrchestrationV2Run[]) {
  return runs.flatMap((run) => {
    const taskId = runTaskId(run.userMessageId);
    if (!taskId || run.threadId !== source.threadId) return [];
    const start = DateTime.toEpochMillis(run.startedAt ?? run.requestedAt);
    const end = run.completedAt ? DateTime.toEpochMillis(run.completedAt) : null;
    const key = JSON.stringify([source.environmentId, source.threadId, run.id]);
    const hidden = run.status === "rolled_back" || (run.status === "cancelled" && !run.startedAt);
    return [
      {
        key,
        answerKey: JSON.stringify([source.environmentId, source.threadId, run.id, end]),
        hidden,
        taskKey: `${source.environmentId}:${taskId}`,
        sourceKey: source.key,
        id: run.id,
        threadId: run.threadId,
        userMessageId: run.userMessageId,
        status: run.status,
        day: localDay(start),
        start,
        started: !!run.startedAt,
        finished: ["failed", "cancelled", "interrupted", "rolled_back", "completed"].includes(
          run.status,
        ),
        end,
      },
    ];
  });
}
export type RunRecord = ReturnType<typeof runRecords>[number];

export function answerOutcome(text: string) {
  const lines = text.replace(/(?:\r?\n)+$/, "").split(/\r?\n/);
  if (lines.at(-1) === "Run result: nothing new") return "Nothing new";
  const last = lines.at(-1) ?? "";
  const closing = isOnlyNeeds(last) ? last : lines.slice(-2).join("\n");
  if (isOnlyNeeds(closing) && parseNeeds(closing).length && parseNeeds(text).length)
    return "Asked you";
  return "Done";
}

export type ReadAnswer = Answer & { outcome: ReturnType<typeof answerOutcome> };
export function classify(answer: Answer): ReadAnswer {
  return { ...answer, outcome: answerOutcome(answer.text) };
}

export function runOutcome(
  status: OrchestrationV2Run["status"],
  answer?: ReadAnswer | null,
): Outcome {
  if (status === "queued") return "Queued";
  if (status === "failed") return "Failed";
  if (status === "cancelled" || status === "interrupted" || status === "rolled_back")
    return "Stopped";
  if (status !== "completed") return "Running";
  return answer?.outcome ?? "Done";
}

// Pages run backwards, and the prompt can be on a different page from its answer.
export function collectAnswers(
  records: ReadonlyMap<string, RunRecord>,
  partial: Map<string, Answer>,
  items: readonly OrchestrationV2ProjectedTurnItem[],
) {
  const answers = new Map<string, Answer | null>();
  for (let index = items.length - 1; index >= 0; index--) {
    const { sourceThreadId, item } = items[index]!;
    const run = item.runId && records.get(item.runId);
    if (!run || run.threadId !== sourceThreadId || !run.finished || run.hidden) continue;
    const later = partial.get(run.id);
    if (
      item.type === "assistant_message" &&
      item.status === "completed" &&
      !item.streaming &&
      item.delivery !== "async" &&
      item.phase !== "commentary" &&
      item.phase !== "partial_answer" &&
      item.text.trim()
    ) {
      if (!later || item.phase === "final_answer")
        partial.set(run.id, {
          messageId: item.messageId,
          text: later ? item.text + "\n\n" + later.text : item.text,
        });
    }
    if (item.type === "user_message" && run.userMessageId === item.messageId) {
      answers.set(run.id, later ?? null);
      partial.delete(run.id);
    }
  }
  return answers;
}

export interface RunFilters {
  query: string;
  machine: string;
  captain: string;
  kind: string;
  outcome: string;
  task: string;
}
export const clearRunFilters: RunFilters = {
  query: "",
  machine: "",
  captain: "",
  kind: "",
  outcome: "",
  task: "",
};

export function describeRuns(
  records: readonly RunRecord[],
  rows: readonly AutomationRow[],
  threads: ReadonlyMap<string, { title: string }>,
  answers: ReadonlyMap<string, ReadAnswer | null>,
) {
  const tasks = new Map(rows.map((row) => [row.key, row]));
  return records
    .flatMap((record) => {
      const row = tasks.get(record.taskKey);
      if (!row) return [];
      const thread =
        threads.get(record.sourceKey)?.title.replace(/^\[SCHED\]\s*/i, "") || "Thread not loaded";
      const answer = record.hidden
        ? null
        : record.finished
          ? answers.get(record.answerKey)
          : undefined;
      const outcome = runOutcome(record.status, answer);
      return [{ ...record, row, thread, answer, outcome }];
    })
    .sort((a, b) => b.start - a.start || a.key.localeCompare(b.key));
}
export type Run = ReturnType<typeof describeRuns>[number];

export function groupRuns(runs: readonly Run[], filters: RunFilters) {
  const query = filters.query.trim().toLowerCase();
  const days = new Map<number, Run[]>();
  for (const run of runs) {
    const { row, answer, thread } = run;
    if (
      (filters.machine && filters.machine !== row.environmentId) ||
      (filters.task && filters.task !== row.key) ||
      (filters.captain && filters.captain !== (row.owner ?? "-")) ||
      (filters.kind && filters.kind !== row.kind) ||
      (filters.outcome && filters.outcome !== run.outcome) ||
      (query &&
        ![row.task.title, thread, row.machine, row.captain, answer?.text].some((text) =>
          text?.toLowerCase().includes(query),
        ))
    )
      continue;
    const list = days.get(run.day) ?? [];
    list.push(run);
    days.set(run.day, list);
  }
  return days;
}
