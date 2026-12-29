// Custom (tkstang/needs-you-panel): dismisses the questions of threads that are archived or deleted.
// Switchboard doesn't watch for either.
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import {
  subscribeThreadDeletions,
  wasThreadDeleted,
} from "@t3tools/client-runtime/state/deleted-threads";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type { OpenQuestion } from "@tscode/shared/mobile-spaces/openQuestions.logic";
import * as DateTime from "effect/DateTime";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { connectionAtomRuntime } from "../connection/runtime";
import { readThreadShell } from "../state/entities";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { dismissQuestion, useOpenQuestions } from "./openQuestions";

const CHECK_MS = 60_000;
/** Archiving has an Undo, which would bring back a thread without its questions. */
const GONE_FOR_MS = 60_000;

const threadRecordQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "needs-you-thread",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 0,
  idleTtlMs: 0,
});

/**
 * Whether the thread is known to be gone: its own record says archived, for a while now, or its
 * machine said that it was deleted, and has no record of it any more. A thread that only isn't
 * listed, or whose machine doesn't answer, is not.
 */
async function isGone(registry: AtomRegistry.AtomRegistry, ref: ScopedThreadRef) {
  if (readThreadShell(ref)?.archivedAt === null) return false;
  if (!registry.get(liveShellEnvironmentIdsAtom).has(ref.environmentId)) return false;
  const record = await executeAtomQuery(
    registry,
    threadRecordQuery({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, fields: [] },
    }),
    { reportFailure: false },
  );
  // A deleted thread's record can't be read, which alone would prove nothing.
  if (record._tag !== "Success") return wasThreadDeleted(scopedThreadKey(ref));
  const { archivedAt } = record.value.thread;
  return archivedAt !== null && DateTime.toEpochMillis(archivedAt) < Date.now() - GONE_FOR_MS;
}

export function startGoneThreadChecks(registry: AtomRegistry.AtomRegistry): () => void {
  const checking = new Set<string>();
  /** Once each: Switchboard can refuse one, and would be asked again on every read. */
  const dismissed = new Set<string>();
  // Another Switchboard's questions are others, whatever their IDs.
  const keyOf = ({ id, revision }: OpenQuestion) =>
    `${useOpenQuestions.getState().reader} ${id}@${revision}`;
  const isLeft = (question: OpenQuestion) => !dismissed.has(keyOf(question));
  const check = () => {
    if (document.visibilityState !== "visible") return;
    for (const [key, questions] of useOpenQuestions.getState().allByThread) {
      const ref = parseScopedThreadKey(key);
      if (ref === null || checking.has(key) || !questions.some(isLeft)) continue;
      checking.add(key);
      void isGone(registry, ref)
        .then((gone) => {
          if (!gone) return;
          for (const question of (useOpenQuestions.getState().allByThread.get(key) ?? []).filter(
            isLeft,
          )) {
            dismissed.add(keyOf(question));
            dismissQuestion(question);
          }
        })
        .finally(() => checking.delete(key));
    }
  };
  const timer = setInterval(check, CHECK_MS);
  const stopWatching = useOpenQuestions.subscribe((state, previous) => {
    if (state.allByThread !== previous.allByThread) check();
  });
  const stopDeletions = subscribeThreadDeletions(check);
  // A machine that connects can say at last what became of its threads.
  const stopLive = registry.subscribe(liveShellEnvironmentIdsAtom, check);
  return () => {
    clearInterval(timer);
    stopWatching();
    stopDeletions();
    stopLive();
  };
}
