// Custom (tkstang/captains-list, tkstang/metas-view): a footer button for a sidebar view, marked
// while a thread in that view waits on the user.
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../Sidebar.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { type SidebarView, useSidebarViewStore } from "./sidebarViewStore";

/** Takes counts, not threads, so the footer renders only when what the button says changes. */
export function AttentionButton(props: {
  readonly view: SidebarView;
  readonly name: string;
  readonly icon: ReactNode;
  readonly needInput: number;
  readonly needApproval: number;
  readonly onToggle: () => void;
}) {
  const { needInput, needApproval, view } = props;
  const open = useSidebarViewStore((state) => state.view === view);
  const verb = (count: number) => (count === 1 ? "needs" : "need");
  const label = [
    props.name,
    ...(needInput > 0 ? [`${needInput} ${verb(needInput)} you`] : []),
    ...(needApproval > 0 ? [`${needApproval} ${verb(needApproval)} approval`] : []),
  ];
  return (
    <SidebarMenuItem className="min-w-0 *:max-w-full">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={label.join(", ")}
            aria-pressed={open}
            data-custom={`sidebar-${view}-button`}
            isActive={open}
            onClick={props.onToggle}
            size="icon"
          >
            {props.icon}
            {needInput + needApproval > 0 ? (
              <span
                aria-hidden
                className={cn(
                  "absolute right-0.5 top-0.5 size-2 rounded-full ring-2 ring-sidebar",
                  needInput > 0 ? NEEDS_INPUT_INDIGO.dot : "bg-warning",
                )}
              />
            ) : null}
          </SidebarMenuButton>
        }
        label={label.join(" · ")}
      />
    </SidebarMenuItem>
  );
}
