import type { ReactNode, SyntheticEvent } from "react";

import { cn } from "~/lib/utils";

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Custom (tkstang/thread-nesting): the rows under the thread that started them. They sit inside
 * its list item, which must not take their presses for its own drag or their file drops.
 * Their connector is a group's, but dashed (dec_3u7rlskfdqaa).
 */
export function NestedRows(props: {
  readonly inGroup: boolean;
  /** The open thread is in their group, whose own connector is then brighter too. */
  readonly activeGroup?: boolean | undefined;
  readonly children: ReactNode;
}) {
  return (
    <ul
      role="presentation"
      data-nested-rows=""
      onPointerDown={stopPropagation}
      onDragEnter={stopPropagation}
      onDragOver={stopPropagation}
      onDragLeave={stopPropagation}
      onDrop={stopPropagation}
      className={cn(
        "flex flex-col",
        // A row outside a group clips what leaves it, so there the line can't cross a gap.
        props.inGroup ? "gap-px pt-px" : undefined,
        // Down to the middle of the title line, which sits lower in a card.
        props.inGroup
          ? "[--nest-branch:calc(--spacing(4.5)+1px)] [--nest-gap:1px]"
          : "[--nest-branch:calc(--spacing(3)+var(--sidebar-content-inset))] [--nest-gap:0px]",
        props.activeGroup
          ? "[--nest-line:color-mix(in_srgb,var(--sidebar-foreground)_52%,var(--sidebar))]"
          : "[--nest-line:color-mix(in_srgb,var(--sidebar-foreground)_34%,var(--sidebar))]",
        // Grouped rows bring the group's solid connector, which this one replaces.
        "[&>li]:relative [&>li]:ps-5 [&>li>span[aria-hidden]:first-child]:hidden",
        "[&>li]:before:pointer-events-none [&>li]:before:absolute [&>li]:before:start-3 [&>li]:before:-top-(--nest-gap) [&>li]:before:bottom-0 [&>li]:before:border-s [&>li]:before:border-dashed [&>li]:before:border-(--nest-line)",
        "[&>li]:after:pointer-events-none [&>li]:after:absolute [&>li]:after:start-3 [&>li]:after:-top-(--nest-gap) [&>li]:after:h-(--nest-branch) [&>li]:after:w-2 [&>li]:after:border-b [&>li]:after:border-dashed [&>li]:after:border-(--nest-line)",
        // The last row ends the line with a curve. Drawing both would fill in the dashes.
        "[&>li:last-child]:before:hidden [&>li:last-child]:after:rounded-es [&>li:last-child]:after:border-s",
        // A dragged row leaves its line behind.
        "[&>li.z-20]:before:hidden [&>li.z-20]:after:hidden",
      )}
    >
      {props.children}
    </ul>
  );
}
