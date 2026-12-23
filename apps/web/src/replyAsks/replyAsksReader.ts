// Custom (tkstang/reply-asks): reads a Cursor thread's last reply once per finished run. Thread
// shells carry no message text, so only the reply itself tells a question from a result.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_V2_WS_METHODS, ProviderDriverKind } from "@t3tools/contracts";
import type { AtomRegistry } from "effect/reactivity";

import { latestReply } from "../components/home/homePage.logic";
import { connectionAtomRuntime } from "../connection/runtime";
import { environmentPresentations } from "../state/presentation";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { needsReplyRead, replyAsksUser } from "./replyAsks.logic";
import { recordReplyAsk, replyAskKey, useReplyAsksStore } from "./replyAsksStore";

/** The driver T3 marks `supportsStructuredQuestions: false`. Every other one can ask. */
const CURSOR = ProviderDriverKind.make("cursor");
const MAX_READS_AT_ONCE = 3;

// Bounded like Home's Overview read: no chat subscription and no visit mark.
const lastReplyQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "reply-asks",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 0,
  idleTtlMs: 0,
});

export function startReplyAskReads(registry: AtomRegistry.AtomRegistry): () => void {
  const { quietThreadShellsAtom } = environmentThreadShells;
  const { providersByEnvironmentAtom } = environmentPresentations;
  const reading = new Set<string>();
  // Not retried until the set of connected environments changes.
  const failed = new Set<string>();
  let stopped = false;

  const isCursor = (thread: EnvironmentThreadShell) =>
    registry
      .get(providersByEnvironmentAtom)
      .get(thread.environmentId)
      ?.some(
        (provider) =>
          provider.instanceId === thread.providerInstanceId && provider.driver === CURSOR,
      ) === true;

  const read = async (thread: EnvironmentThreadShell, runId: string, readKey: string) => {
    reading.add(readKey);
    const result = await executeAtomQuery(
      registry,
      lastReplyQuery({
        environmentId: thread.environmentId,
        input: {
          threadId: thread.id,
          fields: ["runs", "messages"],
          acceptPrunedOffWindowMessages: true,
        },
      }),
      { reportFailure: false },
    );
    reading.delete(readKey);
    if (stopped) return;
    if (result._tag === "Failure") {
      failed.add(readKey);
    } else {
      const { reply } = latestReply(result.value);
      // An older run's reply was already answered, or its run ended without one.
      recordReplyAsk(replyAskKey(thread), {
        runId,
        asks: reply?.runId === runId && replyAsksUser(reply.text),
      });
    }
    update();
  };

  const update = () => {
    const live = registry.get(liveShellEnvironmentIdsAtom);
    const { records } = useReplyAsksStore.getState();
    for (const thread of registry.get(quietThreadShellsAtom)) {
      if (reading.size >= MAX_READS_AT_ONCE) return;
      if (!live.has(thread.environmentId)) continue;
      const key = replyAskKey(thread);
      if (!needsReplyRead(thread, records[key]) || !isCursor(thread)) continue;
      const runId = thread.latestRun!.runId;
      const readKey = `${key}:${runId}`;
      if (reading.has(readKey) || failed.has(readKey)) continue;
      void read(thread, runId, readKey);
    }
  };

  const unsubscribes = [
    registry.subscribe(quietThreadShellsAtom, update),
    registry.subscribe(providersByEnvironmentAtom, update),
    registry.subscribe(liveShellEnvironmentIdsAtom, () => {
      failed.clear();
      update();
    }),
  ];
  update();
  return () => {
    stopped = true;
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
