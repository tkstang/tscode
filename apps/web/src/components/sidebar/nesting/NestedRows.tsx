import type { ReactNode, SyntheticEvent } from "react";

import { cn } from "~/lib/utils";

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Custom (tkstang/thread-nesting): the rows under the thread that started them. They sit inside
 * its list item, which must not take their presses for its own drag or their file drops.
 */
export function NestedRows(props: { readonly inGroup: boolean; readonly children: ReactNode }) {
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
        "flex flex-col gap-px pt-px",
        // Rows in a group bring their own indent and line.
        !props.inGroup && "ms-4.5 border-s border-sidebar-foreground/20 ps-1",
      )}
    >
      {props.children}
    </ul>
  );
}
