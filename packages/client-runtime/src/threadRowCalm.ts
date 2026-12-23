// Custom (tkstang/sidebar-calm): how Calm, Zen and icon-only machines change a row layout.
import {
  findSidebarRowToken,
  setSidebarRowTokenForm,
  SIDEBAR_ROW_ITEMS,
  type SidebarRowItemId,
  type SidebarRowLayout,
  type SidebarRowToken,
} from "./threadRowLayout.ts";

export const SIDEBAR_CALM_MODES = ["normal", "calm", "zen"] as const;
export type SidebarCalmMode = (typeof SIDEBAR_CALM_MODES)[number];

export interface SidebarCalmSettings {
  readonly mode: SidebarCalmMode;
  readonly machineNames: boolean;
}

const DEFAULT_SIDEBAR_CALM_SETTINGS: SidebarCalmSettings = {
  mode: "normal",
  machineNames: true,
};

/** Reads stored settings field by field, so one bad value never resets the other. */
export function decodeSidebarCalmSettings(stored: unknown): SidebarCalmSettings {
  const { mode, machineNames } =
    typeof stored === "object" && stored !== null
      ? (stored as Partial<Record<keyof SidebarCalmSettings, unknown>>)
      : {};
  return {
    mode:
      SIDEBAR_CALM_MODES.find((candidate) => candidate === mode) ??
      DEFAULT_SIDEBAR_CALM_SETTINGS.mode,
    machineNames:
      typeof machineNames === "boolean" ? machineNames : DEFAULT_SIDEBAR_CALM_SETTINGS.machineNames,
  };
}

export function nextSidebarCalmMode(mode: SidebarCalmMode): SidebarCalmMode {
  return SIDEBAR_CALM_MODES[(SIDEBAR_CALM_MODES.indexOf(mode) + 1) % SIDEBAR_CALM_MODES.length]!;
}

/**
 * The layout rows draw with. It only ever changes what is drawn: callers must never store the
 * result, and nothing the user's own layout hides comes back.
 */
export function applySidebarCalm(
  layout: SidebarRowLayout,
  { mode, machineNames }: SidebarCalmSettings,
): SidebarRowLayout {
  if (mode === "normal") {
    return machineNames ? layout : setSidebarRowTokenForm(layout, "environment", "compact");
  }
  const item = (id: SidebarRowItemId, form: SidebarRowToken["form"]): SidebarRowToken[] =>
    findSidebarRowToken(layout, id)?.line === "hidden" ? [] : [{ id, form, key: id }];
  const top = [
    ...item("projectIcon", null),
    ...item("title", "truncate"),
    ...item("environment", "compact"),
  ];
  return {
    top,
    middle: [],
    bottom: [],
    hidden: SIDEBAR_ROW_ITEMS.filter(
      ({ id }) => id !== "spacer" && !top.some((token) => token.id === id),
    ).map(({ id }) => ({ id, form: null, key: id })),
    keepLines: [],
  };
}
