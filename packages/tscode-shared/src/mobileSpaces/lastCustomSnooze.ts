/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
export const LAST_ID = "last-custom";
const DAY_MS = 24 * 60 * 60_000;

export function customSnoozePreset(
  saved: string | null,
  now: Date,
  formatTime: (date: Date) => string,
  locale?: string,
): SnoozePreset | null {
  // oxlint-disable-next-line effecttsgo/global-date -- Format the saved instant in the local calendar.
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
