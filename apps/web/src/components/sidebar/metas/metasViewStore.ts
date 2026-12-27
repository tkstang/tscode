// Custom (tkstang/metas-view): how this device shows the Metas view.
import { create } from "zustand";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { useSidebarViewStore } from "../sidebarViewStore";

const STORAGE_KEY = "tkstang:metas-view";

const ARRANGEMENTS = ["metas", "by-meta", "groups"] as const;
export type MetasArrangement = (typeof ARRANGEMENTS)[number];
export const isArrangement = (value: unknown): value is MetasArrangement =>
  ARRANGEMENTS.some((arrangement) => arrangement === value);

interface MetasViewState {
  /**
   * "metas" is the tree of Metas. The other two are the thread list with only their threads: with the
   * Metas in place of groups, or in the user's own groups.
   */
  readonly arrangement: MetasArrangement;
  readonly showStarted: boolean;
  /** Metas folded or unfolded by hand, by ID. */
  readonly unfolded: Readonly<Record<string, boolean>>;
}

function read(): MetasViewState {
  let saved: Partial<Record<keyof MetasViewState, unknown>> = {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (value && typeof value === "object") saved = value;
  } catch {
    // Storage can be unavailable. The view then starts from its defaults.
  }
  return {
    arrangement: isArrangement(saved.arrangement) ? saved.arrangement : "metas",
    showStarted: saved.showStarted !== false,
    unfolded: Object.fromEntries(
      Object.entries(saved.unfolded ?? {}).filter(([, value]) => typeof value === "boolean"),
    ),
  };
}

export const useMetasViewStore = create<MetasViewState>(read);

/** Whether the thread list shows Metas in place of groups right now, for what must not wait for a render. */
export const readMetasStandIn = () =>
  useSidebarViewStore.getState().view === "metas" &&
  useMetasViewStore.getState().arrangement === "by-meta";

// Also when another window changes them: selected rows must not stay selected out of sight.
useMetasViewStore.subscribe((next, last) => {
  if (next.arrangement === last.arrangement && next.showStarted === last.showStarted) return;
  if (useSidebarViewStore.getState().view === "metas") clearSidebarSelection();
});

export function setMetasView(patch: Partial<MetasViewState>) {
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
