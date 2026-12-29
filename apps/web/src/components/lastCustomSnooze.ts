// Custom (tkstang/snooze-last): the last time picked in Custom…, offered again while it is ahead.
import { customSnoozePreset, LAST_ID } from "@tscode/shared/mobile-spaces/lastCustomSnooze";
import type { SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";

const KEY = "tkstang:snooze:last";

export const isLastCustomSnooze = (preset: SnoozePreset) => preset.id === LAST_ID;

/** Last sits with Custom… under one line, so Custom… draws its own only without it. */
export const customSnoozeNeedsSeparator = (presets: ReadonlyArray<SnoozePreset>) =>
  presets.length > 0 && !presets.some(isLastCustomSnooze);

export function rememberCustomSnooze(snoozedUntil: string): void {
  try {
    localStorage.setItem(KEY, snoozedUntil);
  } catch {}
}

export function lastCustomSnooze(
  now: Date,
  formatTime: (date: Date) => string,
  locale: string | undefined,
): SnoozePreset | null {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {}
  return customSnoozePreset(saved, now, formatTime, locale);
}
