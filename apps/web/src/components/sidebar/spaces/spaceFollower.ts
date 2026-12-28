import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import * as Equal from "effect/Equal";
import { useEffect } from "react";

import {
  ensureClientSettingsHydrated,
  getClientSettings,
  isClientSettingsHydrated,
  persistClientSettingsUpdate,
} from "~/hooks/useSettings";
import { randomUUID } from "~/lib/utils";
import { adoptSuperpins, storedSuperpins } from "../superpin/superpinStore";
import { adoptGroupLinks, storedGroupLinks } from "../nesting/groupNestingStore";
import { adoptFollowedSpaces, readSpaceSources, useSidebarSpacesStore } from "./sidebarSpacesStore";
import {
  FOLLOW_SPACES_STORAGE_KEY,
  readEditing,
  readFollowing,
  useSpaceFollow,
  type FollowStatus,
} from "./spaceFollow";
import { fetchPublishedSpaces, type PublishedSpaces } from "./spaceFollower.logic";
import { publisherEndpoint, storedSpaceSnapshot } from "./spacePublisher.logic";
import { SPACE_PUBLISHER_STORAGE_KEY } from "./spacePublisher";
import {
  forgetPublisherProfile,
  readPublisherProfile,
  savePublisherProfile,
} from "./spacePublisherProfile";

const REFRESH_MS = 60_000;

let stop: (() => void) | undefined;
let refreshNow: (() => void) | undefined;

function status(next: FollowStatus) {
  useSpaceFollow.setState({ status: next });
}

export function refreshFollowedSpaces() {
  refreshNow?.();
}

/** Follows the Mac that publishes to this service, or stops for null and keeps the last copy. */
export async function configureSpaceFollower(config: { endpoint: string; token: string } | null) {
  const endpoint = config && publisherEndpoint(config.endpoint);
  if (config && (!endpoint || !/^[a-zA-Z0-9._~+/-]+=*$/.test(config.token))) {
    status("invalid");
    return;
  }
  stop?.();
  let failed = false;
  try {
    // The publisher's lock and profile: one Mac publishes, follows or edits, never two of them.
    await navigator.locks.request(SPACE_PUBLISHER_STORAGE_KEY, async () => {
      if (window.localStorage.getItem(SPACE_PUBLISHER_STORAGE_KEY) !== null) return;
      if (readEditing()) return;
      if (!config || !endpoint) {
        window.localStorage.removeItem(FOLLOW_SPACES_STORAGE_KEY);
        await forgetPublisherProfile();
      } else if (!readFollowing()) {
        await savePublisherProfile(endpoint, config.token);
        try {
          window.localStorage.setItem(FOLLOW_SPACES_STORAGE_KEY, randomUUID());
        } catch (error) {
          await forgetPublisherProfile();
          throw error;
        }
      }
    });
  } catch {
    failed = true;
  }
  restart();
  if (failed) status("storage");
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

function restart() {
  stop?.();
  const started = readFollowing();
  useSpaceFollow.setState({
    following: started !== null,
    status: started === null ? "off" : "waiting",
  });
  if (started === null) return;

  const lifetime = new AbortController();
  const { signal } = lifetime;
  let busy = false;

  async function refresh() {
    if (busy || signal.aborted) return;
    busy = true;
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
    } finally {
      busy = false;
    }
  }

  refreshNow = () => void refresh();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") void refresh();
  }, REFRESH_MS);
  window.addEventListener("online", refreshNow, { signal });
  window.addEventListener("focus", refreshNow, { signal });
  const resume = window.desktopBridge?.onSystemResume?.(refreshNow);
  stop = () => {
    lifetime.abort();
    clearInterval(timer);
    resume?.();
    refreshNow = undefined;
    stop = undefined;
  };
  void refresh();
}

export function SpaceFollower() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own the follower's timer and window events for the authenticated app lifetime
  useEffect(() => {
    if (!window.isSecureContext || !navigator.locks) return;
    restart();
    const storage = (event: StorageEvent) => {
      if (event.key === null || event.key === FOLLOW_SPACES_STORAGE_KEY) restart();
    };
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      stop?.();
    };
  }, []);
  return null;
}
