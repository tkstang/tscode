// Custom (tkstang/inbox): the two footer views share one slot. A reload starts on threads.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";

import { clearSidebarSelection } from "~/groupSelectionStore";

export type SidebarView = "threads" | "captains" | "inbox";

export const useSidebarViewStore = create<{
  readonly view: SidebarView;
  readonly inboxExcluded: readonly EnvironmentId[];
}>(() => ({ view: "threads", inboxExcluded: [] }));

// Scrolling does not publish a store update on every frame.
export const sidebarScrollTop = { threads: 0, inbox: 0, captains: 0 };

export function returnToThreads() {
  clearSidebarSelection();
  useSidebarViewStore.setState({ view: "threads" });
}

/** The list and Inbox share one Space, so a new one starts both at the top. Captains has none. */
export function showPickedSpace() {
  sidebarScrollTop.threads = 0;
  sidebarScrollTop.inbox = 0;
  if (useSidebarViewStore.getState().view === "captains") {
    useSidebarViewStore.setState({ view: "threads" });
  }
  document
    .querySelector("[data-app-sidebar] [data-slot=scroll-area-viewport]")
    ?.scrollTo({ top: 0 });
}
