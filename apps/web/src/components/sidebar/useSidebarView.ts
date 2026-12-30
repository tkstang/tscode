import { useEffect, useLayoutEffect, type RefObject } from "react";
import { clearSidebarSelection } from "~/groupSelectionStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isEditableFocused } from "~/lib/editableFocus";
import { registerCommands } from "~/shortcuts/dispatcher";
import { homeKeysAllowed } from "../home/homeKeys";
import {
  returnToThreads,
  sidebarScrollTop,
  type SidebarView,
  useSidebarViewStore,
} from "./sidebarViewStore";

const viewportOf = (content: HTMLElement | null) =>
  content?.closest<HTMLElement>("[data-slot=scroll-area-viewport]") ?? null;

// The search and its highlight belong to the mounted sidebar, even when Home opens a view.
let endSearch: (() => void) | undefined;

export function openSidebarView(view: Exclude<SidebarView, "threads">) {
  clearSidebarSelection();
  useSidebarViewStore.setState({ view });
  endSearch?.();
}

export function useSidebarView(input: {
  readonly contentRef: RefObject<HTMLElement | null>;
  readonly view: SidebarView;
  readonly enabled: boolean;
  readonly isSearching: boolean;
  readonly onEndSearch: () => void;
}) {
  const { contentRef, view, isSearching, enabled } = input;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one viewport serves all sidebar views
  useLayoutEffect(() => {
    const viewport = viewportOf(contentRef.current);
    if (!enabled || !viewport || isSearching) return;
    viewport.scrollTo({ top: sidebarScrollTop[view] });
    if (view === "captains") return;
    const saveTop = () => {
      sidebarScrollTop[view] = viewport.scrollTop;
    };
    viewport.addEventListener("scroll", saveTop);
    return () => viewport.removeEventListener("scroll", saveTop);
  }, [contentRef, view, isSearching, enabled]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- handle Escape before the open chat can stop its run
  useEffect(() => {
    if (view === "threads" || isSearching) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return false;
      const { target } = event;
      const inSidebar =
        target === document.body ||
        (target instanceof Element && target.closest("[data-app-sidebar]") !== null);
      if (!inSidebar || isEditableFocused(target)) return false;
      event.preventDefault();
      returnToThreads();
      return true;
    };
    return registerCommands({}, { when: homeKeysAllowed, onKeyDown });
  }, [view, isSearching]);

  const clearSearch = useStableCallback(input.onEndSearch);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- let other entry points end the active sidebar search
  useLayoutEffect(() => {
    if (!enabled || !isSearching) return;
    endSearch = clearSearch;
    return () => {
      if (endSearch === clearSearch) endSearch = undefined;
    };
  }, [enabled, isSearching, clearSearch]);

  const toggle = (next: Exclude<SidebarView, "threads">) => {
    if (view === next && !isSearching) return returnToThreads();
    openSidebarView(next);
  };
  return {
    toggleCaptains: useStableCallback(() => toggle("captains")),
    toggleInbox: useStableCallback(() => toggle("inbox")),
    toggleSuperpins: useStableCallback(() => toggle("superpins")),
    toggleMetas: useStableCallback(() => toggle("metas")),
  };
}
