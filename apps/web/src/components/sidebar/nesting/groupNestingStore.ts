import { MAX_GROUP_LINKS } from "@tscode/shared/mobile-spaces/groupLinks";
import * as Equal from "effect/Equal";
import { create } from "zustand";

import {
  decodeGroupLinks,
  type GroupLinks,
  withGroupLink,
  withoutGroupLinkChange,
} from "./groupNesting.logic";

/**
 * Custom (tkstang/group-nesting). Kept on this device under its own key, as thread nesting is, to be
 * shared with the Spaces (dec_7ufdhp55rjwt).
 */
const GROUP_NESTING_STORAGE_KEY = "t3code:custom:group-nesting:v1";

function read(): GroupLinks {
  try {
    return decodeGroupLinks(
      JSON.parse(window.localStorage.getItem(GROUP_NESTING_STORAGE_KEY) ?? "null"),
    );
  } catch {
    return {};
  }
}

export const useGroupNestingStore = create<{ readonly links: GroupLinks }>(() => ({
  links: read(),
}));

/**
 * Puts a group inside another, or takes it out for null. Null when no more fit, else what undoes it,
 * which is false when no more fit by then.
 */
export function setOuterGroup(groupId: string, outerId: string | null) {
  const before = useGroupNestingStore.getState().links;
  const after = withGroupLink(before, groupId, outerId);
  if (after === before) return null;
  save(after);
  return () => {
    const { links } = useGroupNestingStore.getState();
    const next = withoutGroupLinkChange(links, { groupId, before, after });
    save(next);
    return next !== links || Object.keys(links).length < MAX_GROUP_LINKS;
  };
}

/** Custom (tkstang/follow-spaces): the links of the Mac this one follows, or edits with. */
export const adoptGroupLinks = (links: GroupLinks) => save(links);

/** False only while no group was ever put inside another here. */
export const hasGroupLinks = () =>
  window.localStorage.getItem(GROUP_NESTING_STORAGE_KEY) !== null ||
  Object.keys(useGroupNestingStore.getState().links).length > 0;

/**
 * The links to publish, or null when nothing saved agrees with the screen. That includes no saved
 * links at all: an empty list is published only when the user took the last one out.
 */
export function storedGroupLinks(): GroupLinks | null {
  const { links } = useGroupNestingStore.getState();
  const raw = window.localStorage.getItem(GROUP_NESTING_STORAGE_KEY);
  if (raw === null) return null;
  try {
    const stored: unknown = JSON.parse(raw);
    return Equal.equals(stored, { outer: links }) ? links : null;
  } catch {
    return null;
  }
}

function save(links: GroupLinks) {
  useGroupNestingStore.setState({ links });
  try {
    window.localStorage.setItem(GROUP_NESTING_STORAGE_KEY, JSON.stringify({ outer: links }));
  } catch {}
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === GROUP_NESTING_STORAGE_KEY) useGroupNestingStore.setState({ links: read() });
  });
}
