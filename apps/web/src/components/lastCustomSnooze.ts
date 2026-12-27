/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/snooze-last): the last time picked in Custom…, offered again while it is ahead.
import type { SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";

const KEY = "tkstang:snooze:last";
const LAST_ID = "last-custom";
const DAY_MS = 24 * 60 * 60_000;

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
  const wake = new Date(saved ?? NaN);
  // Also false for an unreadable date.
  if (!(wake.getTime() > now.getTime())) return null;
  // A weekday alone is ambiguous from a week out, so those name the date too.
  const day: Intl.DateTimeFormatOptions =
    wake.getTime() - now.getTime() < 6 * DAY_MS
      ? { weekday: "short" }
      : {
          month: "short",
          day: "numeric",
          year: wake.getFullYear() === now.getFullYear() ? undefined : "numeric",
        };
  const time = formatTime(wake);
  return {
    id: LAST_ID,
    label: "Last",
    whenLabel:
      wake.toDateString() === now.toDateString()
        ? time
        : `${wake.toLocaleDateString(locale, day)} ${time}`,
    snoozedUntil: wake.toISOString(),
  };
}
