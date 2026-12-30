import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createEnvironmentQueryAtomFamily,
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import { readAutomationHistory } from "@t3tools/client-runtime/state/threads";
import { MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import { useContext, useEffect, useState } from "react";
import { createStore, useStore } from "zustand";
import { connectionAtomRuntime } from "~/connection/runtime";
import type { AutomationRow } from "./automations.logic";
import {
  classify,
  collectAnswers,
  type ReadAnswer,
  runRecords,
  type Answer,
  type RunRecord,
  type RunSource,
} from "./automationRuns.logic";

const projections = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "automation-runs",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  idleTtlMs: 0,
});
const history = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "automation-answers",
  execute: readAutomationHistory,
  idleTtlMs: 0,
});

const cacheKey = "tscode:automation-runs:v1";
const decodeCache = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      destinations: Schema.Array(Schema.Tuple([Schema.String, Schema.Array(ThreadId)])),
      answers: Schema.Array(
        Schema.Tuple([Schema.String, Schema.Struct({ messageId: MessageId, text: Schema.String })]),
      ),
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

function writeCache(
  destinations: ReadonlyMap<string, readonly ThreadId[]>,
  answers: ReadonlyMap<string, Answer | null>,
) {
  try {
    const saved = JSON.stringify([...destinations].slice(-500));
    const entries: string[] = [];
    let budget = 750_000 - saved.length - 40;
    if (budget < 0) return;
    for (const [key, value] of [...answers].reverse()) {
      if (!value) continue;
      const entry = JSON.stringify([key, { messageId: value.messageId, text: value.text }]);
      if (entry.length + 1 > budget) continue;
      entries.push(entry);
      budget -= entry.length + 1;
    }
    localStorage.setItem(
      cacheKey,
      `{"destinations":${saved},"answers":[${entries.reverse().join(",")}]}`,
    );
  } catch {
    // Keep the open tab usable when the origin has no room left.
  }
}

interface Feed extends RunSource {
  records?: Map<string, RunRecord>;
  refresh: boolean;
  partial: Map<string, Answer>;
  cursor: string | null;
  failed: boolean;
  loading: boolean;
}
interface View {
  records: readonly RunRecord[];
  answers: ReadonlyMap<string, ReadAnswer | null>;
  pending: number;
  errors: readonly RunSource[];
}

function makeRunReader(registry: AtomRegistry.AtomRegistry) {
  const cached = readCache();
  const destinations = new Map<string, readonly ThreadId[]>(cached.destinations);
  const answers = new Map<string, ReadAnswer | null>(
    cached.answers.map(([key, value]) => [key, classify(value)]),
  );
  const store = createStore<View>(() => ({ records: [], answers, pending: 0, errors: [] }));
  const feeds = new Map<string, Feed>();
  const visible = new Set<string>();
  const active = new Set<Feed>();
  let selected = "";
  let controller = new AbortController();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    writeCache(destinations, answers);
  };
  const dirty = () => {
    if (!saveTimer) saveTimer = setTimeout(save, 1000);
  };
  const publish = () => {
    const all = [...feeds.values()];
    store.setState({
      records: all.flatMap((feed) => (feed.records ? [...feed.records.values()] : [])),
      answers: new Map(answers),
      pending: all.filter((feed) => !feed.records && !feed.failed).length,
      errors: all.filter((feed) => feed.failed),
    });
  };
  const current = (feed: Feed) => feeds.get(feed.key) === feed;
  const read = async (feed: Feed) => {
    const { environmentId, threadId } = feed;
    const options = { reportFailure: false, signal: controller.signal };
    if (feed.refresh || !feed.records) {
      const result = await executeAtomQuery(
        registry,
        projections({ environmentId, input: { threadId, fields: ["runs"] } }),
        options,
      );
      if (options.signal.aborted || !current(feed)) return;
      if (result._tag === "Failure") feed.failed = true;
      else {
        feed.refresh = false;
        feed.records = new Map(
          runRecords(feed, result.value.runs).map((record) => [record.id, record]),
        );
      }
    } else {
      const result = await executeAtomQuery(
        registry,
        history({ environmentId, input: { threadId, cursor: feed.cursor } }),
        options,
      );
      if (options.signal.aborted || !current(feed)) return;
      if (result._tag === "Failure") feed.failed = true;
      else {
        const { items, nextCursor } = result.value;
        const found = collectAnswers(feed.records, feed.partial, items);
        for (const [key, answer] of found) {
          answers.set(key, answer && classify(answer));
          if (answer) dirty();
        }
        const done = !nextCursor || nextCursor === feed.cursor;
        feed.cursor = nextCursor;
        if (done) {
          for (const record of feed.records.values()) {
            if (record.finished && !answers.has(record.key)) {
              const answer = feed.partial.get(record.id);
              answers.set(record.key, answer ? classify(answer) : null);
              if (answer) dirty();
            }
          }
          feed.partial.clear();
        }
        if (!done && !found.size) return;
      }
    }
    publish();
  };
  // The projection comes first. One page at a time lets scroll and tab changes cancel the rest.
  function pump() {
    if (controller.signal.aborted) return;
    const counts = new Map<string, number>();
    for (const feed of active)
      counts.set(feed.environmentId, (counts.get(feed.environmentId) ?? 0) + 1);
    const next: Feed[] = [];
    for (const feed of feeds.values()) {
      if (feed.failed || feed.loading) continue;
      if (feed.refresh || !feed.records) next.push(feed);
      else
        for (const run of feed.records.values()) {
          if (
            run.finished &&
            !answers.has(run.key) &&
            (run.key === selected || visible.has(run.key))
          ) {
            if (run.key === selected) next.unshift(feed);
            else next.push(feed);
            break;
          }
        }
    }
    for (const feed of next) {
      const count = counts.get(feed.environmentId) ?? 0;
      if (count >= 2) continue;
      counts.set(feed.environmentId, count + 1);
      feed.loading = true;
      active.add(feed);
      void read(feed).finally(() => {
        feed.loading = false;
        active.delete(feed);
        pump();
      });
    }
  }
  const observe = (node: HTMLElement | null) => {
    if (!node) return undefined;
    observer.observe(node);
    return () => {
      observer.unobserve(node);
      visible.delete(node.dataset.runKey!);
    };
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const key = (entry.target as HTMLElement).dataset.runKey!;
      if (entry.isIntersecting && entry.target.isConnected) visible.add(key);
      else visible.delete(key);
    }
    pump();
  });
  const sync = (
    rows: readonly AutomationRow[],
    threads: ReadonlyMap<string, EnvironmentThreadShell>,
  ) => {
    const sources = new Map<string, RunSource>();
    for (const { key, task, environmentId } of rows) {
      let ids = destinations.get(key) ?? [];
      if (task.threadId && task.threadId !== ids[0]) {
        ids = [task.threadId, ...ids.filter((id) => id !== task.threadId)].slice(0, 8);
        destinations.delete(key);
        destinations.set(key, ids);
        dirty();
      }
      for (const threadId of ids) {
        const sourceKey = `${environmentId}:${threadId}`;
        const latest = threads.get(sourceKey)?.latestRun;
        const revision = JSON.stringify([latest?.runId, latest?.status, latest?.completedAt]);
        sources.set(sourceKey, { key: sourceKey, threadId, environmentId, revision });
      }
    }
    let changed = false;
    for (const key of feeds.keys())
      if (!sources.has(key)) {
        feeds.delete(key);
        changed = true;
      }
    for (const [key, source] of sources) {
      const previous = feeds.get(key);
      if (previous?.revision === source.revision) continue;
      feeds.set(key, {
        ...source,
        refresh: true,
        ...(previous?.records ? { records: previous.records } : {}),
        partial: new Map(),
        cursor: null,
        failed: false,
        loading: false,
      });
      changed = true;
    }
    if (changed) publish();
    pump();
  };
  return {
    store,
    observe,
    sync,
    select(key: string) {
      selected = key;
      pump();
    },
    retry() {
      for (const feed of feeds.values()) feed.failed = false;
      publish();
      pump();
    },
    start() {
      if (controller.signal.aborted) controller = new AbortController();
      window.addEventListener("pagehide", save);
      pump();
      return () => {
        controller.abort();
        window.removeEventListener("pagehide", save);
        if (saveTimer) save();
        observer.disconnect();
        visible.clear();
      };
    },
  };
}

export function useRunReader(
  rows: readonly AutomationRow[],
  threads: ReadonlyMap<string, EnvironmentThreadShell>,
  selected: string,
) {
  const registry = useContext(RegistryContext);
  const [reader] = useState(() => makeRunReader(registry));
  const view = useStore(reader.store);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own the history requests and flush the answer cache only on Runs
  useEffect(() => reader.start(), [reader]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follow destination changes and finished runs from the live shell
  useEffect(() => reader.sync(rows, threads), [reader, rows, threads]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- finish the selected answer even while the narrow panel covers its row
  useEffect(() => reader.select(selected), [reader, selected]);
  return { ...view, observe: reader.observe, retry: reader.retry };
}
