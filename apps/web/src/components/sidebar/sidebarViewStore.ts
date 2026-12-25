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

export function leaveSidebarView() {
  sidebarScrollTop.threads = 0;
  useSidebarViewStore.setState({ view: "threads" });
}
