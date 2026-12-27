// Custom (tkstang/reply-asks): reads a thread's last reply once per finished run. Thread
// shells carry no message text, so only the reply itself tells a question from a result.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { latestReply } from "../components/home/homePage.logic";
import { connectionAtomRuntime } from "../connection/runtime";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { needsOfRun } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import { closedQuestion, needsReplyRead, runAsksUser } from "./replyAsks.logic";
import { recordReplyRead, replyAskKey, useReplyAsksStore } from "./replyAsksStore";

const MAX_READS_AT_ONCE = 3;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 30_000;

// Bounded like Home's Overview read: no chat subscription and no visit mark.
const lastReplyQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "reply-asks",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 0,
  idleTtlMs: 0,
});

export function startReplyAskReads(registry: AtomRegistry.AtomRegistry): () => void {
  const { quietThreadShellsAtom } = environmentThreadShells;
  const reading = new Set<string>();
  // Runs this window won't read now: read already, or failed and waiting to retry.
  const skipped = new Set<string>();
  const attempts = new Map<string, number>();
  const retries = new Set<ReturnType<typeof setTimeout>>();
  let stopped = false;

  const read = async (thread: EnvironmentThreadShell, runId: string, readKey: string) => {
    reading.add(readKey);
    const result = await executeAtomQuery(
      registry,
      lastReplyQuery({
        environmentId: thread.environmentId,
        input: {
          threadId: thread.id,
          fields: ["runs", "messages", "plans", "runtimeRequests"],
          acceptPrunedOffWindowMessages: true,
        },
      }),
      { reportFailure: false },
    );
    reading.delete(readKey);
    if (stopped) return;
    const current = registry
      .get(quietThreadShellsAtom)
      .find((shell) => replyAskKey(shell) === replyAskKey(thread));
    // A newer run took over, or the thread left the list. Not skipped, so the run is read if it
    // becomes the latest again.
    if (current?.latestRun?.runId !== runId) return update();
    skipped.add(readKey);
    const { reply } = result._tag === "Success" ? latestReply(result.value) : { reply: null };
    if (result._tag === "Success" && closedQuestion(result.value, runId) === "lost") {
      recordReplyRead(replyAskKey(thread), { runId, asks: true });
    } else if (result._tag === "Success" && reply?.runId === runId) {
      // A plan from this run shows as Plan Ready. Older unused ones stay active and say nothing.
      const proposesPlan = result.value.plans.some(
        (plan) => plan.runId === runId && plan.kind === "proposed_plan" && plan.status === "active",
      );
      const asks = !proposesPlan && runAsksUser(result.value, runId, reply.text);
      recordReplyRead(replyAskKey(thread), {
        runId,
        asks,
        needs: asks ? needsOfRun(result.value, runId) : undefined,
      });
    } else {
      const attempt = (attempts.get(readKey) ?? 0) + 1;
      attempts.set(readKey, attempt);
      if (attempt < MAX_ATTEMPTS) {
        const retry = setTimeout(() => {
          retries.delete(retry);
          skipped.delete(readKey);
          update();
        }, RETRY_DELAY_MS);
        retries.add(retry);
      } else {
        useReplyAsksStore.setState((state) => ({
          unavailable: new Set(state.unavailable).add(readKey),
        }));
      }
    }
    update();
  };

  const update = () => {
    const live = registry.get(liveShellEnvironmentIdsAtom);
    const { records, shown } = useReplyAsksStore.getState();
    if (!shown) return;
    for (const thread of registry.get(quietThreadShellsAtom)) {
      if (reading.size >= MAX_READS_AT_ONCE) return;
      if (!live.has(thread.environmentId)) continue;
      const key = replyAskKey(thread);
      if (!needsReplyRead(thread, records[key])) continue;
      const runId = thread.latestRun!.runId;
      const readKey = `${key}:${runId}`;
      if (reading.has(readKey) || skipped.has(readKey)) continue;
      void read(thread, runId, readKey);
    }
  };

  const unsubscribes = [
    registry.subscribe(quietThreadShellsAtom, update),
    useReplyAsksStore.subscribe((state, previous) => {
      // Records change when one is read, and when one goes so that it is read again.
      if (state.shown && (!previous.shown || state.records !== previous.records)) update();
    }),
    registry.subscribe(liveShellEnvironmentIdsAtom, () => {
      // A reconnect gives runs that ran out of attempts another go.
      for (const readKey of attempts.keys()) skipped.delete(readKey);
      attempts.clear();
      useReplyAsksStore.setState({ unavailable: new Set() });
      update();
    }),
  ];
  update();
  return () => {
    stopped = true;
    for (const retry of retries) clearTimeout(retry);
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
