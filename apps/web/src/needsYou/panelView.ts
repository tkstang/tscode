// Custom (tkstang/needs-you-panel): whether several questions show as a list or one at a time, on this device.
import { create } from "zustand";

const VIEW_KEY = "tkstang:needs-you:one-at-a-time:v1";
/** Custom (tkstang/home-cards): in Home's Inbox, where they start one at a time. */
const INBOX_KEY = "tkstang:home:one-question-at-a-time";

function read(key: string, start: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? start : saved === "true";
  } catch {
    return start;
  }
}

export const usePanelView = create(() => ({
  oneAtATime: read(VIEW_KEY, false),
  inInbox: read(INBOX_KEY, true),
}));

export function setOneAtATime(oneAtATime: boolean, isInbox = false): void {
  usePanelView.setState(isInbox ? { inInbox: oneAtATime } : { oneAtATime });
  try {
    window.localStorage.setItem(isInbox ? INBOX_KEY : VIEW_KEY, String(oneAtATime));
  } catch {
    // The choice still holds until reload.
  }
}
