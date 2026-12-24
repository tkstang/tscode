import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import type { MouseEvent, PointerEvent } from "react";

import { cn } from "~/lib/utils";
import { useUiStateStore } from "~/uiStateStore";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { resolveHeadingStatus } from "../SidebarThreadGroup";
import { resolveThreadStatusPresentation } from "../SidebarThreadRow";
import type { ThreadNest } from "./threadNesting.logic";

const count = (n: number) => `${n} thread${n === 1 ? "" : "s"}`;

/**
 * Custom (tkstang/thread-nesting): on a thread that started others, the arrow that shows them, at
 * the start of its row as a group heading has it. Folded, it takes the color of the most urgent
 * state it hides. The ones listed elsewhere show their own.
 */
export function ThreadNestArrow(props: {
  readonly nest: ThreadNest<EnvironmentThreadShell>;
  readonly unfolded: boolean;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const { nested, away } = props.nest;
  const lastVisitedAtById = useUiStateStore((state) =>
    props.unfolded ? null : state.threadLastVisitedAtById,
  );
  const urgent = lastVisitedAtById ? resolveHeadingStatus(nested, lastVisitedAtById) : null;
  const status = urgent ? resolveThreadStatusPresentation(gt, { ...urgent, woke: false }) : null;
  const label = [
    `${count(nested.length)} it started`,
    ...(away.length > 0 ? [`${away.length} more in Needs you or Working`] : []),
    ...(status ? [`most urgent: ${status.label}`] : []),
  ].join(", ");
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          aria-expanded={props.unfolded}
          data-custom="sidebar-thread-nest"
          // The row starts a drag on pointerdown.
          onPointerDown={(event: PointerEvent) => event.stopPropagation()}
          onClick={(event: MouseEvent) => {
            // Modified clicks select rows, wherever on the row they land.
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.stopPropagation();
            props.onToggle();
          }}
          // Drawn as small as a heading's arrow, with room around it to click.
          className={cn(
            "relative -ms-1 -me-0.5 flex h-5 w-3 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none before:absolute before:-inset-x-1 before:-inset-y-0.5 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            status?.className ?? "text-icon-muted",
          )}
        />
      }
      label={label}
    >
      <ChevronDownIcon
        aria-hidden
        className={cn("size-3 shrink-0", !props.unfolded && "-rotate-90")}
      />
    </SharedTooltipTrigger>
  );
}
