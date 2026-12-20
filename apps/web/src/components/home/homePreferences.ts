// Client-only preferences for the custom Home page. Kept in localStorage, not server settings,
// so the official server never sees an unknown setting key.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { create } from "zustand";

const OPEN_HOME_ON_START_KEY = "tkstang:home:open-on-start";
const OVERVIEW_THREAD_KEY = "tkstang:home:overview-thread";

export const HOME_SHORTCUT_LABEL = "⌘⇧0";

export function readOpenHomeOnStart(): boolean {
  try {
    return localStorage.getItem(OPEN_HOME_ON_START_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeOpenHomeOnStart(value: boolean): void {
  try {
    if (value) localStorage.setItem(OPEN_HOME_ON_START_KEY, "true");
    else localStorage.removeItem(OPEN_HOME_ON_START_KEY);
  } catch {}
}

export interface OverviewThread {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

function readOverviewThread(): OverviewThread | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(OVERVIEW_THREAD_KEY) ?? "null");
    if (
      typeof value === "object" &&
      value !== null &&
      "environmentId" in value &&
      "threadId" in value &&
      typeof value.environmentId === "string" &&
      typeof value.threadId === "string"
    )
      return {
        environmentId: value.environmentId as EnvironmentId,
        threadId: value.threadId as ThreadId,
      };
  } catch {}
  return null;
}

/** The thread whose latest reply Overview shows, chosen per device (Thomas, C2). */
export const useOverviewThread = create<{ readonly thread: OverviewThread | null }>(() => ({
  thread: readOverviewThread(),
}));

// Another window or tab changed the pick.
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === OVERVIEW_THREAD_KEY)
      useOverviewThread.setState({ thread: readOverviewThread() });
  });

export function setOverviewThread(thread: OverviewThread | null): void {
  try {
    if (thread) localStorage.setItem(OVERVIEW_THREAD_KEY, JSON.stringify(thread));
    else localStorage.removeItem(OVERVIEW_THREAD_KEY);
  } catch {}
  useOverviewThread.setState({ thread });
}

// The path this document loaded at, captured once by `startAppServices` right after the router
// reads the address. Route components load lazily (autoCodeSplitting), so only bootstrap code
// sees the document's own first location; a reload anywhere in the session is a new capture.
let documentStartPathname: string | null = null;

export function captureHomeStartupLocation(pathname: string): void {
  documentStartPathname ??= pathname;
}

// Set once the index route has made its startup decision in this document, whatever it was.
let startupDecisionMade = false;

export function markHomeStartupHandled(): void {
  startupDecisionMade = true;
}

/** This document's startup decision, read before `markHomeStartupHandled` consumes it. */
export function readHomeStartup(enabled: boolean): boolean {
  return isAppStartupLocation({
    enabled,
    handled: startupDecisionMade,
    documentStartPathname,
  });
}

/**
 * "Open on start" applies to app startup only: the document loaded at the index route (a fresh
 * launch or a reload there, wherever it sits in history), and only the first time the index
 * route decides. Reaching `/` later from another page keeps the normal draft landing.
 */
export function isAppStartupLocation(input: {
  readonly enabled: boolean;
  readonly handled: boolean;
  readonly documentStartPathname: string | null;
}): boolean {
  return input.enabled && !input.handled && input.documentStartPathname === "/";
}

/**
 * What the index route does at startup. Home only replaces the draft landing when a project
 * exists, so the no-projects setup screen is never hidden; until projects are known it waits.
 */
export function homeStartupAction(input: {
  readonly startup: boolean;
  readonly hasProjects: boolean;
  readonly bootstrapped: boolean;
}): "home" | "wait" | "landing" {
  if (!input.startup) return "landing";
  if (input.hasProjects) return "home";
  return input.bootstrapped ? "landing" : "wait";
}

/** Mod+Shift+0. Free in the 6042 default keybindings; mod+0 is zoom reset. */
export function isHomeShortcut(event: KeyboardEvent, isMac: boolean): boolean {
  // An IME composition owns its keys (keyCode 229 covers browsers that report it before isComposing).
  if (event.isComposing || event.keyCode === 229) return false;
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return mod && event.shiftKey && !event.altKey && (event.code === "Digit0" || event.key === "0");
}
