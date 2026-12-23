// Custom (tkstang/captains-list): the captain's hat, and the footer button that lists captains.
import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../../ui/sidebar";
import { useCaptainsStore } from "./captainsStore";

export function HatIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M7 12.5 3.5 9.5C3 6.5 7 4 12 4s9 2.5 8.5 5.5L17 12.5Z" />
      <path d="M7 12.5V16h10v-3.5" />
      <path
        fill="currentColor"
        d="M7 16c-1.5.8-2.5 1.7-3 3 2.5-.8 5-1.2 8-1.2s5.5.4 8 1.2c-.5-1.3-1.5-2.2-3-3"
      />
      <path d="M12 7.3v2.2" strokeWidth="2.4" />
    </svg>
  );
}

/** Takes counts, not threads, so the footer renders only when what the hat says changes. */
export function CaptainsHat(props: {
  readonly needInput: number;
  readonly needApproval: number;
  readonly onToggle: () => void;
}) {
  const { needInput, needApproval } = props;
  const open = useCaptainsStore((state) => state.open);
  const verb = (count: number) => (count === 1 ? "needs" : "need");
  const label = [
    "Captains",
    ...(needInput > 0 ? [`${needInput} ${verb(needInput)} input`] : []),
    ...(needApproval > 0 ? [`${needApproval} ${verb(needApproval)} approval`] : []),
  ];
  return (
    // The margin takes back the two gaps it adds to a row that is tight at the narrowest width.
    <SidebarMenuItem className="-mx-1 shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={label.join(", ")}
            aria-pressed={open}
            data-custom="sidebar-captains-hat"
            isActive={open}
            onClick={props.onToggle}
            size="icon"
          >
            <HatIcon />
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
