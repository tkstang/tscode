// Custom (tkstang/side-panel): the way back to the last thread, and out of it to a new one.
import { create } from "zustand";

const LAST_PATH_KEY = "tscode:side-panel:last-path";

export const usePanelStart = create<{
  /** T3 left the reopened thread for the start page, because it no longer exists. */
  readonly lastThreadGone: boolean;
  /** Moves with every New chat, so the start page starts over even when it is already open. */
  readonly attempt: number;
}>(() => ({ lastThreadGone: false, attempt: 0 }));

let taken = false;
/** The thread this load came back to, until the user goes anywhere else. */
let reopened: { readonly path: string; shown: boolean } | null = null;

/** Where the panel was when it closed. Answers once per load. */
export function takeLastPanelPath(): string | null {
  if (taken) return null;
  taken = true;
  try {
    const path = localStorage.getItem(LAST_PATH_KEY);
    // A draft that was sent or discarded is nothing to report.
    if (path !== null && !path.startsWith("/draft/")) reopened = { path, shown: false };
    return path;
  } catch {
    return null;
  }
}

/** Called for every page the panel shows. */
export function notePanelPath(path: string, isThread: boolean): void {
  if (path === reopened?.path) reopened.shown = true;
  else if (path !== "/") reopened = null;
  else if (reopened?.shown) usePanelStart.setState({ lastThreadGone: true });
  if (!isThread) return;
  taken = true;
  try {
    localStorage.setItem(LAST_PATH_KEY, path);
  } catch {
    // Without storage the panel opens on a new chat.
  }
}

/** Goes to the start page, which opens a new thread in the chosen place. */
export function openPanelNewChat(): void {
  taken = true;
  reopened = null;
  usePanelStart.setState(({ attempt }) => ({ lastThreadGone: false, attempt: attempt + 1 }));
  window.location.hash = "#/";
}
