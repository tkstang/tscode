import { CircleIcon } from "lucide-react";
import type { MouseEvent as ReactMouseEvent, PointerEvent, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";

const stopPropagation = (event: PointerEvent) => event.stopPropagation();

/**
 * Custom (tkstang/sidebar-calm): the status mark that ends a thread row, outside the slot hover
 * hands to Snooze and Settle. Without a status it is the empty circle of a read, open thread.
 */
export function SidebarRowMark(props: {
  status: { readonly label: string; readonly className: string } | null;
  /** The status icon; the empty circle needs none. */
  children?: ReactNode;
  /** Marks the thread read or unread. Null when the mark only shows the status. */
  onToggleRead: (() => void) | null;
}) {
  const { status, onToggleRead } = props;
  const label = status?.label ?? "Read";
  const className = cn(
    "flex h-5 shrink-0 items-center",
    status?.className ?? "text-success-foreground/75",
  );
  const mark = status ? (
    props.children
  ) : (
    <CircleIcon aria-hidden className="size-3.5 shrink-0 -translate-y-[0.5px]" />
  );
  if (onToggleRead === null) {
    return (
      <SharedTooltipTrigger
        render={<span role="img" aria-label={label} data-row-mark className={className} />}
        label={label}
      >
        {mark}
      </SharedTooltipTrigger>
    );
  }
  const action = status ? "Mark read" : "Mark unread";
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={action}
          data-row-mark
          // The row starts a drag on pointerdown.
          onPointerDown={stopPropagation}
          onClick={(event: ReactMouseEvent) => {
            // Modified clicks select rows, wherever on the row they land.
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.stopPropagation();
            onToggleRead();
          }}
          className={cn(
            className,
            // Padding widens the target without moving the mark out of line with the others.
            "-mx-1 cursor-pointer rounded-sm px-1 outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
        />
      }
      label={`${label}. ${action}`}
    >
      {mark}
    </SharedTooltipTrigger>
  );
}
