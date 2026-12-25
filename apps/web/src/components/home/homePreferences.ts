// Client-only preferences for the custom Home page. Kept in localStorage, not server settings,
// so the official server never sees an unknown setting key.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  matchesKeybindingShortcut,
  parseKeybindingShortcut,
  type ShortcutEventLike,
} from "@t3tools/shared/keybindings";
import { create } from "zustand";

const OPEN_HOME_ON_START_KEY = "tkstang:home:open-on-start";
const OVERVIEW_THREAD_KEY = "tkstang:home:overview-thread";
const HOME_SHORTCUT_KEY = "tkstang:home:shortcut";

/** Free in T3's default keybindings; mod+0 is zoom reset. */
export const DEFAULT_HOME_SHORTCUT = "mod+shift+0";

// Copy, paste, undo and select all, which Home would take from every text field.
const EDITING_KEYS = new Set(["a", "c", "v", "x", "z"]);

/** The keys as a shortcut Home can use, or null: ⌘ or Ctrl with another key, or a function key. */
export function parseHomeShortcut(value: string) {
  const shortcut = parseKeybindingShortcut(value);
  if (!shortcut) return null;
  const usable =
    shortcut.modKey ||
    shortcut.metaKey ||
    shortcut.ctrlKey ||
    /^f([1-9]|1\d|2[0-4])$/.test(shortcut.key);
  const edits =
    EDITING_KEYS.has(shortcut.key) &&
    !shortcut.altKey &&
    (!shortcut.shiftKey || shortcut.key === "z");
  return usable && !edits ? shortcut : null;
}

function readHomeShortcut(): string {
  try {
    const value = localStorage.getItem(HOME_SHORTCUT_KEY);
    if (value !== null && parseHomeShortcut(value)) return value;
  } catch {}
  return DEFAULT_HOME_SHORTCUT;
}

/** The keys that open Home, chosen per device. */
export const useHomeShortcut = create<{ readonly keys: string }>(() => ({
  keys: readHomeShortcut(),
}));

export function setHomeShortcut(keys: string): void {
  try {
    if (keys === DEFAULT_HOME_SHORTCUT) localStorage.removeItem(HOME_SHORTCUT_KEY);
    else localStorage.setItem(HOME_SHORTCUT_KEY, keys);
  } catch {}
  useHomeShortcut.setState({ keys });
}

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

// Another window or tab changed a preference.
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === OVERVIEW_THREAD_KEY)
      useOverviewThread.setState({ thread: readOverviewThread() });
    if (event.key === HOME_SHORTCUT_KEY) useHomeShortcut.setState({ keys: readHomeShortcut() });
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

export function isHomeShortcut(
  event: ShortcutEventLike & Pick<KeyboardEvent, "isComposing" | "keyCode">,
  keys: string,
  platform: string,
): boolean {
  // An IME composition owns its keys (keyCode 229 covers browsers that report it before isComposing).
  if (event.isComposing || event.keyCode === 229) return false;
  const shortcut = parseHomeShortcut(keys);
  return shortcut !== null && matchesKeybindingShortcut(event, shortcut, platform);
}
