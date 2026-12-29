// Custom (tkstang/captains-list, tkstang/metas-view): a footer icon for a sidebar view, marked
// while a thread in that view waits on the user.
import type { ReactNode } from "react";

import { NEEDS_INPUT_INDIGO } from "../Sidebar.logic";
import { SidebarIcon } from "./icons/SidebarIcons";

/** Takes counts, not threads, so the footer renders only when what the icon says changes. */
export function attentionIcon(props: {
  readonly id: "captains" | "metas" | "superpins";
  readonly name: string;
  readonly icon: ReactNode;
  readonly needInput: number;
  readonly needApproval: number;
  readonly onToggle: () => void;
}) {
  const { needInput, needApproval } = props;
  const verb = (count: number) => (count === 1 ? "needs" : "need");
  const label = [
    props.name,
    ...(needInput > 0 ? [`${needInput} ${verb(needInput)} you`] : []),
    ...(needApproval > 0 ? [`${needApproval} ${verb(needApproval)} approval`] : []),
  ];
  return (
    <SidebarIcon
      id={props.id}
      icon={props.icon}
      name={props.name}
      label={label.join(", ")}
      tooltip={label.join(" · ")}
      mark={
        needInput + needApproval > 0
          ? { dot: needInput > 0 ? NEEDS_INPUT_INDIGO.dot : "bg-warning" }
          : null
      }
      onClick={props.onToggle}
    />
  );
}
