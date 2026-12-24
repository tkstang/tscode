// Custom (tkstang/sidebar-answer): the one open answer popover. It lives apart from the rows, so a
// row that moves, re-renders or leaves the list takes nothing with it.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { RuntimeRequestId, ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";

import { useOwnerWindow } from "~/lib/ownerWindow";

export interface SidebarAnswerTarget {
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
  /** The request the row showed. The popover answers this one and no other. */
  readonly requestId: RuntimeRequestId;
  /** The window whose sidebar was clicked: a Space window lists threads the main one may too. */
  readonly view: Window;
  /** Where the row was. The popover stays there when the row goes. */
  readonly rect: DOMRect;
}

/** `target` outlasts `open`, so the popover keeps its content while it fades out. */
export const useSidebarAnswerStore = create<{
  readonly target: SidebarAnswerTarget | null;
  readonly open: boolean;
}>(() => ({ target: null, open: false }));

export function closeSidebarAnswer() {
  useSidebarAnswerStore.setState({ open: false });
}

export function toggleSidebarAnswer(
  threadRef: ScopedThreadRef,
  requestId: RuntimeRequestId,
  mark: HTMLElement,
) {
  const view = mark.ownerDocument.defaultView;
  if (view === null) return;
  const threadKey = scopedThreadKey(threadRef);
  const { target, open } = useSidebarAnswerStore.getState();
  if (open && target?.threadKey === threadKey && target.view === view) return closeSidebarAnswer();
  const row = mark.closest("[data-sidebar-row]") ?? mark;
  useSidebarAnswerStore.setState({
    open: true,
    target: { threadRef, threadKey, requestId, view, rect: row.getBoundingClientRect() },
  });
}

/** Whether this window's popover is open for the thread; only its own row re-renders. */
export function useSidebarAnswerOpen(threadKey: string): boolean {
  const view = useOwnerWindow();
  return useSidebarAnswerStore(
    ({ open, target }) => open && target?.threadKey === threadKey && target.view === view,
  );
}
