// Custom (tkstang/side-panel): what a thread started from the side panel gets on its first send.
import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import type { AtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { isExtensionPage } from "./extensionPage";
import { readPanelSettings, setAwaitingTitle } from "./panelSettings";
import { withPanelInstructions } from "./panelThreads.logic";

interface StartTurnTarget {
  readonly environmentId: EnvironmentId;
  readonly input: StartThreadTurnInput;
}

/** A new thread's first message gets the instructions, and its title the prefix later. */
function preparePanelThread(target: StartTurnTarget): StartTurnTarget {
  const { environmentId, input } = target;
  if (input.bootstrap?.createThread === undefined) return target;
  const settings = readPanelSettings();
  const { threadId } = input;
  const prefix = settings.titlePrefix.trim();
  // Saved before the send, so closing the panel right after it loses nothing. Without a prefix, or
  // for a thread T3 writes no title for, one that a failed first send left behind goes.
  setAwaitingTitle(
    threadId,
    prefix === "" || input.titleSeed === undefined
      ? null
      : { environmentId, threadId, prefix, startedAt: Date.now() },
  );
  const message = withPanelInstructions(input.message, settings.instructions);
  return { environmentId, input: { ...input, message } };
}

/** Wraps T3's one send command, so every way to start a thread is covered. */
export function withPanelThreadStart<
  A,
  E,
  Commands extends { readonly startTurn: AtomCommand<StartTurnTarget, A, E> },
>(commands: Commands): Commands {
  if (!isExtensionPage) return commands;
  const { startTurn } = commands;
  return {
    ...commands,
    startTurn: {
      label: startTurn.label,
      run: (registry, target) => startTurn.run(registry, preparePanelThread(target)),
    },
  };
}
