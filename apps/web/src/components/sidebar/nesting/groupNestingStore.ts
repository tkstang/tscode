import { create } from "zustand";

import {
  decodeGroupLinks,
  type GroupLinks,
  withGroupLink,
  withoutGroupLinkChange,
} from "./groupNesting.logic";

/**
 * Custom (tkstang/group-nesting). Kept on this device under its own key, as thread nesting is, to be
 * shared through Publish Spaces (dec_7ufdhp55rjwt).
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

/** Puts a group inside another, or takes it out for null. Returns what undoes it. */
export function setOuterGroup(groupId: string, outerId: string | null): () => void {
  const before = useGroupNestingStore.getState().links;
  const after = withGroupLink(before, groupId, outerId);
  save(after);
  return () =>
    save(withoutGroupLinkChange(useGroupNestingStore.getState().links, { groupId, before, after }));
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
