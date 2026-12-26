/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/bulk-send): marks several threads read or unread, with one Undo for all of them.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { showThreadUndoNotice } from "~/hooks/showThreadUndoNotice";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readEnvironmentServerConfigLoaded } from "~/state/entities";
import { readEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { markThreadUnread, markThreadVisited, useUiStateStore } from "~/uiStateStore";
import { resolveThreadLastVisitedAt } from "../../Sidebar.logic";
import { stackedThreadToast, toastManager } from "../../ui/toast";

type Thread = EnvironmentThreadShell;
type Mark = "Read" | "Unread";

const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function isUnreadThread(thread: Thread): boolean {
  const local = useUiStateStore.getState().threadLastVisitedAtById[keyOf(thread)];
  return hasUnseenCompletion({
    ...thread,
    lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, local),
  });
}

/** The time that marks a thread read: the same one its row's status mark uses. */
function readTime(thread: Thread): string {
  const completedAt = thread.latestRun?.completedAt ?? thread.updatedAt;
  return Date.parse(thread.updatedAt) > Date.parse(completedAt) ? thread.updatedAt : completedAt;
}

/** The change and what takes it back, for a server that tracks visits. */
function onServer(thread: Thread, mark: Mark) {
  const { environmentId, id: threadId, lastVisitedAt } = thread;
  const visit = (visitedAt: string) =>
    runAtomCommand(appAtomRegistry, threadEnvironment.visit, {
      environmentId,
      input: { threadId, visitedAt },
    });
  // The one way to move a visit back. The server puts it just before the latest completion.
  const rewind = () =>
    runAtomCommand(appAtomRegistry, threadEnvironment.markUnread, {
      environmentId,
      input: { threadId },
    });
  return mark === "Read"
    ? { apply: () => visit(readTime(thread)), undo: rewind }
    : { apply: rewind, undo: () => visit(lastVisitedAt ?? readTime(thread)) };
}

/** The same for an older server, whose visits this device keeps. */
function onDevice(thread: Thread, mark: Mark) {
  const key = keyOf(thread);
  const previous = useUiStateStore.getState().threadLastVisitedAtById[key];
  const done = async () => AsyncResult.success(undefined);
  return {
    apply: () => {
      useUiStateStore.setState((state) =>
        mark === "Read"
          ? markThreadVisited(state, key, readTime(thread))
          : markThreadUnread(state, key, thread.latestRun?.completedAt),
      );
      return done();
    },
    undo: () => {
      useUiStateStore.setState((state) => {
        const { [key]: _marked, ...rest } = state.threadLastVisitedAtById;
        return {
          threadLastVisitedAtById: previous === undefined ? rest : { ...rest, [key]: previous },
        };
      });
      return done();
    },
  };
}

/** `onUndone` runs after a thread's Undo went through. True when every thread was marked. */
export async function markThreads(
  threads: ReadonlyArray<Thread>,
  mark: Mark,
  onUndone?: (thread: Thread) => Promise<void>,
): Promise<boolean> {
  const results = await Promise.all(
    threads.map(async (thread): Promise<AtomCommandResult<unknown, unknown> | null> => {
      const tracked =
        readEnvironmentServerConfigLoaded(thread.environmentId) &&
        thread.lastVisitedAt !== undefined;
      // The server refuses a read-only client, as for one thread.
      if (tracked && !readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)) {
        return null;
      }
      const { apply, undo } = (tracked ? onServer : onDevice)(thread, mark);
      const claim = ThreadUndo.begin("read", keyOf(thread));
      const result = await apply();
      if (result._tag === "Success") {
        showThreadUndoNotice({
          action: mark,
          claim,
          undo: async () => {
            const undone = await undo();
            if (undone._tag === "Success") await onUndone?.(thread);
            return undone;
          },
          failureTitle: "Could not undo that",
        });
      } else {
        claim.finish();
      }
      return result;
    }),
  );
  const failed = results.find((result) => result?._tag === "Failure");
  if (failed?._tag !== "Failure") return results.every((result) => result !== null);
  const error = squashAtomCommandFailure(failed);
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title: `Could not mark every thread ${mark.toLowerCase()}`,
      description: error instanceof Error ? error.message : String(error),
    }),
  );
  return false;
}
