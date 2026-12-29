/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  subscribeThreadDeletions,
  wasThreadDeleted,
} from "@t3tools/client-runtime/state/deleted-threads";
import {
  clearDeletedNests,
  emptyNests,
  fitThreadNests,
  importThreadNests,
  mergeThreadNests,
  nestChoices,
  parseThreadNests,
  withThreadNest,
  type NestEdit,
  type ThreadNests,
  type ThreadNestsDocument,
} from "@tscode/shared/mobile-spaces/threadNests";
import * as Equal from "effect/Equal";
import { create } from "zustand";

import { randomUUID } from "~/lib/utils";
import { toastManager } from "../../ui/toast";
import { MAX_DOCUMENT_BYTES } from "../spaces/spacePublisher.logic";
import { refuseFollowedEdit, useSpaceFollow } from "../spaces/spaceFollow";
import { decodeNestingSettings, type NestingSettings } from "./threadNesting.logic";

const settingsKey = "t3code:custom:thread-nesting:v1";
const entriesKey = "t3code:custom:thread-nests:v1";
let followed: ThreadNests | undefined;
let unsupported = false;

function readSaved<T>(
  key: string,
  parse: (value: Record<string, unknown>) => T | null,
  raw = window.localStorage.getItem(key),
) {
  if (raw === null) return null;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  const parsed = value && typeof value === "object" && !Array.isArray(value) ? parse(value) : null;
  if (parsed !== null) return parsed;
  // Preserve the original before making room for a clean copy. A late storage event may
  // refer to a value that another window has already replaced.
  if (window.localStorage.getItem(key) === raw) {
    window.localStorage.setItem(key + ":damaged:" + randomUUID(), raw);
    if (window.localStorage.getItem(key) === raw) window.localStorage.removeItem(key);
  }
  return null;
}

function readSettings() {
  return readSaved(settingsKey, (value) => value) ?? {};
}

function local(raw?: string) {
  const saved = readSaved(
    entriesKey,
    ({ device, document }) => {
      const parsed = parseThreadNests(document);
      return parsed && typeof device === "string" && device.length > 0 && device.length <= 128
        ? { device, document: parsed, first: false }
        : null;
    },
    raw,
  );
  return saved ?? { device: randomUUID(), document: emptyNests, first: true };
}

const warned = new Set<string>();
function alreadyWarned(id: string, background: boolean) {
  if (!background) return false;
  if (warned.has(id)) return true;
  warned.add(id);
  return false;
}

function full(background = true) {
  if (alreadyWarned("full", background)) return null;
  toastManager.add({
    id: "thread-nests-full",
    type: "warning",
    title: "Too many nested and detached threads",
    description: "Put a thread back before adding another.",
  });
  return null;
}

function failed(background = true) {
  if (alreadyWarned("storage", background)) return null;
  toastManager.add({
    id: "thread-nests-storage",
    type: "error",
    title: "Could not save thread nesting on this device",
  });
  return null;
}

function mirror(state: NestingSettings, background = true) {
  // An older build drops this flag on write. After a crash, a flagged mirror may
  // be one write behind the entries. Never import it as a newer edit.
  try {
    window.localStorage.setItem(settingsKey, JSON.stringify({ ...state, mirrored: true }));
  } catch {
    failed(background);
  }
}

function save(
  settings: NestingSettings,
  device: string,
  document: ThreadNestsDocument,
  background = true,
) {
  if (!parseThreadNests(document)) return failed(background);
  if (new TextEncoder().encode(JSON.stringify(document)).length > MAX_DOCUMENT_BYTES)
    return full(background);
  window.localStorage.setItem(entriesKey, JSON.stringify({ device, document }));
  const state = { ...settings, ...nestChoices(document) };
  mirror(state, background);
  return state;
}

// A failed first save leaves a legacy copy. Include it again before any later write.
function readOwn(raw: Record<string, unknown>, settings = decodeNestingSettings(raw)) {
  const { device, document, first } = local();
  const imported =
    (first || !raw.mirrored) && (settings.detached.length || Object.keys(settings.placed).length)
      ? importThreadNests(first ? null : document, settings, { now: Date.now(), by: device })
      : document;
  return { device, document, imported };
}

function initial() {
  let settings = decodeNestingSettings(null);
  if (typeof window === "undefined") return settings;
  try {
    const raw = readSettings();
    settings = decodeNestingSettings(raw);
    const { device, document, imported } = readOwn(raw, settings);
    if (imported !== document) {
      const next = fitThreadNests(imported);
      if (!next) {
        full();
        return settings;
      }
      return save(settings, device, next) ?? settings;
    }
    const state = { ...settings, ...nestChoices(document) };
    if (!Equal.equals(settings, state)) mirror(state);
    return state;
  } catch {
    failed();
    return settings;
  }
}

export const useThreadNestingStore = create<NestingSettings>(initial);

export function showFollowedNests(document: ThreadNestsDocument | null, localOnly = false) {
  unsupported = localOnly;
  followed = document ? nestChoices(document) : undefined;
  try {
    const choices = followed ?? nestChoices(readOwn(readSettings()).imported);
    useThreadNestingStore.setState(choices);
  } catch {
    failed();
  }
}

export const refuseNestEdit = () =>
  useSpaceFollow.getState().following && !unsupported && refuseFollowedEdit();

type Change = (document: ThreadNestsDocument, edit: NestEdit) => ThreadNestsDocument;

function change(
  update: Change,
  { unfold, background = false }: { unfold?: string; background?: boolean } = {},
) {
  try {
    // A storage event from another window may still be on its way.
    const raw = readSettings();
    const { device, document, imported } = readOwn(raw);
    const edit = { by: device, now: Date.now() };
    const next = fitThreadNests(clearDeletedNests(update(imported, edit), wasThreadDeleted, edit));
    if (!next) return full(background);
    if (Equal.equals(document, next)) return document;
    const settings = decodeNestingSettings({ ...useThreadNestingStore.getState(), ...raw });
    const saved = save(
      unfold ? { ...settings, unfolded: withKeys(settings.unfolded, [unfold], true) } : settings,
      device,
      next,
      background,
    );
    if (!saved) return null;
    useThreadNestingStore.setState({ ...saved, ...followed });
    return next;
  } catch {
    return failed(background);
  }
}

export const mergeStoredNests = (shared: ThreadNestsDocument) =>
  change((local) => mergeThreadNests(local, shared), { background: true });

const withKeys = (keys: readonly string[], changed: readonly string[], present: boolean) => {
  const rest = keys.filter((candidate) => !changed.includes(candidate));
  return present ? [...rest, ...changed].slice(-500) : rest;
};

function display(patch: Partial<Pick<NestingSettings, "enabled" | "unfolded">>) {
  useThreadNestingStore.setState(patch);
  try {
    window.localStorage.setItem(settingsKey, JSON.stringify({ ...readSettings(), ...patch }));
  } catch {
    failed(false);
  }
}

export const setNestingEnabled = (enabled: boolean) => display({ enabled });
export const setNestsUnfolded = (keys: readonly string[], unfolded: boolean) =>
  display({ unfolded: withKeys(useThreadNestingStore.getState().unfolded, keys, unfolded) });

export const setThreadDetached = (
  key: string,
  detached: boolean,
  links: Readonly<Record<string, string | null>> = {},
) =>
  !refuseNestEdit() &&
  !!change((local, edit) =>
    withThreadNest(
      local,
      key,
      detached ? "detached" : (nestChoices(local).placed[key] ?? "cleared"),
      edit,
      detached ? undefined : links,
    ),
  );

export const placeThreadUnder = (key: string, parentKey: string) =>
  !refuseNestEdit() &&
  !!change((local, edit) => withThreadNest(local, key, parentKey, edit), { unfold: parentKey });

export const restoreNestPlace = (
  key: string,
  { detached, placed }: ThreadNests,
  links: Readonly<Record<string, string | null>>,
) =>
  !refuseNestEdit() &&
  !!change((local, edit) =>
    withThreadNest(
      local,
      key,
      placed[key] ?? (detached.includes(key) ? "detached" : "cleared"),
      edit,
      links,
    ),
  );

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key !== settingsKey && event.key !== entriesKey && event.key !== null) return;
    try {
      // If two writes overlapped, the storage event still carries the displaced entries.
      if (event.key === entriesKey && event.newValue && window.localStorage.getItem(entriesKey))
        mergeStoredNests(local(event.newValue).document);
      useThreadNestingStore.setState({
        ...decodeNestingSettings(readSettings()),
        ...(followed ?? nestChoices(local().document)),
      });
    } catch {
      failed();
    }
  });
  subscribeThreadDeletions(() => {
    if (!useSpaceFollow.getState().following || unsupported) mergeStoredNests(emptyNests);
  });
}
