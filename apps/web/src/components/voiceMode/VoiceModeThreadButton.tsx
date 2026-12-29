/* oxlint-disable t3code/no-untranslated-copy -- personal English-only customization */
// Custom (tkstang/voice): talk about this thread, beside the composer's dictation mic (decision V7).
// See fork/features/voice.md.
import { useId } from "react";
import { AudioWaveformIcon } from "lucide-react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useVoiceMode, voiceActive, voiceMode } from "./voiceModeController";
import { threadItemKey } from "@tscode/shared/voice-mode/voiceReads.logic";

export function VoiceModeThreadButton(props: {
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
}) {
  const { state, about } = useVoiceMode();
  const control = useId();
  const running = voiceActive(state);
  const here = running && about?.key === threadItemKey(props.environmentId, props.threadId);
  const label = here
    ? "End voice about this thread"
    : running
      ? "A voice session is already running"
      : "Talk about this thread";
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="icon-sm"
          variant={here ? "secondary" : "ghost"}
          aria-label={label}
          aria-pressed={here}
          className="shrink-0"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => voiceMode.tap(props, control)}
        >
          <AudioWaveformIcon />
        </Button>
      }
      label={
        !voiceMode.canSwitch
          ? label
          : running && !here
            ? "One tap leaves the call alone · Double-tap to switch modes"
            : `${label} · ${running ? "Double-tap to switch" : "Double-tap for voice only"}`
      }
    />
  );
}
