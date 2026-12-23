import { useLayoutEffect, type RefObject } from "react";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { closeCaptains, openCaptains, useCaptainsStore } from "./captainsStore";

const viewportOf = (content: HTMLElement | null) =>
  content?.closest<HTMLElement>("[data-slot=scroll-area-viewport]") ?? null;

/** Custom (tkstang/captains-list): the sidebar's side of the view. A Space window never shows it. */
export function useCaptainsView(input: {
  readonly contentRef: RefObject<HTMLElement | null>;
  readonly enabled: boolean;
  /** Search results cover either list; the hat ends the search. */
  readonly isSearching: boolean;
  readonly onEndSearch: () => void;
}) {
  const { contentRef, enabled, isSearching } = input;
  const open = useCaptainsStore((state) => state.open) && enabled;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- both lists share one scroller, so its position is saved and put back around the swap
  useLayoutEffect(() => {
    if (!enabled) return;
    if (open) {
      viewportOf(contentRef.current)?.scrollTo({ top: 0 });
      return;
    }
    const { listTop } = useCaptainsStore.getState();
    if (listTop === null) return;
    viewportOf(contentRef.current)?.scrollTo({ top: listTop });
    useCaptainsStore.setState({ listTop: null });
  }, [contentRef, enabled, open]);

  const toggle = useStableCallback(() => {
    if (open && !isSearching) return closeCaptains();
    // A hidden selection would still take the thread menu's and Escape's actions.
    clearSidebarSelection();
    openCaptains(isSearching ? 0 : (viewportOf(contentRef.current)?.scrollTop ?? 0));
    if (isSearching) input.onEndSearch();
  });
  return { open, toggle };
}
