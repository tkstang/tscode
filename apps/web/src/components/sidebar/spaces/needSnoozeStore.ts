/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  activeSpaceSnoozes,
  emptyNeedSnoozes,
  fitNeedSnoozes,
  mergeNeedSnoozes,
  parseNeedSnoozes,
  type NeedSnoozeEntry,
  type NeedSnoozes,
} from "@tscode/shared/mobile-spaces/needSnoozes";
import * as Equal from "effect/Equal";
import { create } from "zustand";
import { randomUUID } from "~/lib/utils";
import { toastManager } from "../../ui/toast";
import { MAX_DOCUMENT_BYTES } from "./spacePublisher.logic";
import { readSaved } from "./readSaved";
import { refuseFollowedEdit } from "./spaceFollow";

const storageKey = "t3code:custom:need-snoozes:v1";
function read(raw?: string) {
  return (
    readSaved(
      storageKey,
      ({ device, document }) => {
        const parsed = parseNeedSnoozes(document);
        return parsed && typeof device === "string" && device && device.length <= 128
          ? { device, document: parsed }
          : null;
      },
      raw,
    ) ?? { device: randomUUID(), document: emptyNeedSnoozes }
  );
}
function local() {
  try {
    return read().document;
  } catch {
    return emptyNeedSnoozes;
  }
}

let followed: NeedSnoozes | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
export const useNeedSnoozes = create(() => ({
  document: local(),
  localOnly: false,
  active: new Map<string, number>(),
}));

// One deadline per page, including while the network is down. A sleeping Mac may miss it.
function arm() {
  clearTimeout(timer);
  const state = useNeedSnoozes.getState();
  const now = Date.now();
  const active = activeSpaceSnoozes(state.document, now);
  if (!Equal.equals(active, state.active)) useNeedSnoozes.setState({ active });
  if (active.size)
    timer = setTimeout(arm, Math.min(2147483647, Math.min(...active.values()) - now));
}

function show(document: NeedSnoozes, localOnly: boolean) {
  const previous = useNeedSnoozes.getState();
  if (!Equal.equals(previous.document, document)) {
    useNeedSnoozes.setState({ document, localOnly });
    arm();
  } else if (previous.localOnly !== localOnly) useNeedSnoozes.setState({ localOnly });
}

export function showFollowedSnoozes(shared: NeedSnoozes | null, localOnly = false) {
  followed = shared;
  show(shared ?? local(), localOnly);
}

function storageError() {
  toastManager.add({
    id: "need-snoozes-storage",
    type: "error",
    title: "Can’t save snoozes on this device",
  });
  return null;
}

function update(
  shared: NeedSnoozes,
  edit?: { key: string; until: number | null; expected: NeedSnoozeEntry | undefined },
) {
  try {
    const { device, document } = read();
    const merged = mergeNeedSnoozes(document, shared);
    const entries = { ...merged.entries };
    const now = Date.now();
    if (edit) {
      const prior = entries[edit.key];
      if (!Equal.equals(prior, edit.expected) || (edit.until !== null && edit.until <= now))
        return null;
      entries[edit.key] = {
        choice: edit.until,
        by: device,
        at: Math.max(now, (prior?.at ?? 0) + 1),
      };
    }
    const next = fitNeedSnoozes({ version: 1, entries }, now);
    if (
      !next ||
      !parseNeedSnoozes(next) ||
      new TextEncoder().encode(JSON.stringify(next)).length > MAX_DOCUMENT_BYTES
    ) {
      toastManager.add({
        id: "need-snoozes-full",
        type: "warning",
        title: "No room for more snoozes",
      });
      return null;
    }
    if (!Equal.equals(document, next))
      window.localStorage.setItem(storageKey, JSON.stringify({ device, document: next }));
    if (!followed) show(next, useNeedSnoozes.getState().localOnly);
    return next;
  } catch {
    return storageError();
  }
}

export const mergeStoredSnoozes = (shared: NeedSnoozes) => update(shared);
export function setSpaceSnooze(
  id: string,
  until: number | null,
  expected: NeedSnoozeEntry | undefined,
) {
  if (refuseFollowedEdit(useNeedSnoozes.getState().localOnly)) return;
  const key = "space:" + id;
  return update(emptyNeedSnoozes, { key, until, expected })?.entries[key];
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  arm();
  window.addEventListener("focus", arm);
  window.addEventListener("pageshow", arm);
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    try {
      if (event.newValue && window.localStorage.getItem(storageKey))
        mergeStoredSnoozes(read(event.newValue).document);
      else if (!followed) show(local(), useNeedSnoozes.getState().localOnly);
    } catch {
      storageError();
    }
  });
}
