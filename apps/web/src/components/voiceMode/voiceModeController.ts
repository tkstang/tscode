// Custom (tkstang/voice): the page's one voice mode, on the web client's audio, storage and state.
// See fork/features/voice.md.
import { useSyncExternalStore } from "react";

import { fetchSessionKey, sendVoiceFeedback } from "@tscode/shared/voice-mode/keyEndpoint.logic";
import { browserRealtime } from "@tscode/shared/voice-mode/realtimeSocket";
import { createVoiceMode, type VoiceModeView } from "@tscode/shared/voice-mode/voiceMode";
import { randomUUID } from "../../lib/utils";
import { voiceHands } from "./voiceHands";
import { voiceClock } from "./voiceClock";
import { startVoiceOnly } from "./voiceOnly";
import { startVoiceAudio, voiceMicrophone } from "./voiceModeAudio";
import { voiceModeLaunch } from "./voiceModeLaunch";
import { recordVoiceMeasures } from "./voiceModeMeasures";
import { voiceOpenThread } from "./voiceModeOpenThread";
import { onVoiceThreadsChanged, scopedVoiceReads } from "./voiceModeReads";
import { voiceModeSender } from "./voiceModeSender";
import { voiceFeedbackStore, voiceTalkStore } from "./voiceTalkStore";
import { readVoiceModeSettings } from "./voiceModeSettings";

export { voiceActive } from "@tscode/shared/voice-mode/voiceMode";

const mac =
  typeof navigator !== "undefined" &&
  /^Mac/.test(navigator.platform) &&
  navigator.maxTouchPoints < 2;

export const voiceMode = createVoiceMode({
  ...(mac && {
    voiceOnly: (options) => startVoiceOnly(options, readVoiceModeSettings(), voiceMicrophone),
  }),
  now: voiceClock,
  connect: browserRealtime,
  key: () => fetchSessionKey(readVoiceModeSettings()),
  skills: () => readVoiceModeSettings().skills,
  startAudio: startVoiceAudio,
  microphoneDenied: (error) => error instanceof DOMException && error.name === "NotAllowedError",
  reads: scopedVoiceReads,
  onThreadsChanged: onVoiceThreadsChanged,
  openThread: voiceOpenThread,
  sender: voiceModeSender,
  hands: voiceHands,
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
