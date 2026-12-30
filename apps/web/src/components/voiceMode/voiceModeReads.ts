// Custom (tkstang/voice): the web client's T3 state for voice's reads. See fork/features/voice.md.
import { createVoiceReads } from "@tscode/shared/voice-mode/reads";
import type { VoiceMachine } from "@tscode/shared/voice-mode/voiceReads.logic";

import { connectionAtomRuntime } from "../../connection/runtime";
import { markHeldNeeds } from "../sidebar/spaces/heldNeeds.logic";
import { readHeldNeeds } from "../sidebar/spaces/heldNeeds";
import { useOpenQuestions } from "../../needsYou/openQuestions";
import { markThread } from "../../replyAsks/replyAsks.logic";
import { readReplyAsks } from "../../replyAsks/replyAsksStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readProjects, readVisibleThreadShells } from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { environmentThreadShells } from "../../state/threads";
import { environmentSummaries } from "../../state/presentation";
import { resolveEnvironmentNickname } from "../sidebar/spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";

function machines(): VoiceMachine[] {
  const nicknames = useSidebarSpacesStore.getState().environmentNicknames;
  return appAtomRegistry
    .get(environmentSummaries.environmentsAtom)
    .filter((summary) => summary.isEnabled)
    .map((summary) => ({
      environmentId: summary.environmentId,
      label: resolveEnvironmentNickname(nicknames, summary.environmentId, summary.environmentLabel),
      connected: summary.connectionState === "connected",
      expectedOffline: summary.isExpectedOffline === true,
    }));
}

/** Every environment's sidebar name, disabled and offline ones too. */
export function allMachineLabels(): { readonly environmentId: string; readonly label: string }[] {
  const nicknames = useSidebarSpacesStore.getState().environmentNicknames;
  return appAtomRegistry.get(environmentSummaries.environmentsAtom).map((summary) => ({
    environmentId: summary.environmentId,
    label: resolveEnvironmentNickname(nicknames, summary.environmentId, summary.environmentLabel),
  }));
}

/** Calls `listener` whenever the threads `reachable` reads, or the machines, change. */
export function onVoiceThreadsChanged(listener: () => void): () => void {
  const stops = [
    appAtomRegistry.subscribe(environmentThreadShells.visibleThreadShellsAtom, listener),
    appAtomRegistry.subscribe(environmentSummaries.environmentsAtom, listener),
  ];
  return () => stops.forEach((stop) => stop());
}

function voiceShells() {
  const shells = markHeldNeeds(readVisibleThreadShells(), readHeldNeeds(appAtomRegistry));
  const { byThread, allByThread } = useOpenQuestions.getState();
  if (byThread.size === allByThread.size) return shells;
  // Voice reads questions separately. Carry a snoozed one through the finished list and watches.
  const marked = shells.map((thread) => {
    const key = thread.environmentId + ":" + thread.id;
    const all = allByThread.get(key);
    return thread.needsHeld || !all || byThread.has(key)
      ? thread
      : markThread(thread, undefined, all, undefined);
  });
  return marked.some((thread, i) => thread !== shells[i]) ? marked : shells;
}

export const { read: readVoiceThread, scoped: scopedVoiceReads } = createVoiceReads({
  registry: appAtomRegistry,
  runtime: connectionAtomRuntime,
  threadSearch: orchestrationEnvironment.threadSearch,
  machines,
  projects: readProjects,
  shells: voiceShells,
  replies: () => readReplyAsks(voiceShells()),
});
