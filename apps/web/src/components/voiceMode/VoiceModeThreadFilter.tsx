// Custom (tkstang/voice): gives voice the threads Home lists, so hidden ones aren't brought up.
// See fork/features/voice.md.
import { useEffect } from "react";

import { useHomeThreadFilter } from "../sidebar/spaces/useSidebarInboxThreads";
import { useVoiceMode, voiceActive, voiceMode } from "./voiceModeController";
import { threadItemKey } from "@t3tools/client-runtime/voice-mode/voiceReads.logic";

/** Mounted once for the page; the rules run here only while voice does. */
export function VoiceModeThreadFilter() {
  const { state } = useVoiceMode();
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
