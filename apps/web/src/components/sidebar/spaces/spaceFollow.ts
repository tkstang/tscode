/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { create } from "zustand";

import { toastManager } from "../../ui/toast";

/**
 * Custom (tkstang/follow-spaces): whether this Mac copies its Spaces from the one that publishes
 * them. Kept apart from the follower so the stores it writes to can ask before they take an edit.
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

/** When this Mac follows another, an id for the time since it started, else null. */
export function readFollowing(): string | null {
  try {
    return window.localStorage.getItem(FOLLOW_SPACES_STORAGE_KEY);
  } catch {
    return null;
  }
}

export const useSpaceFollow = create<{
  readonly following: boolean;
  readonly status: FollowStatus;
}>(() => {
  const following = readFollowing() !== null;
  return { following, status: following ? "waiting" : "off" };
});

/** True, with a notice, when an edit has to be made on the Mac this one follows. */
export function refuseFollowedEdit(): boolean {
  if (!useSpaceFollow.getState().following) return false;
  toastManager.add({
    id: "followed-spaces",
    type: "info",
    title: "Change this on the Mac you follow",
    description:
      "This Mac copies its Spaces, hidden items, groups inside groups and superpins. To edit them here, stop following in Settings › Spaces.",
  });
  return true;
}
