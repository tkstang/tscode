// Custom (tkstang/voice): gives voice the threads Home lists, so hidden ones aren't brought up.
// See fork/features/voice.md.
import { useEffect, useEffectEvent } from "react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useQuietThreadShellSelector } from "../../state/entities";
import { useMarkThreadVisited } from "../../hooks/useThreadActions";
import { useVoiceModeSettings } from "./voiceModeSettings";

import { useHomeThreadFilter } from "../sidebar/spaces/useSidebarInboxThreads";
import { useVoiceMode, voiceActive, voiceMode } from "./voiceModeController";
import { threadItemKey } from "@tscode/shared/voice-mode/voiceReads.logic";

/** Mounted once for the page; the rules run here only while voice does. */
export function VoiceModeThreadFilter() {
  const { state } = useVoiceMode();
  const { hands } = useVoiceModeSettings();
  const ref = hands ? scopeThreadRef(hands.environmentId, hands.threadId) : null;
  const completedAt = useQuietThreadShellSelector(ref, (thread) => {
    if (
      !thread ||
      thread.providerInstanceId !== hands?.instanceId ||
      thread.latestRun?.status !== "completed"
    )
      return null;
    const at = thread.latestRun.completedAt;
    return at && (!thread.lastVisitedAt || Date.parse(thread.lastVisitedAt) < Date.parse(at))
      ? at
      : null;
  });
  const visit = useEffectEvent(useMarkThreadVisited());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the helper delivers its answer through voice, including when the chat isn't on screen
  useEffect(() => {
    if (ref && completedAt) visit(ref, completedAt);
  }, [ref, completedAt]);
  return voiceActive(state) || state.state === "connecting" ? <ListedThreads /> : null;
}

function ListedThreads() {
  const { threads, filteredKeys } = useHomeThreadFilter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands Home's listed threads to the voice session, which runs outside React
  useEffect(() => {
    voiceMode.setListed(
      new Set(
        threads
          .map((thread) => threadItemKey(thread.environmentId, thread.id))
          .filter((key) => !filteredKeys.has(key)),
      ),
    );
  }, [threads, filteredKeys]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the list with the session it was for
  useEffect(() => () => voiceMode.setListed(undefined), []);
  return null;
}
