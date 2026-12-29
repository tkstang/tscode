/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseEditingRecord, type EditingRecord } from "@tscode/shared/mobile-spaces/spaceEditing";
import * as Equal from "effect/Equal";
import { create } from "zustand";

import { toastManager } from "../../ui/toast";
import { readBackOwn } from "./spaceDots.logic";

/**
 * Custom (tkstang/follow-spaces): whether this Mac only copies the shared Spaces. Kept apart from the follower so the stores it writes to can ask before they take an edit.
 */
export const FOLLOW_SPACES_STORAGE_KEY = "t3code:custom:space-follower:v1";

export type FollowStatus =
  | "off"
  | "waiting"
  | "loading"
  | "current"
  | "empty"
  | "unavailable"
  | "rejected"
  | "damaged"
  | "storage"
  | "invalid";

export const followMessages: Record<FollowStatus, string> = {
  off: "This Mac doesn’t follow.",
  waiting: "Waiting for settings to load.",
  loading: "Getting the Spaces…",
  current: "Up to date. Checks every minute while this window is visible.",
  empty: "Nothing is shared there yet. Choose Edit on a Mac that has Spaces first.",
  unavailable: "Can’t reach the service.",
  rejected: "The service refused. Check its address and the token.",
  damaged: "This version can’t read the shared copy.",
  storage: "Can’t save or read what this Mac needs for following.",
  invalid:
    "Enter an HTTPS URL ending in /spaces without credentials, query or fragment, and a valid token. HTTP is allowed on loopback only.",
};

/**
 * When this Mac follows, an id for the time since it started, else null. Editing wins, so a switch
 * that is cut short never leaves both on.
 */
export function readFollowing(): string | null {
  if (readEditing()) return null;
  try {
    return window.localStorage.getItem(FOLLOW_SPACES_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Custom (tkstang/edit-spaces): what this Mac remembers while it edits the shared Spaces. */
export const EDIT_SPACES_STORAGE_KEY = "t3code:custom:space-editing:v1";

/** Null before editing was ever on here, or when the record is damaged. */
export function readEditingRecord(): EditingRecord | null {
  try {
    const record = parseEditingRecord(
      JSON.parse(window.localStorage.getItem(EDIT_SPACES_STORAGE_KEY) ?? "null"),
    );
    const own = record?.takeover?.own;
    return own && !Equal.equals(readBackOwn(own), own) ? null : record;
  } catch {
    return null;
  }
}

/** A damaged record counts as on, so nothing else starts beside it. */
export function readEditing(): boolean {
  try {
    if (window.localStorage.getItem(EDIT_SPACES_STORAGE_KEY) === null) return false;
  } catch {
    return false;
  }
  return readEditingRecord()?.on ?? true;
}

export const useSpaceFollow = create<{
  readonly following: boolean;
  readonly status: FollowStatus;
  /** While a copy replaces the one here, or editing is turned on or off, nothing can be changed. */
  readonly takingOver: boolean;
}>(() => {
  const following = readFollowing() !== null;
  return {
    following,
    status: following ? "waiting" : "off",
    // Also right after a start, until a takeover that was cut short is finished.
    takingOver: (readEditingRecord()?.takeover ?? null) !== null,
  };
});

/**
 * True, with a notice, when an edit has to be made on the Mac this one follows, or has to wait.
 * `own` is for what following leaves alone, such as a temporary Space.
 */
export function refuseFollowedEdit(own = false): boolean {
  const { following, takingOver } = useSpaceFollow.getState();
  if (takingOver) {
    toastManager.add({
      id: "followed-spaces",
      type: "info",
      title: "One moment, then try again",
      description: "This Mac hasn’t finished with your Spaces yet.",
    });
    return true;
  }
  if (own || !following) return false;
  toastManager.add({
    id: "followed-spaces",
    type: "info",
    title: "This Mac only follows",
    description:
      "Its Spaces, hidden items, groups inside groups and superpins come from your other devices. To change them here, choose Edit in Settings › Spaces › Share Spaces between your Macs. In a browser, choose Off.",
  });
  return true;
}
