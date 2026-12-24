import { Grid2x2Icon, Grid2x2XIcon, Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import { type ReactNode, useLayoutEffect } from "react";

import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SPLIT_COPY } from "./copy";
import { RESUME_GRID_MS } from "./splitPanes.logic";

/**
 * At the end of every pane's header: expand the pane over the whole split, collapse the grid to
 * this pane, which ends the split, and close the pane. While it is expanded: go back to the grid,
 * or collapse it.
 */
export function SplitPaneControls(
  props: { readonly onCollapseGrid: () => void } & (
    | { readonly onExpand: () => void; readonly onClose: () => void }
    | { readonly onBackToGrid: () => void }
  ),
) {
  const collapseGrid = (
    <PaneControl label={SPLIT_COPY.collapseGrid} onClick={props.onCollapseGrid}>
      <Grid2x2XIcon />
    </PaneControl>
  );
  return (
    <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
      {"onBackToGrid" in props ? (
        <>
          <PaneControl label={SPLIT_COPY.backToGrid} onClick={props.onBackToGrid}>
            <Minimize2Icon />
          </PaneControl>
          {collapseGrid}
        </>
      ) : (
        <>
          <PaneControl label={SPLIT_COPY.expandPane} onClick={props.onExpand}>
            <Maximize2Icon />
          </PaneControl>
          {collapseGrid}
          <PaneControl label={SPLIT_COPY.closePane} onClick={props.onClose}>
            <XIcon />
          </PaneControl>
        </>
      )}
    </div>
  );
}

/** On the thread a grid was collapsed to, in the same place: brings the grid back, for a while. */
export function ResumeGridControl(props: {
  readonly collapsedAt: number;
  readonly onResume: () => void;
  readonly onExpire: () => void;
}) {
  const { collapsedAt, onExpire } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer takes the offer away when its time is up
  useLayoutEffect(() => {
    const left = collapsedAt + RESUME_GRID_MS - Date.now();
    if (left <= 0) return onExpire();
    const timer = setTimeout(onExpire, left);
    return () => clearTimeout(timer);
  }, [collapsedAt, onExpire]);
  return (
    <div className="flex shrink-0 items-center [-webkit-app-region:no-drag]">
      <PaneControl label={SPLIT_COPY.resumeGrid} onClick={props.onResume}>
        <Grid2x2Icon />
      </PaneControl>
    </div>
  );
}

function PaneControl(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button variant="ghost" size="icon-xs" aria-label={props.label} onClick={props.onClick}>
          {props.children}
        </Button>
      }
      label={props.label}
      side="bottom"
    />
  );
}
