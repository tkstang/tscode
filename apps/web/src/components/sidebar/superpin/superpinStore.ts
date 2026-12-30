/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  placeSuperpin,
  MAX_SUPERPINS,
  parseSuperpins,
} from "@tscode/shared/mobile-spaces/superpins";
import * as Equal from "effect/Equal";
import { create } from "zustand";

import { toastManager } from "../../ui/toast";
import { refuseFollowedEdit } from "../spaces/spaceFollow";

const storageKey = "t3code:custom:superpins:v1";

function read() {
  const raw = window.localStorage.getItem(storageKey);
  if (raw === null) return null;
  try {
    return parseSuperpins(JSON.parse(raw))?.threadKeys ?? null;
  } catch {
    return null;
  }
}

function load() {
  try {
    return read() ?? [];
  } catch {
    return [];
  }
}

export const useSuperpins = create<{ readonly keys: readonly string[] }>(() => ({ keys: load() }));

export function isSuperpinned(key: string) {
  return useSuperpins.getState().keys.includes(key);
}

/** False only while nothing was ever superpinned here. */
export const hasSuperpins = () =>
  window.localStorage.getItem(storageKey) !== null || useSuperpins.getState().keys.length > 0;

export function storedSuperpins() {
  const stored = read();
  return Equal.equals(stored, useSuperpins.getState().keys) ? stored : null;
}

export function adoptSuperpins(keys: readonly string[]) {
  window.localStorage.setItem(storageKey, JSON.stringify({ version: 1, threadKeys: keys }));
  useSuperpins.setState({ keys });
}

function save(keys: readonly string[]) {
  if (refuseFollowedEdit()) return false;
  if (keys.length > MAX_SUPERPINS) {
    toastManager.add({
      type: "warning",
      title: "Unpin a thread first",
      description: "You can superpin up to 200 threads.",
    });
    return false;
  }
  try {
    adoptSuperpins(keys);
    return true;
  } catch {
    toastManager.add({ type: "error", title: "Could not save superpins on this device" });
    return false;
  }
}

export function superpinThread(key: string, before?: readonly string[]) {
  return isSuperpinned(key) || save(placeSuperpin(useSuperpins.getState().keys, key, before));
}

export function removeSuperpin(key: string) {
  const keys = useSuperpins.getState().keys;
  return !keys.includes(key) || save(keys.filter((k) => k !== key));
}

export function moveSuperpin(key: string, over: string) {
  const keys = [...useSuperpins.getState().keys];
  const from = keys.indexOf(key);
  const to = keys.indexOf(over);
  if (from < 0 || to < 0 || from === to) return;
  keys.splice(from, 1);
  keys.splice(to, 0, key);
  save(keys);
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) useSuperpins.setState({ keys: load() });
  });
}
