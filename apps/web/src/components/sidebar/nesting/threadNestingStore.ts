import { create } from "zustand";

import { decodeNestingSettings, type NestingSettings } from "./threadNesting.logic";

/** Custom (tkstang/thread-nesting). Device-local under its own key, as sidebar-calm is. */
const THREAD_NESTING_STORAGE_KEY = "t3code:custom:thread-nesting:v1";
// Threads the list no longer shows stay saved, so the caps bound storage.
const MAX_KEYS = 500;

function read(): NestingSettings {
  try {
    return decodeNestingSettings(
      JSON.parse(window.localStorage.getItem(THREAD_NESTING_STORAGE_KEY) ?? "null"),
    );
  } catch {
    return decodeNestingSettings(null);
  }
}

export const useThreadNestingStore = create<NestingSettings>(() => read());

function update(patch: Partial<NestingSettings>) {
  useThreadNestingStore.setState(patch);
  try {
    window.localStorage.setItem(
      THREAD_NESTING_STORAGE_KEY,
      JSON.stringify(useThreadNestingStore.getState()),
    );
  } catch {}
}

const withKeys = (keys: readonly string[], changed: readonly string[], present: boolean) => {
  const rest = keys.filter((candidate) => !changed.includes(candidate));
  return present ? [...rest, ...changed].slice(-MAX_KEYS) : rest;
};

export const setNestingEnabled = (enabled: boolean) => update({ enabled });
export const setNestsUnfolded = (keys: readonly string[], unfolded: boolean) =>
  update({ unfolded: withKeys(useThreadNestingStore.getState().unfolded, keys, unfolded) });
const withoutPlace = (key: string) =>
  Object.fromEntries(
    Object.entries(useThreadNestingStore.getState().placed).filter(([child]) => child !== key),
  );
/** Lists a thread by itself, whoever started it or wherever the user put it, or ends that. */
export const setThreadDetached = (key: string, detached: boolean) =>
  update({
    detached: withKeys(useThreadNestingStore.getState().detached, [key], detached),
    ...(detached ? { placed: withoutPlace(key) } : {}),
  });
export const removeNestPlace = (key: string) => update({ placed: withoutPlace(key) });
/** Lists a thread under another, folded open so it stays in sight. */
export const placeThreadUnder = (key: string, parentKey: string) => {
  const { detached, unfolded } = useThreadNestingStore.getState();
  update({
    detached: withKeys(detached, [key], false),
    unfolded: withKeys(unfolded, [parentKey], true),
    placed: Object.fromEntries(
      Object.entries({ ...withoutPlace(key), [key]: parentKey }).slice(-MAX_KEYS),
    ),
  });
};
/** Puts back where a thread listed before a drop. */
export const restoreNestPlace = (
  key: string,
  { detached, placed }: Pick<NestingSettings, "detached" | "placed">,
) => {
  const place = placed[key];
  update({
    detached: withKeys(useThreadNestingStore.getState().detached, [key], detached.includes(key)),
    placed: { ...withoutPlace(key), ...(place === undefined ? {} : { [key]: place }) },
  });
};

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === THREAD_NESTING_STORAGE_KEY) useThreadNestingStore.setState(read());
  });
}
