import { CircleIcon } from "lucide-react";
import type { MouseEvent as ReactMouseEvent, PointerEvent, ReactNode } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import type { SidebarRowWait } from "../answer/sidebarAnswer.logic";
import { toggleSidebarAnswer } from "../answer/sidebarAnswerStore";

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
  /** Custom (tkstang/sidebar-answer): the wait the mark answers, or opens the thread for. */
  wait: SidebarRowWait | null;
  threadRef: ScopedThreadRef;
  /** Whether the answer popover is open for this row. */
  answerOpen: boolean;
  onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  const { status, onToggleRead, wait, threadRef } = props;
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
  if (onToggleRead === null && wait === null) {
    return (
      <SharedTooltipTrigger
        render={<span role="img" aria-label={label} data-row-mark className={className} />}
        label={label}
      >
        {mark}
      </SharedTooltipTrigger>
    );
  }
  const readAction = status ? "Mark read" : "Mark unread";
  const answers = wait !== null && wait.requestId !== null;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={wait?.hint ?? readAction}
          aria-haspopup={answers ? "dialog" : undefined}
          aria-expanded={answers ? props.answerOpen : undefined}
          data-row-mark
          // The row starts a drag on pointerdown.
          onPointerDown={stopPropagation}
          onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
            // Modified clicks select rows, wherever on the row they land.
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.stopPropagation();
            if (wait === null) onToggleRead?.();
            else if (wait.requestId === null) props.onOpenThread(threadRef);
            else toggleSidebarAnswer(threadRef, wait.requestId, event.currentTarget);
          }}
          className={cn(
            className,
            // Padding widens the target without moving the mark out of line with the others.
            "-mx-1 cursor-pointer rounded-sm px-1 outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
        />
      }
      label={wait?.hint ?? `${label}. ${readAction}`}
    >
      {mark}
    </SharedTooltipTrigger>
  );
}
