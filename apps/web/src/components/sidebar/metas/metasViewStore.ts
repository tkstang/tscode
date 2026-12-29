// Custom (tkstang/metas-view): how this device shows the Metas view.
import {
  decodeMetasView,
  META_ARRANGEMENTS,
  type MetasArrangement,
  type MetasViewChoices,
} from "@tscode/shared/metas-view";
export {
  KIND_LABELS,
  KIND_ICON_SIZES,
  KIND_ICON_COLORS,
  type KindIconSize,
  oneOf,
} from "@tscode/shared/metas-view";
import { create } from "zustand";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { useSidebarViewStore } from "../sidebarViewStore";

const STORAGE_KEY = "tkstang:metas-view";

export const isArrangement = (value: unknown): value is MetasArrangement =>
  META_ARRANGEMENTS.some((arrangement) => arrangement === value);

function read(): MetasViewChoices {
  try {
    return decodeMetasView(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    // Storage can be unavailable. The view then starts from its defaults.
    return decodeMetasView(null);
  }
}

export const useMetasViewStore = create<MetasViewChoices>(read);

/** Whether the thread list shows Metas in place of groups right now, for what must not wait for a render. */
export const readMetasStandIn = () =>
  useSidebarViewStore.getState().view === "metas" &&
  useMetasViewStore.getState().arrangement === "by-meta";

// Also when another window changes them: selected rows must not stay selected out of sight.
useMetasViewStore.subscribe((next, last) => {
  if (next.arrangement === last.arrangement && next.showStarted === last.showStarted) return;
  if (useSidebarViewStore.getState().view === "metas") clearSidebarSelection();
});

export function setMetasView(patch: Partial<MetasViewChoices>) {
  useMetasViewStore.setState(patch);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(useMetasViewStore.getState()));
  } catch {}
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) useMetasViewStore.setState(read());
  });
}
