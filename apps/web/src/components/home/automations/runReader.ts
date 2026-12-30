import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createEnvironmentQueryAtomFamily,
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import { readAutomationHistory } from "@t3tools/client-runtime/state/threads";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { useContext, useEffect, useState } from "react";
import { createStore, useStore } from "zustand";
import { connectionAtomRuntime } from "~/connection/runtime";
import { runCache } from "./runCache";
import type { useAutomationHosts } from "./useAutomations";
import type { AutomationRow } from "./automations.logic";
import {
  newThreadCandidates,
  collectAnswers,
  type ReadAnswer,
  runRecords,
  type Answer,
  type RunRecord,
  type RunSource,
} from "./automationRuns.logic";

// The same atom can still hold a previous shell revision until its last reader unmounts.
const projectionQuery = () =>
  createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "automation-runs",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    idleTtlMs: 0,
  });
/** Pages read in order for one answer before jumping to it, and before giving up on it. */
const JUMP_AFTER = 3;
const GIVE_UP_AFTER = 20;
const history = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "automation-answers",
  execute: readAutomationHistory,
  idleTtlMs: 0,
});

interface Feed extends RunSource {
  records?: Map<string, RunRecord>;
  refresh: boolean;
  partial: Map<string, Answer>;
  cursor: string | null;
  failed: boolean;
  newestDay: number;
  /** Pages read in order for this run so far. */
  search: { readonly id: string; readonly pages: number };
  request?: AbortController;
}
interface View {
  /** Runs whose answer is too far away or too long to find here. */
  missing: ReadonlySet<string>;
  records: readonly RunRecord[];
  answers: ReadonlyMap<string, ReadAnswer | null>;
  pending: number;
  errors: readonly RunSource[];
}

function makeRunReader(registry: AtomRegistry.AtomRegistry) {
  const cache = runCache();
  const { answers, save } = cache;
  const missing = new Set<string>();
  const store = createStore<View>(() => ({
    records: [],
    answers,
    pending: 0,
    errors: [],
    missing,
  }));
  const feeds = new Map<string, Feed>();
  const visible = new Set<string>();
  // Even a replacement feed must wait for the old query on the same machine and thread.
  const active = new Map<string, Feed>();
  let selected = "";
  let controller = new AbortController();
  const publish = () => {
    const all = [...feeds.values()];
    store.setState({
      records: all.flatMap((feed) => (feed.records ? [...feed.records.values()] : [])),
      answers: new Map(answers),
      pending: all.filter((feed) => !feed.records && !feed.failed).length,
      errors: all.filter((feed) => feed.failed),
      missing: new Set(missing),
    });
  };
  const current = (feed: Feed) => feeds.get(feed.key) === feed;
  const read = async (feed: Feed, target?: RunRecord) => {
    const { environmentId, threadId } = feed;
    const options = { reportFailure: false, signal: controller.signal };
    if (feed.refresh || !feed.records) {
      const query = projectionQuery()({ environmentId, input: { threadId, fields: ["runs"] } });
      const result = await executeAtomQuery(registry, query, options);
      if (options.signal.aborted || !current(feed)) return;
      if (result._tag === "Failure") feed.failed = true;
      else {
        feed.refresh = false;
        feed.records = new Map(
          runRecords(feed, result.value.runs).map((record) => [record.id, record]),
        );
        feed.newestDay = 0;
        for (const run of feed.records.values()) feed.newestDay = Math.max(feed.newestDay, run.day);
        cache.reconcile(feed, feed.records.values());
      }
    } else if (target) {
      const request = new AbortController();
      feed.request = request;
      const pages = feed.search.id === target.id ? feed.search.pages : 0;
      const throughEntryId =
        feed.cursor &&
        !feed.partial.has(target.id) &&
        (target.day < feed.newestDay || pages >= JUMP_AFTER)
          ? target.userMessageId
          : undefined;
      const result = await executeAtomQuery(
        registry,
        history({
          environmentId,
          input: { threadId, cursor: feed.cursor, ...(throughEntryId ? { throughEntryId } : {}) },
        }),
        { reportFailure: false, signal: request.signal },
      );
      delete feed.request;
      if (request.signal.aborted || !current(feed)) return;
      if (result._tag === "Failure") feed.failed = true;
      else {
        const { items, nextCursor, detached } = result.value;
        // A detached page leaves a gap. Do not carry fragments or its cursor across that gap.
        const found = collectAnswers(feed.records, detached ? new Map() : feed.partial, items);
        for (const [id, answer] of found) {
          if (!detached || answer) cache.set(environmentId, feed.records.get(id)!, answer);
        }
        if (detached) {
          // The page can end before a long run's answer, so its absence proves nothing.
          if (!found.get(target.id)) missing.add(target.answerKey);
          publish();
          return;
        }
        feed.search = { id: target.id, pages: pages + 1 };
        const gaveUp = pages + 1 >= GIVE_UP_AFTER && !found.has(target.id);
        if (gaveUp) missing.add(target.answerKey);
        const done = !nextCursor || nextCursor === feed.cursor;
        feed.cursor = nextCursor;
        if (done) {
          for (const record of feed.records.values()) {
            if (record.finished && !record.hidden && !answers.has(record.answerKey))
              cache.set(environmentId, record, feed.partial.get(record.id) ?? null);
          }
          feed.partial.clear();
        }
        if (!done && !found.size && !gaveUp) return;
      }
    }
    publish();
  };
  // The projection comes first. One page at a time lets scroll and tab changes cancel the rest.
  function pump() {
    if (controller.signal.aborted) return;
    const counts = new Map<string, number>();
    for (const feed of active.values())
      counts.set(feed.environmentId, (counts.get(feed.environmentId) ?? 0) + 1);
    const next: { feed: Feed; target?: RunRecord }[] = [];
    for (const feed of feeds.values()) {
      if (feed.failed) continue;
      let target: RunRecord | undefined;
      if (!feed.refresh && feed.records) {
        for (const run of feed.records.values()) {
          if (!run.finished || run.hidden || answers.has(run.answerKey)) continue;
          if (missing.has(run.answerKey)) continue;
          if (!cache.live.has(run.taskKey)) continue;
          if (run.key === selected) {
            target = run;
            break;
          }
          if (visible.has(run.key) && (!target || target.start < run.start)) target = run;
        }
        if (!target) {
          feed.request?.abort();
          continue;
        }
      }
      if (active.has(feed.key)) continue;
      if (target?.key === selected) next.unshift({ feed, target });
      else next.push(target ? { feed, target } : { feed });
    }
    for (const { feed, target } of next) {
      const count = counts.get(feed.environmentId) ?? 0;
      if (count >= 2) continue;
      counts.set(feed.environmentId, count + 1);
      active.set(feed.key, feed);
      void read(feed, target).finally(() => {
        active.delete(feed.key);
        pump();
      });
    }
  }
  const observe = (node: HTMLElement | null) => {
    if (!node) return undefined;
    observer.observe(node);
    return () => {
      observer.unobserve(node);
      if (visible.delete(node.dataset.runKey!)) queueMicrotask(pump);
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
    hosts: ReturnType<typeof useAutomationHosts>,
    since: number,
  ) => {
    cache.prune(hosts);
    const sources = new Map<string, RunSource>();
    const add = (environmentId: RunSource["environmentId"], threadId: ThreadId) => {
      const key = `${environmentId}:${threadId}`;
      const { latestRun, runtime } = threads.get(key) ?? {};
      // With several runs queued, the one that works moves on while the latest stays the same.
      const revision = JSON.stringify([
        latestRun?.runId,
        latestRun?.status,
        latestRun?.completedAt,
        runtime?.activeRunId,
      ]);
      sources.set(key, { key, threadId, environmentId, revision });
    };
    for (const { key, task, environmentId } of rows)
      for (const threadId of cache.threads(key, environmentId, task.threadId))
        add(environmentId, threadId);
    for (const thread of newThreadCandidates(rows, threads, since))
      add(thread.environmentId, thread.id);
    let changed = false;
    for (const key of feeds.keys())
      if (!sources.has(key)) {
        feeds.get(key)?.request?.abort();
        feeds.delete(key);
        changed = true;
      }
    for (const [key, source] of sources) {
      const previous = feeds.get(key);
      if (previous?.revision === source.revision) continue;
      previous?.request?.abort();
      feeds.set(key, {
        ...source,
        refresh: true,
        ...(previous?.records ? { records: previous.records } : {}),
        partial: new Map(),
        cursor: null,
        failed: false,
        newestDay: 0,
        search: { id: "", pages: 0 },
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
        for (const feed of active.values()) feed.request?.abort();
        save();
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
  hosts: ReturnType<typeof useAutomationHosts>,
  since: number,
) {
  const registry = useContext(RegistryContext);
  const [reader] = useState(() => makeRunReader(registry));
  const view = useStore(reader.store);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own the history requests and flush the answer cache only on Runs
  useEffect(() => reader.start(), [reader]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follow destination changes and finished runs from the live shell
  useEffect(() => reader.sync(rows, threads, hosts, since), [reader, rows, threads, hosts, since]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- finish the selected answer even while the narrow panel covers its row
  useEffect(() => reader.select(selected), [reader, selected]);
  return { ...view, observe: reader.observe, retry: reader.retry };
}
