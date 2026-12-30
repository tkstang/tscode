import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../Sidebar.logic";

/**
 * Custom (tkstang/sidebar-attention): a quiet line of attention counts across every thread,
 * whatever the selected Space shows.
 */
export function SidebarStatusStrip(props: {
  readonly workingCount: number;
  readonly needsInputCount: number;
  // custom: jump past the tiles and pins (tkstang/captains-section)
  readonly onShowNeeds?: (() => void) | undefined;
}) {
  const { workingCount, needsInputCount } = props;
  if (workingCount === 0 && needsInputCount === 0) return null;
  const Count = props.onShowNeeds ? "button" : "span";
  return (
    <div
      data-custom="sidebar-status-strip"
      className="flex items-center gap-1.5 px-2.5 pt-1 text-2xs text-sidebar-muted-foreground tabular-nums"
    >
      {workingCount > 0 ? (
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="size-1.5 rounded-full bg-info" />
          {`${workingCount} working`}
        </span>
      ) : null}
      {workingCount > 0 && needsInputCount > 0 ? <span aria-hidden>·</span> : null}
      {needsInputCount > 0 ? (
        <Count
          type={props.onShowNeeds ? "button" : undefined}
          className={cn(
            "inline-flex items-center gap-1",
            props.onShowNeeds &&
              "cursor-pointer rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
          onClick={props.onShowNeeds}
        >
          <span aria-hidden className={cn("size-1.5 rounded-full", NEEDS_INPUT_INDIGO.dot)} />
          {`${needsInputCount} ${needsInputCount === 1 ? "needs" : "need"} you`}
        </Count>
      ) : null}
    </div>
  );
}
