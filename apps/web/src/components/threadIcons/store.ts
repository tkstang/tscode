/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// custom: Follow overlays local choices. Edit merges the two copies (tkstang/thread-icons).
import {
  subscribeThreadDeletions,
  wasThreadDeleted,
} from "@t3tools/client-runtime/state/deleted-threads";
import {
  emptyIcons,
  fitThreadIcons,
  mergeThreadIcons,
  parseThreadIcons,
  type IconEntry,
  type ThreadIcons,
  type ThreadIcon,
} from "@tscode/shared/mobile-spaces/threadIcons";
import * as Equal from "effect/Equal";
import { create } from "zustand";
import { randomUUID } from "~/lib/utils";
import { readSaved } from "../sidebar/spaces/readSaved";
import { refuseFollowedEdit, useSpaceFollow } from "../sidebar/spaces/spaceFollow";
import { toastManager } from "../ui/toast";

const storageKey = "t3code:custom:thread-icons:v1";
let followed: ThreadIcons | undefined;
function read(raw?: string) {
  return (
    readSaved(
      storageKey,
      ({ device, document }) => {
        const parsed = parseThreadIcons(document);
        return parsed && typeof device === "string" && device.length > 0 && device.length <= 128
          ? { device, document: parsed }
          : null;
      },
      raw,
    ) ?? { device: randomUUID(), document: emptyIcons }
  );
}

function initial() {
  try {
    return read().document;
  } catch {
    return emptyIcons;
  }
}

export const useThreadIcons = create(() => ({
  document: initial(),
  localOnly: false,
  broken: new Set<string>(),
}));
export const useThreadIcon = (key: string) =>
  useThreadIcons(({ document, broken }) => {
    const icon = document.entries[key]?.choice;
    return icon?.kind === "picture" && broken.has(icon.id) ? null : (icon ?? null);
  });

export function hideBrokenPicture(id: string) {
  const { broken } = useThreadIcons.getState();
  if (!broken.has(id)) useThreadIcons.setState({ broken: new Set(broken).add(id) });
}

export const refuseIconEdit = () => refuseFollowedEdit(useThreadIcons.getState().localOnly);

function show(document: ThreadIcons, localOnly = false) {
  const previous = useThreadIcons.getState();
  if (Equal.equals(previous.document, document)) {
    if (previous.localOnly !== localOnly) useThreadIcons.setState({ localOnly });
    return;
  }
  const entries = { ...document.entries };
  const broken = new Set<string>();
  for (const [key, entry] of Object.entries(entries)) {
    const before = previous.document.entries[key];
    if (entry.choice?.kind === "picture" && previous.broken.has(entry.choice.id))
      broken.add(entry.choice.id);
    if (before && Equal.equals(before, entry)) entries[key] = before;
  }
  useThreadIcons.setState({ document: { version: 1, entries }, localOnly, broken });
}

export function showFollowedIcons(shared: ThreadIcons | null, localOnly = false) {
  followed = shared ?? undefined;
  show(followed ?? initial(), localOnly);
}

function storageError() {
  toastManager.add({
    id: "thread-icons-storage",
    type: "error",
    title: "Can’t save thread icons on this device",
    description: "Check available storage. Your saved icons haven’t changed.",
  });
  return null;
}

function update(
  shared: ThreadIcons,
  edit?: { key: string; choice: ThreadIcon | null; expected?: IconEntry | undefined },
) {
  try {
    const { device, document } = read();
    if (edit?.expected && !Equal.equals(document.entries[edit.key], edit.expected)) return null;
    const entries = { ...mergeThreadIcons(document, shared).entries };
    const set = (key: string, choice: ThreadIcon | null) => {
      const prior = entries[key];
      if (Equal.equals(prior?.choice ?? null, choice)) return;
      entries[key] = { choice, by: device, at: Math.max(Date.now(), (prior?.at ?? 0) + 1) };
    };
    if (edit) set(edit.key, edit.choice);
    for (const key of Object.keys(entries)) if (wasThreadDeleted(key)) set(key, null);
    const next = fitThreadIcons({ version: 1, entries }, Date.now());
    if (!Equal.equals(document, next)) {
      if (!parseThreadIcons(next)) {
        toastManager.add({
          id: "thread-icons-full",
          type: "warning",
          title: "Thread icons are full",
          description:
            "Remove an icon or picture to make room. Up to 1,000 icons and 32 pictures, 512 KB of pictures in total.",
        });
        return null;
      }
      window.localStorage.setItem(storageKey, JSON.stringify({ device, document: next }));
    }
    if (!followed) show(next, useThreadIcons.getState().localOnly);
    return next;
  } catch {
    return storageError();
  }
}

export const mergeStoredIcons = (shared: ThreadIcons) => update(shared);
export const setThreadIcon = (key: string, choice: ThreadIcon | null, expected?: IconEntry) =>
  !refuseIconEdit() && !!update(emptyIcons, { key, choice, expected });

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    try {
      if (event.newValue && window.localStorage.getItem(storageKey))
        mergeStoredIcons(read(event.newValue).document);
      else if (!followed) show(initial(), useThreadIcons.getState().localOnly);
    } catch {
      storageError();
    }
  });
  subscribeThreadDeletions(() => {
    if (!useSpaceFollow.getState().following || useThreadIcons.getState().localOnly)
      mergeStoredIcons(emptyIcons);
  });
}
