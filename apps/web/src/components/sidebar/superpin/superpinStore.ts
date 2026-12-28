/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { MAX_SUPERPINS, parseSuperpins } from "@tscode/shared/mobile-spaces/superpins";
import * as Equal from "effect/Equal";
import { create } from "zustand";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";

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

export function superpinThread(key: string) {
  if (isSuperpinned(key)) return;
  if (save([...useSuperpins.getState().keys, key])) ThreadUndo.invalidate("pin", key);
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

/** Puts a superpin back where it is now, once it was taken away with its pin (tkstang/thread-nesting). */
export function superpinRestorer(key: string) {
  const { keys } = useSuperpins.getState();
  const at = keys.indexOf(key);
  return () => {
    if (at < 0 || isSuperpinned(key)) return;
    const next = keys.slice(at + 1).find(isSuperpinned);
    superpinThread(key);
    if (next !== undefined) moveSuperpin(key, next);
  };
}

/** Undo just this removal, even if other unpins in the same batch finish in a different order. */
export function removeSuperpin(key: string) {
  const before = useSuperpins.getState().keys;
  if (!before.includes(key) || !save(before.filter((k) => k !== key))) return null;
  return () => {
    const keys = [...useSuperpins.getState().keys];
    if (keys.includes(key)) return true;
    const after = before.slice(before.indexOf(key) + 1);
    const next = keys.findIndex((k) => after.includes(k));
    keys.splice(next < 0 ? keys.length : next, 0, key);
    return save(keys);
  };
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) useSuperpins.setState({ keys: load() });
  });
}
