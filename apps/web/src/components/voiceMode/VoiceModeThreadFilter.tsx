// Custom (tkstang/voice): gives voice the threads Home lists, so hidden ones aren't brought up.
// See fork/features/voice.md.
import { useEffect } from "react";

import { useHomeThreadFilter } from "../sidebar/spaces/useSidebarInboxThreads";
import { useVoiceMode, voiceActive } from "./voiceModeController";
import { setVoiceListedThreads } from "./voiceModeReads";
import { threadItemKey } from "./voiceReads.logic";

/** Mounted once for the page; the rules run here only while voice does. */
export function VoiceModeThreadFilter() {
  const { state } = useVoiceMode();
  return voiceActive(state) || state.state === "connecting" ? <ListedThreads /> : null;
}

function ListedThreads() {
  const { threads, filteredKeys, unjudgedEnvironmentIds } = useHomeThreadFilter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands Home's listed threads to the voice session, which runs outside React
  useEffect(() => {
    const unjudged = new Set(unjudgedEnvironmentIds);
    setVoiceListedThreads({
      unjudged,
      keys: new Set(
        threads
          .filter((thread) => !unjudged.has(thread.environmentId))
          .map((thread) => threadItemKey(thread.environmentId, thread.id))
          .filter((key) => !filteredKeys.has(key)),
      ),
    });
  }, [threads, filteredKeys, unjudgedEnvironmentIds]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the list with the session it was for
  useEffect(() => () => setVoiceListedThreads(undefined), []);
  return null;
}
