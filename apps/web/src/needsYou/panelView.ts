// Custom (tkstang/needs-you-panel): whether several questions show as a list or one at a time, on this device.
import { create } from "zustand";

const VIEW_KEY = "tkstang:needs-you:one-at-a-time:v1";

function read(): boolean {
  try {
    return window.localStorage.getItem(VIEW_KEY) === "true";
  } catch {
    return false;
  }
}

export const usePanelView = create<{ readonly oneAtATime: boolean }>(() => ({
  oneAtATime: read(),
}));

export function setOneAtATime(oneAtATime: boolean): void {
  usePanelView.setState({ oneAtATime });
  try {
    window.localStorage.setItem(VIEW_KEY, String(oneAtATime));
  } catch {
    // The choice still holds until reload.
  }
}
