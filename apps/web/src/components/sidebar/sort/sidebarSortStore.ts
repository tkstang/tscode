import { create } from "zustand";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { decodeSidebarSort, type SidebarSort } from "@tscode/shared/mobile-spaces/listOrder";

/** Custom (tkstang/sidebar-sort). Device-local under its own key, as sidebar-calm is. */
const SIDEBAR_SORT_STORAGE_KEY = "t3code:custom:sidebar-sort:v1";

function read(): SidebarSort {
  try {
    return decodeSidebarSort(
      JSON.parse(window.localStorage.getItem(SIDEBAR_SORT_STORAGE_KEY) ?? "null"),
    );
  } catch {
    return decodeSidebarSort(null);
  }
}

export const useSidebarSortStore = create<SidebarSort>(() => read());

// Without headings a selected thread can fold under another, out of sight of what acts on it.
useSidebarSortStore.subscribe((state, before) => {
  if (state.hideGroups !== before.hideGroups) clearSidebarSelection();
});

export function setSidebarSort(patch: Partial<SidebarSort>) {
  useSidebarSortStore.setState(patch);
  try {
    window.localStorage.setItem(
      SIDEBAR_SORT_STORAGE_KEY,
      JSON.stringify(useSidebarSortStore.getState()),
    );
  } catch {}
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === SIDEBAR_SORT_STORAGE_KEY) useSidebarSortStore.setState(read());
  });
}
