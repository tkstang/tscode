import { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import {
  classify,
  type Answer,
  type ReadAnswer,
  type RunRecord,
  type RunSource,
} from "./automationRuns.logic";
import type { useAutomationHosts } from "./useAutomations";

const cacheKey = "tscode:automation-runs:v1";
const Destination = Schema.Struct({ environmentId: EnvironmentId, ids: Schema.Array(ThreadId) });
const Reply = Schema.Struct({
  environmentId: EnvironmentId,
  sourceKey: Schema.String,
  taskKey: Schema.String,
  messageId: MessageId,
  text: Schema.String,
});
const decodeCache = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      destinations: Schema.Array(Schema.Tuple([Schema.String, Destination])),
      answers: Schema.Array(Schema.Tuple([Schema.String, Reply])),
    }),
  ),
);

function readCache() {
  try {
    const stored = localStorage.getItem(cacheKey);
    if (stored) return decodeCache(stored);
  } catch {
    // Storage can be disabled, and a damaged cache is disposable.
  }
  return { destinations: [], answers: [] };
}

export function runCache() {
  const cached = readCache();
  const destinations = new Map<string, typeof Destination.Type>(cached.destinations);
  const replies = new Map<string, typeof Reply.Type>(cached.answers);
  const answers = new Map<string, ReadAnswer | null>(
    cached.answers.map(([key, reply]) => [key, classify(reply)]),
  );
  const live = new Set<string>();
  const moved = new Set<string>();
  const changed = new Set<string>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const save = () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    try {
      // Another tab may have discovered a different destination since we opened.
      const latest = readCache();
      const paths = new Map<string, typeof Destination.Type>(latest.destinations);
      const entries = new Map<string, typeof Reply.Type>(latest.answers);
      for (const key of moved) {
        const known = paths.get(key);
        const local = destinations.get(key);
        paths.delete(key);
        if (local)
          paths.set(key, {
            ...local,
            ids: [...new Set([...local.ids, ...(known?.ids ?? [])])].slice(0, 8),
          });
      }
      for (const key of changed) {
        const value = replies.get(key);
        entries.delete(key);
        if (value) entries.set(key, value);
      }
      const saved = JSON.stringify([...paths].slice(-500));
      let budget = 750_000 - saved.length - 40;
      if (budget < 0) return;
      const keep: string[] = [];
      for (const pair of [...entries].reverse()) {
        const entry = JSON.stringify(pair);
        if (entry.length + 1 > budget) continue;
        keep.push(entry);
        budget -= entry.length + 1;
      }
      localStorage.setItem(
        cacheKey,
        `{"destinations":${saved},"answers":[${keep.reverse().join(",")}]}`,
      );
      changed.clear();
      moved.clear();
    } catch {
      // Keep the open tab usable when the origin has no room left.
    }
  };
  const dirty = (keys: Set<string>, key: string) => {
    keys.add(key);
    saveTimer ??= setTimeout(save, 1000);
  };
  const forget = (key: string) => {
    answers.delete(key);
    if (replies.delete(key)) dirty(changed, key);
  };
  return {
    answers,
    live,
    save,
    threads(key: string, environmentId: EnvironmentId, threadId: ThreadId | null) {
      let ids = destinations.get(key)?.ids ?? [];
      if (threadId && threadId !== ids[0]) {
        ids = [threadId, ...ids.filter((id) => id !== threadId)].slice(0, 8);
        destinations.set(key, { environmentId, ids });
        dirty(moved, key);
      }
      return ids;
    },
    prune(hosts: ReturnType<typeof useAutomationHosts>) {
      live.clear();
      const ready = new Set<EnvironmentId>();
      for (const host of hosts)
        if (host.query._tag === "Success") {
          ready.add(host.environmentId);
          for (const task of host.tasks) live.add(`${host.environmentId}:${task.id}`);
        }
      for (const [key, entry] of destinations)
        if (ready.has(entry.environmentId) && !live.has(key)) {
          destinations.delete(key);
          dirty(moved, key);
        }
      for (const [key, entry] of replies)
        if (ready.has(entry.environmentId) && !live.has(entry.taskKey)) forget(key);
    },
    reconcile(source: RunSource, records: Iterable<RunRecord>) {
      const valid = new Set(
        Array.from(records)
          .filter((run) => run.finished && !run.hidden)
          .map((run) => run.answerKey),
      );
      for (const [key, entry] of replies)
        if (entry.sourceKey === source.key && !valid.has(key)) forget(key);
    },
    set(environmentId: EnvironmentId, record: RunRecord, answer: Answer | null) {
      if (!live.has(record.taskKey)) return;
      const key = record.answerKey;
      const prior = answers.get(key);
      if (prior && prior.messageId === answer?.messageId && prior.text === answer.text) return;
      answers.set(key, answer && classify(answer));
      if (!answer) {
        if (replies.delete(key)) dirty(changed, key);
        return;
      }
      replies.set(key, {
        environmentId,
        sourceKey: record.sourceKey,
        taskKey: record.taskKey,
        ...answer,
      });
      dirty(changed, key);
    },
  };
}
