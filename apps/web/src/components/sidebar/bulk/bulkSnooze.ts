/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { createBulkSnoozes, type SnoozeResult } from "@tscode/shared/mobile-spaces/bulkSnooze";
import { useOpenQuestions } from "~/needsYou/openQuestions";
import { readLaunchLinksOf } from "~/needsYou/leadQuestions";
import { threadQuestions } from "~/needsYou/threadQuestionSnooze";
import { needsReplyRead } from "~/replyAsks/replyAsks.logic";
import { readReplyAsks, replyAskKey, useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  readEnvironmentServerConfigLoaded,
  readThreadShell,
  readThreadShells,
} from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { threadTriagePermitted } from "~/state/use-orchestration-command";
import { toastManager } from "../../ui/toast";
import { rolledNeeds } from "../spaces/heldNeeds.logic";
import { readHeldNeeds, readSpaceGroups } from "../spaces/heldNeeds";
import { changeNeedSnoozes, useNeedSnoozes } from "../spaces/needSnoozeStore";
import { useSpaceFollow } from "../spaces/spaceFollow";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { keyOf } from "../viewThreads";
import { scopeThreads } from "./snoozeScope";

export { bulkLabels, type BulkAction } from "@tscode/shared/mobile-spaces/bulkSnooze";

export const { availableSnoozes, runBulkSnooze, previewSnooze, previewSpace } = createBulkSnoozes({
  now: () => Date.now(),
  threadsOf: scopeThreads,
  readStarters: readLaunchLinksOf,
  underlying: () => readReplyAsks(readThreadShells(), true).marked,
  rolledNeeds,
  choices: useNeedSnoozes.getState,
  outside: () => readHeldNeeds(appAtomRegistry),
  spaces: () => useSidebarSpacesStore.getState().spaces,
  projectGroups: () => readSpaceGroups(appAtomRegistry),
  allQuestions: () => useOpenQuestions.getState().allByThread,
  questions: threadQuestions,
  changeBlock: (environmentId) => {
    if (!readEnvironmentServerConfigLoaded(environmentId)) return "offline";
    return threadTriagePermitted(environmentId) ? null : "not-allowed";
  },
  replyRead: (thread) => {
    const key = replyAskKey(thread);
    const record = useReplyAsksStore.getState().records[key];
    return (
      useOpenQuestions.getState().allByThread.has(key) ||
      !needsReplyRead(thread, record?.unread ? undefined : record)
    );
  },
  readThread: ({ environmentId, id: threadId }) => readThreadShell({ environmentId, threadId }),
  refusal: () => {
    const { following, takingOver } = useSpaceFollow.getState();
    return takingOver || (following && !useNeedSnoozes.getState().localOnly) ? "" : null;
  },
  save: changeNeedSnoozes,
  send: async (thread, until) => {
    const { environmentId, id: threadId } = thread;
    ThreadUndo.invalidate("snooze", keyOf(thread));
    const result = until
      ? await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.snooze,
          { environmentId, input: { threadId, snoozedUntil: until } },
          { reportFailure: false },
        )
      : await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.unsnooze,
          { environmentId, input: { threadId, reason: "user" } },
          { reportFailure: false },
        );
    if (result._tag !== "Success") return "failed";
    return ThreadUndo.queuedOnDevice(result.value) ? "queued" : "sent";
  },
  done: notifySnooze,
});

export function notifySnooze({ title, description, incomplete, undo }: SnoozeResult) {
  const toast = toastManager.add({
    type: incomplete ? "warning" : "success",
    title,
    description,
    ...(undo
      ? {
          actionProps: {
            children: "Undo",
            onClick: () => {
              toastManager.close(toast);
              void undo();
            },
          },
        }
      : {}),
  });
}
