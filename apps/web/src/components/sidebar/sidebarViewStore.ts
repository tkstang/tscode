// Custom (tkstang/inbox): the footer views share one slot. A reload starts on threads.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";

import { clearSidebarSelection } from "~/groupSelectionStore";

export type SidebarView = "threads" | "captains" | "inbox" | "metas" | "superpins";

export const useSidebarViewStore = create<{
  readonly view: SidebarView;
  readonly inboxExcluded: readonly EnvironmentId[];
}>(() => ({ view: "threads", inboxExcluded: [] }));

// Scrolling does not publish a store update on every frame.
export const sidebarScrollTop = { threads: 0, inbox: 0, captains: 0, metas: 0, superpins: 0 };

export function returnToThreads() {
  clearSidebarSelection();
  useSidebarViewStore.setState({ view: "threads" });
}

/** All these lists share one Space, so a new one starts them at the top. Captains has none. */
export function showPickedSpace() {
  sidebarScrollTop.threads = 0;
  sidebarScrollTop.inbox = 0;
  sidebarScrollTop.metas = 0;
  sidebarScrollTop.superpins = 0;
  if (useSidebarViewStore.getState().view === "captains") {
    useSidebarViewStore.setState({ view: "threads" });
  }
  document
    .querySelector("[data-app-sidebar] [data-slot=scroll-area-viewport]")
    ?.scrollTo({ top: 0 });
}
