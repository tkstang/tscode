// Custom (tkstang/metas-view): how this device shows Metas in the sidebar.
import {
  KIND_PLACES,
  KIND_SEPARATORS,
  KIND_WRAPPERS,
  type KindPlace,
  type KindStyle,
} from "@tscode/shared/metas-view";
import { create } from "zustand";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { useSidebarViewStore } from "../sidebarViewStore";

const STORAGE_KEY = "tkstang:metas-view";

const ARRANGEMENTS = ["metas", "by-meta", "groups"] as const;
export type MetasArrangement = (typeof ARRANGEMENTS)[number];
export const isArrangement = (value: unknown): value is MetasArrangement =>
  ARRANGEMENTS.some((arrangement) => arrangement === value);

export const KIND_LABELS = ["icon", "word", "none"] as const;
export const KIND_ICON_SIZES = ["small", "medium", "large"] as const;
export type KindIconSize = (typeof KIND_ICON_SIZES)[number];
export const KIND_ICON_COLORS = ["normal", "muted"] as const;
/** The one of these that a stored or picked value is, else the first. */
export const oneOf = <T extends string>(options: readonly [T, ...T[]], value: unknown): T =>
  options.find((option) => option === value) ?? options[0];

interface MetasViewState {
  /**
   * "metas" is the tree of Metas. The other two are the thread list with only their threads: with the
   * Metas in place of groups, or in the user's own groups.
   */
  readonly arrangement: MetasArrangement;
  readonly showStarted: boolean;
  /** Metas folded or unfolded by hand, by ID. */
  readonly unfolded: Readonly<Record<string, boolean>>;
  /** What stands beside the name of a thread that leads a Meta, in every view. */
  readonly kindLabel: (typeof KIND_LABELS)[number];
  readonly kindPlace: KindPlace;
  readonly kindStyle: KindStyle;
  readonly kindIconSize: KindIconSize;
  readonly kindIconColor: (typeof KIND_ICON_COLORS)[number];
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
    kindLabel: oneOf(KIND_LABELS, saved.kindLabel),
    kindPlace: oneOf(KIND_PLACES, saved.kindPlace),
    kindStyle: oneOf([...KIND_WRAPPERS, ...KIND_SEPARATORS], saved.kindStyle),
    kindIconSize: KIND_ICON_SIZES.find((size) => size === saved.kindIconSize) ?? "medium",
    kindIconColor: oneOf(KIND_ICON_COLORS, saved.kindIconColor),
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
