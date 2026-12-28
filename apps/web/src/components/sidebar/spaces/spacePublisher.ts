import { useEffect } from "react";
import { create } from "zustand";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  isClientSettingsHydrated,
  subscribeClientSettings,
  subscribeClientSettingsHydration,
} from "~/hooks/useSettings";
import { storedSuperpins, useSuperpins } from "../superpin/superpinStore";
import { storedGroupLinks, useGroupNestingStore } from "../nesting/groupNestingStore";
import { useSidebarSpacesStore, readSpaceSources } from "./sidebarSpacesStore";
import { readEditing, readFollowing } from "./spaceFollow";
import {
  publisherEndpoint,
  publishGroupLinks,
  publishSuperpins,
  publishSpaceSnapshot,
  storedSpaceSnapshot,
} from "./spacePublisher.logic";
import {
  forgetPublisherProfile,
  readPublisherProfile,
  savePublisherProfile,
} from "./spacePublisherProfile";

export const SPACE_PUBLISHER_STORAGE_KEY = "t3code:custom:space-publisher:v1";
const checkpoint = SPACE_PUBLISHER_STORAGE_KEY;
const pinsCheckpoint = "t3code:custom:space-publisher-superpins:v1";
const groupsCheckpoint = "t3code:custom:space-publisher-groups:v1";
type Status =
  | "off"
  | "waiting"
  | "incomplete"
  | "empty"
  | "publishing"
  | "published"
  | "unavailable"
  | "rejected"
  | "storage"
  | "invalid"
  | "oversized"
  | "unsupported";

export const usePublisherStatus = create<{ enabled: boolean; status: Status }>(() => ({
  enabled: false,
  status: "off",
}));

function status(next: Status) {
  usePublisherStatus.setState({ status: next });
}

let schedule: ((force: boolean) => void) | undefined;
let stop: (() => void) | undefined;

function retrySpacePublishing() {
  if (!isClientSettingsHydrated()) {
    void ensureClientSettingsHydrated().catch(() => status("waiting"));
  }
  schedule?.(false);
}

export function republishSpaces() {
  schedule?.(true);
}

export async function configureSpacePublisher(config: { endpoint: string; token: string } | null) {
  const endpoint = config && publisherEndpoint(config.endpoint.trim());
  if (config && (!endpoint || !/^[a-zA-Z0-9._~+/-]+=*$/.test(config.token))) {
    status("invalid");
    return;
  }
  try {
    if (!config) stop?.();
    await navigator.locks.request(checkpoint, async () => {
      if (config && endpoint) {
        if (window.localStorage.getItem(checkpoint) !== null) return;
        // One Mac publishes, follows (tkstang/follow-spaces) or edits (tkstang/edit-spaces); they
        // share the profile.
        if (readFollowing() !== null || readEditing()) return;
        await savePublisherProfile(endpoint, config.token);
        try {
          window.localStorage.setItem(checkpoint, "new");
        } catch {
          await forgetPublisherProfile();
          throw new Error("Publisher settings unavailable");
        }
      } else {
        await forgetPublisherProfile();
        window.localStorage.removeItem(checkpoint);
        window.localStorage.removeItem(groupsCheckpoint);
        window.localStorage.removeItem(pinsCheckpoint);
      }
    });
    refresh();
  } catch {
    status("storage");
  }
}

function refresh() {
  stop?.();
  let enabled: boolean;
  try {
    enabled = window.localStorage.getItem(checkpoint) !== null;
  } catch {
    status("storage");
    return;
  }
  usePublisherStatus.setState({ enabled, status: enabled ? "waiting" : "off" });
  if (!enabled) return;

  const lifetime = new AbortController();
  const { signal } = lifetime;
  let timer: ReturnType<typeof setTimeout>;
  let revision = 0;
  let force = false;

  async function publish(current: number) {
    const stale = () => signal.aborted || revision !== current;
    if (stale()) return;
    const last = window.localStorage.getItem(checkpoint);
    if (last === null) return;
    if (!/^(?:new|pending|[0-9a-f]{64})$/.test(last)) return status("storage");
    if (!isClientSettingsHydrated()) return status("waiting");
    const state = useSidebarSpacesStore.getState();
    if (!state.removedLast && !state.spaces.some((space) => !space.temporary))
      return status("empty");
    const snapshot = storedSpaceSnapshot(state, readSpaceSources(), getClientSettings());
    if (!snapshot) return status("incomplete");

    const forced = force;
    const attempt = (key: string, last: string) => ({
      last,
      force: forced,
      readProfile: readPublisherProfile,
      save: (next: string) => window.localStorage.setItem(key, next),
      signal,
      stale,
      sending: () => {
        force = false;
        status("publishing");
      },
    });
    let result: Status | null = await publishSpaceSnapshot(snapshot, attempt(checkpoint, last));
    const lastLinks = window.localStorage.getItem(groupsCheckpoint) ?? "new";
    if (result === "published" && !stale()) {
      const links = storedGroupLinks();
      if (links) result = await publishGroupLinks(links, attempt(groupsCheckpoint, lastLinks));
      else if (lastLinks !== "new") result = "incomplete";
    }
    if (result === "published" && !stale()) {
      const lastPins = window.localStorage.getItem(pinsCheckpoint) ?? "new";
      const pins = storedSuperpins();
      if (pins) result = await publishSuperpins(pins, attempt(pinsCheckpoint, lastPins));
      else if (lastPins !== "new") result = "incomplete";
    }
    if (stale() || !result) return;
    status(result);
    if (result === "unavailable" || result === "rejected") {
      timer = setTimeout(changed, 30_000);
    }
  }

  function changed() {
    clearTimeout(timer);
    const current = ++revision;
    timer = setTimeout(() => {
      void navigator.locks
        .request(checkpoint, { signal }, () => publish(current))
        .catch(() => {
          if (!signal.aborted && revision === current) status("storage");
        });
    }, 500);
  }

  const unsubscribe = [
    useSidebarSpacesStore.subscribe(changed),
    useGroupNestingStore.subscribe(changed),
    useSuperpins.subscribe(changed),
    subscribeClientSettings(changed),
    subscribeClientSettingsHydration(changed),
  ];
  window.addEventListener("online", retrySpacePublishing, { signal });
  window.addEventListener("focus", retrySpacePublishing, { signal });
  const resume = window.desktopBridge?.onSystemResume?.(retrySpacePublishing);
  schedule = (manual) => {
    force ||= manual;
    changed();
  };
  stop = () => {
    lifetime.abort();
    clearTimeout(timer);
    for (const dispose of unsubscribe) dispose();
    resume?.();
    schedule = undefined;
    stop = undefined;
  };
  changed();
}

export function SpacePublisher() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own publishing subscriptions for the authenticated app lifetime
  useEffect(() => {
    if (!window.isSecureContext || !navigator.locks) {
      status("unsupported");
      return;
    }
    refresh();
    const storage = (event: StorageEvent) => {
      if (
        event.key === null ||
        (event.key === checkpoint && (!event.newValue || event.newValue === "new"))
      ) {
        refresh();
      }
    };
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      stop?.();
    };
  }, []);
  return null;
}
