import { create } from "zustand";

import { decodeSidebarSort, type SidebarSort } from "./sidebarSort.logic";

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
