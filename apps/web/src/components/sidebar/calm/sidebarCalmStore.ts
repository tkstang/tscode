import {
  decodeSidebarCalmSettings,
  type SidebarCalmSettings,
} from "@t3tools/client-runtime/thread-row-calm";
import { create } from "zustand";

/**
 * Custom (tkstang/sidebar-calm). Device-local under its own key: the official desktop drops
 * ClientSettings fields it does not know, and older fork builds do the same to the Spaces key.
 */
const SIDEBAR_CALM_STORAGE_KEY = "t3code:custom:sidebar-calm:v1";

function read(): SidebarCalmSettings {
  try {
    return decodeSidebarCalmSettings(
      JSON.parse(window.localStorage.getItem(SIDEBAR_CALM_STORAGE_KEY) ?? "null"),
    );
  } catch {
    return decodeSidebarCalmSettings(null);
  }
}

export const useSidebarCalmStore = create<SidebarCalmSettings>(() => read());

export function setSidebarCalm(patch: Partial<SidebarCalmSettings>) {
  useSidebarCalmStore.setState(patch);
  try {
    window.localStorage.setItem(
      SIDEBAR_CALM_STORAGE_KEY,
      JSON.stringify(useSidebarCalmStore.getState()),
    );
  } catch {}
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === SIDEBAR_CALM_STORAGE_KEY) useSidebarCalmStore.setState(read());
  });
}
