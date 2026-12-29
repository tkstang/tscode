/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/voice): the waveform icon beside Home in the sidebar footer. See
// fork/features/voice.md.
import { AudioWaveformIcon } from "lucide-react";
import { useId, useSyncExternalStore } from "react";

import type { SidebarIconProps } from "../sidebar/icons/SidebarIcons";
import { voiceActive, voiceMode } from "./voiceModeController";
import { VOICE_MODE_SHORTCUT_LABEL } from "./voiceModeShortcut.logic";

// Text, so captions during a talk don't render the footer.
const readStatus = () => {
  const { state } = voiceMode.view();
  if (state.state === "connecting") return "connecting";
  return !voiceActive(state) ? "off" : state.muted ? "muted" : "live";
};
const DOTS = { connecting: "bg-info", muted: "bg-muted-foreground", live: "bg-success" };

export function useVoiceModeIcon(): SidebarIconProps {
  const control = useId();
  const status = useSyncExternalStore(voiceMode.subscribe, readStatus);
  const on = status !== "off";
  return {
    id: "voice",
    icon: <AudioWaveformIcon />,
    name: on ? "End voice" : "Voice",
    label: on ? "End voice" : "Start voice",
    tooltip: `${on ? "End voice" : "Voice"} · ${VOICE_MODE_SHORTCUT_LABEL}${voiceMode.canSwitch ? (on ? " · Double-tap to switch" : " · Double-tap for voice only") : ""}`,
    mark: on ? { dot: DOTS[status] } : null,
    pressed: on,
    active: on && status !== "connecting",
    onClick: () => voiceMode.tap(undefined, control),
  };
}
