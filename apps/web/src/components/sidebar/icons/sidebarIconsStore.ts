// Custom (tkstang/sidebar-icons): the arrangement, saved on this device.
import * as Schema from "effect/Schema";
import { create } from "zustand";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import {
  readArrangement,
  SIDEBAR_ICON_IDS,
  type SidebarIconArrangement,
  type SidebarIconId,
} from "./sidebarIcons.logic";

// Plain strings, so an ID from another version doesn't throw away the whole order.
const Saved = Schema.Struct({
  bar: Schema.Array(Schema.String),
  more: Schema.Array(Schema.String),
});
const DEFAULT: typeof Saved.Type = { bar: SIDEBAR_ICON_IDS, more: [] };

export function useSidebarIconArrangement() {
  const [saved, setSaved] = useLocalStorage("tscode:sidebar-icons:v1", DEFAULT, Saved);
  const update = (change: (current: SidebarIconArrangement) => SidebarIconArrangement) =>
    setSaved((current) => change(readArrangement(current)));
  return {
    arrangement: readArrangement(saved),
    update,
    reset: () => setSaved(DEFAULT),
  };
}

/** The icons the footer last had, for Settings. Null until it has drawn them once. */
export const useAvailableSidebarIcons = create<{
  readonly available: ReadonlySet<SidebarIconId> | null;
}>(() => ({ available: null }));
