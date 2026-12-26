// Custom (tkstang/voice): the page's one voice mode, on the web client's audio, storage and state.
// See fork/features/voice.md.
import { useSyncExternalStore } from "react";

import {
  fetchSessionKey,
  sendVoiceFeedback,
} from "@t3tools/client-runtime/voice-mode/keyEndpoint.logic";
import { browserRealtime } from "@t3tools/client-runtime/voice-mode/realtimeSocket";
import { createVoiceMode, type VoiceModeView } from "@t3tools/client-runtime/voice-mode/voiceMode";
import { randomUUID } from "../../lib/utils";
import { voiceClock } from "./voiceClock";
import { startVoiceAudio } from "./voiceModeAudio";
import { voiceModeLaunch } from "./voiceModeLaunch";
import { recordVoiceMeasures } from "./voiceModeMeasures";
import { onVoiceThreadsChanged, scopedVoiceReads } from "./voiceModeReads";
import { voiceModeSender } from "./voiceModeSender";
import { voiceFeedbackStore, voiceTalkStore } from "./voiceTalkStore";
import { readVoiceModeSettings } from "./voiceModeSettings";

export { voiceActive } from "@t3tools/client-runtime/voice-mode/voiceMode";

export const voiceMode = createVoiceMode({
  now: voiceClock,
  connect: browserRealtime,
  key: () => fetchSessionKey(readVoiceModeSettings()),
  skills: () => readVoiceModeSettings().skills,
  startAudio: startVoiceAudio,
  microphoneDenied: (error) => error instanceof DOMException && error.name === "NotAllowedError",
  reads: scopedVoiceReads,
  onThreadsChanged: onVoiceThreadsChanged,
  sender: voiceModeSender,
  launch: voiceModeLaunch,
  recordMeasures: recordVoiceMeasures,
  talks: voiceTalkStore,
  feedback: {
    newId: randomUUID,
    destination: async () => readVoiceModeSettings().endpoint || undefined,
    send: async (report, to) => {
      const settings = readVoiceModeSettings();
      return settings.endpoint === to && sendVoiceFeedback(settings, { ...report, client: "web" });
    },
    store: voiceFeedbackStore,
  },
});

export const voiceModeRunning = voiceMode.running;

export function useVoiceMode(): VoiceModeView {
  return useSyncExternalStore(voiceMode.subscribe, voiceMode.view);
}
