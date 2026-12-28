// Custom (tkstang/side-panel): puts the title prefix on threads started from the side panel.
import { createEnvironmentRpcCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadShells, threadEnvironment } from "../state/threads";
import { type AwaitingTitle, readAwaitingTitle, setAwaitingTitle } from "./panelSettings";
import { prefixedTitle } from "./panelThreads.logic";

// No fields: the thread's own record, which alone says whether the user renamed it.
const readThreadRecord = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "side-panel-thread-title",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
});

async function prefixTitle(entry: AwaitingTitle): Promise<void> {
  const { environmentId, threadId } = entry;
  const options = { reportFailure: false };
  const record = await runAtomCommand(
    appAtomRegistry,
    readThreadRecord,
    { environmentId, input: { threadId, fields: [] } },
    options,
  );
  // Asked again when the thread changes, or the next time the panel opens.
  if (record._tag !== "Success") return;
  const next = prefixedTitle(record.value.thread, entry.prefix);
  if (next === "wait") return;
  if (next !== "leave") {
    const renamed = await runAtomCommand(
      appAtomRegistry,
      threadEnvironment.updateMetadata,
      { environmentId, input: { threadId, title: next.title } },
      options,
    );
    if (renamed._tag !== "Success") return;
  }
  setAwaitingTitle(threadId, null);
}

/** Watches the threads that wait for a title, also ones from before the panel last closed. */
export function startTitlePrefixes(): void {
  const busy = new Set<string>();
  appAtomRegistry.subscribe(
    environmentThreadShells.quietThreadShellsAtom,
    (shells) => {
      for (const entry of readAwaitingTitle()) {
        const shell = shells.find(
          (candidate) =>
            candidate.environmentId === entry.environmentId && candidate.id === entry.threadId,
        );
        if (!shell || shell.titleRegeneration != null || busy.has(entry.threadId)) continue;
        busy.add(entry.threadId);
        void prefixTitle(entry).finally(() => busy.delete(entry.threadId));
      }
    },
    { immediate: true },
  );
}
