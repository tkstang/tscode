/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CornerDownRightIcon,
  CornerLeftUpIcon,
  FolderTreeIcon,
} from "lucide-react";
import type { ReactNode, SyntheticEvent } from "react";

import { cn } from "~/lib/utils";
import { MenuItem, MenuSeparator, MenuSub, MenuSubPopup, MenuSubTrigger } from "../../ui/menu";

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Custom (tkstang/group-nesting): the groups inside a group, drawn in its heading's list item. So
 * they move with it, and a drop never takes one of their rows for its bounds. Their presses must not
 * start its drag or open its menu.
 */
export function InnerGroups(props: {
  readonly groups: ReadonlyArray<{ readonly id: string; readonly rows: readonly ReactNode[] }>;
  /** Threads of the outer group list below, so the line goes on to them. */
  readonly continues: boolean;
  /** The open thread is in the outer group. */
  readonly active: boolean;
}) {
  return (
    <ul
      role="presentation"
      data-inner-groups=""
      className="flex flex-col gap-px"
      onPointerDown={stopPropagation}
      onContextMenu={stopPropagation}
    >
      {props.groups.map(({ id, rows }, index) => (
        <li key={id} role="presentation" className="relative list-none ps-5">
          {/* The connector of a grouped row, down to the middle of an inner heading. */}
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute start-3 -top-px bottom-0 w-2 text-sidebar-foreground",
              props.active ? "opacity-40" : "opacity-20",
            )}
          >
            {index < props.groups.length - 1 || props.continues ? (
              <span className="absolute inset-y-0 start-0 border-s border-current" />
            ) : null}
            <span className="absolute start-0 top-0 h-[calc(--spacing(4.25)+1px)] w-full rounded-es border-s border-b border-current" />
          </span>
          <ul role="presentation" className="flex flex-col gap-px">
            {rows}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export interface GroupPlacement {
  /** The groups it can go inside. */
  readonly choices: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  /** The group it is inside. */
  readonly outerName: string | null;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  /** Null where a group can't hold another: inside one itself, or with no thread to put in it. */
  readonly onNewSubgroup: (() => void) | null;
  readonly onPutInside: (outerId: string) => void;
  readonly onTakeOut: () => void;
  readonly onMove: (step: -1 | 1) => void;
}

/** Where a group lists: its place among its neighbors, and the group it is inside. */
export function GroupPlacementItems({ placement }: { readonly placement: GroupPlacement }) {
  const { choices, outerName } = placement;
  return (
    <>
      {placement.onNewSubgroup || choices.length > 0 || outerName !== null ? (
        <MenuSeparator />
      ) : null}
      {placement.onNewSubgroup === null ? null : (
        <MenuItem onClick={placement.onNewSubgroup}>
          <FolderTreeIcon />
          New subgroup…
        </MenuItem>
      )}
      {choices.length > 0 ? (
        <MenuSub>
          <MenuSubTrigger>
            <CornerDownRightIcon />
            Put inside
          </MenuSubTrigger>
          <MenuSubPopup>
            {choices.map(({ id, name }) => (
              <MenuItem key={id} onClick={() => placement.onPutInside(id)}>
                {name}
              </MenuItem>
            ))}
          </MenuSubPopup>
        </MenuSub>
      ) : null}
      {outerName === null ? null : (
        <MenuItem onClick={placement.onTakeOut}>
          <CornerLeftUpIcon />
          Take out of {outerName}
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem disabled={!placement.canMoveUp} onClick={() => placement.onMove(-1)}>
        <ArrowUpIcon />
        Move up
      </MenuItem>
      <MenuItem disabled={!placement.canMoveDown} onClick={() => placement.onMove(1)}>
        <ArrowDownIcon />
        Move down
      </MenuItem>
    </>
  );
}
