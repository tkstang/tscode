import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useGT } from "gt-react";
import { CornerDownRightIcon } from "lucide-react";
import type { MouseEvent, PointerEvent } from "react";

import { cn } from "~/lib/utils";
import { useUiStateStore } from "~/uiStateStore";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { resolveHeadingStatus } from "../SidebarThreadGroup";
import { resolveThreadStatusPresentation, TopStatusIcon } from "../SidebarThreadRow";
import type { ThreadNest } from "./threadNesting.logic";

const stopPropagation = (event: PointerEvent) => event.stopPropagation();
const count = (n: number) => `${n} thread${n === 1 ? "" : "s"}`;

/**
 * Custom (tkstang/thread-nesting): on a thread that started others, how many list under it, and
 * the switch that shows them. Folded, it carries the most urgent state among all it started.
 */
export function ThreadNestButton(props: {
  readonly nest: ThreadNest<EnvironmentThreadShell>;
  readonly unfolded: boolean;
  /** The icon the row ends with. The count does not repeat it. */
  readonly rowIcon: string | null;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const { nested, away } = props.nest;
  const lastVisitedAtById = useUiStateStore((state) =>
    props.unfolded ? null : state.threadLastVisitedAtById,
  );
  const urgent = lastVisitedAtById
    ? resolveHeadingStatus([...nested, ...away], lastVisitedAtById)
    : null;
  const status = urgent ? resolveThreadStatusPresentation(gt, { ...urgent, woke: false }) : null;
  const label = [
    `${count(nested.length)} it started`,
    ...(away.length > 0 ? [`${away.length} more in Needs input or Working`] : []),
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
          onPointerDown={stopPropagation}
          onClick={(event: MouseEvent) => {
            // Modified clicks select rows, wherever on the row they land.
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.stopPropagation();
            props.onToggle();
          }}
          className="flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1 text-xs text-secondary-label tabular-nums outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      }
      label={label}
    >
      {status && status.icon !== props.rowIcon ? (
        <span className={cn("flex", status.className)}>
          <TopStatusIcon icon={status.icon} />
        </span>
      ) : null}
      <CornerDownRightIcon aria-hidden className="size-3" />
      {nested.length}
    </SharedTooltipTrigger>
  );
}
