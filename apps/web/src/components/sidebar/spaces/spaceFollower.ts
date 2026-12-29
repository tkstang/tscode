import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import * as Equal from "effect/Equal";
import { useEffect } from "react";

import { startNestSync } from "../nesting/threadNestSync";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  isClientSettingsHydrated,
  persistClientSettingsUpdate,
} from "~/hooks/useSettings";
import { adoptSuperpins, storedSuperpins } from "../superpin/superpinStore";
import { adoptGroupLinks, storedGroupLinks } from "../nesting/groupNestingStore";
import { adoptFollowedSpaces, readSpaceSources, useSidebarSpacesStore } from "./sidebarSpacesStore";
import {
  FOLLOW_SPACES_STORAGE_KEY,
  readFollowing,
  useSpaceFollow,
  type FollowStatus,
} from "./spaceFollow";
import { fetchPublishedSpaces, type PublishedSpaces } from "./spaceFollower.logic";
import { storedSpaceSnapshot } from "./spacePublisher.logic";
import { forgetPublishing, readPublisherProfile, SPACES_LOCK } from "./spacePublisherProfile";

const REFRESH_MS = 60_000;

let stop: (() => void) | undefined;
let refreshNow: (() => Promise<void>) | undefined;

function status(next: FollowStatus) {
  useSpaceFollow.setState({ status: next });
}

/** Done once this Mac has what the service has, or the status says why not. */
export async function refreshFollowedSpaces() {
  await refreshNow?.();
}

/** Keeps the last copy, and the token. */
export async function stopFollowing() {
  await navigator.locks.request(SPACES_LOCK, async () => {
    window.localStorage.removeItem(FOLLOW_SPACES_STORAGE_KEY);
  });
  restartFollowing();
}

/** Whether storage holds the copy too, so a restart won't bring back what was here before. */
export function isSaved(
  { snapshot, links, superpins }: Omit<PublishedSpaces, "snapshot"> & Partial<PublishedSpaces>,
  settings: ProjectGroupingSettings = getClientSettings(),
) {
  const stored = storedSpaceSnapshot(
    useSidebarSpacesStore.getState(),
    readSpaceSources(),
    settings,
  );
  return (
    (!snapshot || Equal.equals(stored, snapshot)) &&
    (!links || Equal.equals(storedGroupLinks(), links.outer)) &&
    (!superpins || Equal.equals(storedSuperpins(), superpins.threadKeys))
  );
}

export function restartFollowing() {
  stop?.();
  const started = readFollowing();
  useSpaceFollow.setState({
    following: started !== null,
    status: started === null ? "off" : "waiting",
  });
  if (started === null) return;

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const syncNests = startNestSync(signal, started);
  let running: Promise<void> | null = null;

  async function refresh() {
    syncNests();
    try {
      if (!isClientSettingsHydrated()) {
        status("waiting");
        await ensureClientSettingsHydrated();
      }
      // One window at a time, so an answer that took long can't replace a newer one.
      await navigator.locks.request(FOLLOW_SPACES_STORAGE_KEY, { signal }, async () => {
        const profile = await readPublisherProfile();
        if (signal.aborted) return;
        if (!profile) return status("storage");
        if (useSpaceFollow.getState().status === "waiting") status("loading");
        const published = await fetchPublishedSpaces(profile, signal);
        // Another window may have stopped following, or started again elsewhere, meanwhile.
        if (signal.aborted || readFollowing() !== started) return;
        if (typeof published === "string") return status(published);
        const { snapshot, links, superpins } = published;
        // Also when only storage differs, as after a failed save, or for a first empty copy.
        if (isSaved(published)) return status("current");
        adoptFollowedSpaces(snapshot);
        if (links) adoptGroupLinks(links.outer);
        if (superpins) adoptSuperpins(superpins.threadKeys);
        const settings = getClientSettings();
        if (
          settings.sidebarProjectGroupingMode !== snapshot.projectGrouping ||
          !Equal.equals(settings.sidebarProjectGroupingOverrides, snapshot.projectGroupingOverrides)
        ) {
          // Unlike updateClientSettings, this fails when it can't save.
          await persistClientSettingsUpdate((current) => ({
            ...current,
            sidebarProjectGroupingMode: snapshot.projectGrouping,
            sidebarProjectGroupingOverrides: snapshot.projectGroupingOverrides,
          }));
        }
        if (!signal.aborted) status(isSaved(published) ? "current" : "storage");
      });
    } catch {
      if (!signal.aborted) status("storage");
    }
  }

  const now = () =>
    (running ??= refresh().finally(() => {
      running = null;
    }));
  refreshNow = now;
  const wake = () => void now();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") wake();
  }, REFRESH_MS);
  window.addEventListener("online", wake, { signal });
  window.addEventListener("focus", wake, { signal });
  const resume = window.desktopBridge?.onSystemResume?.(wake);
  stop = () => {
    lifetime.abort();
    clearInterval(timer);
    resume?.();
    refreshNow = undefined;
    stop = undefined;
  };
  wake();
}

export function SpaceFollower() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own the follower's timer and window events for the authenticated app lifetime
  useEffect(() => {
    if (!window.isSecureContext || !navigator.locks) return;
    forgetPublishing();
    // Also when this Mac shares nothing, Settings shows whether a token is saved.
    void readPublisherProfile().catch(() => undefined);
    restartFollowing();
    const storage = (event: StorageEvent) => {
      if (event.key === null || event.key === FOLLOW_SPACES_STORAGE_KEY) restartFollowing();
    };
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      stop?.();
    };
  }, []);
  return null;
}
