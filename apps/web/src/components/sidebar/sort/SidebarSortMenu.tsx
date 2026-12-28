/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { ArrowDownUpIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import { setNestingEnabled, useThreadNestingStore } from "../nesting/threadNestingStore";
import {
  GROUP_SORTS,
  isOwnOrder,
  NEEDS_SORTS,
  type SidebarSort,
  THREAD_SORT_LABELS,
  THREAD_SORTS,
} from "@tscode/shared/mobile-spaces/listOrder";
import { setSidebarSort, useSidebarSortStore } from "./sidebarSortStore";

// A group's newest thread can be at work, so its activity is more than an agent's message.
const GROUP_SORT_LABELS = { ...THREAD_SORT_LABELS, recent: "Recent activity" };
const NEEDS_SORT_LABELS = { sent: "Latest sent first", quickest: "Quickest first" };

/** Custom (tkstang/sidebar-sort): the list's order, and folding every group or nested thread. */
export function SidebarSortMenu(props: {
  /** Metas by their groups always show those, so there is nothing to hide. */
  readonly keepsGroups: boolean;
  /** Folds or unfolds every group heading listed (tkstang/bulk-send). */
  readonly onSetGroupsCollapsed: (collapsed: boolean) => void;
  /** The same for every thread with others under it (tkstang/thread-nesting). Null without any. */
  readonly onSetNestsFolded: ((folded: boolean) => void) | null;
}) {
  const sort = useSidebarSortStore();
  const hideGroups = sort.hideGroups && !props.keepsGroups;
  const ownOrder = isOwnOrder(sort) && !hideGroups;
  const nesting = useThreadNestingStore((state) => state.enabled);
  const choices = <K extends "threads" | "groups" | "needs">(
    field: K,
    label: string,
    options: ReadonlyArray<SidebarSort[K]>,
    labels: Readonly<Record<SidebarSort[K], string>>,
  ) => (
    <MenuGroup>
      <MenuGroupLabel>{label}</MenuGroupLabel>
      <MenuRadioGroup
        value={sort[field]}
        onValueChange={(value: SidebarSort[K]) => setSidebarSort({ [field]: value })}
      >
        {options.map((option) => (
          <MenuRadioItem key={option} value={option}>
            <span className="flex items-center gap-2">
              {labels[option]}
              <MenuRadioItemIndicator className="ml-auto" />
            </span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuGroup>
  );
  return (
    <Menu>
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={ownOrder ? "Sort and fold" : "Sort and fold, not your own order"}
            data-custom="sidebar-sort-button"
            className={cn(
              "grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
              ownOrder ? "text-sidebar-muted-foreground" : "text-sidebar-foreground",
            )}
          />
        }
      >
        <ArrowDownUpIcon className="size-3" />
      </MenuTrigger>
      <MenuPopup align="end">
        {choices("threads", "Sort threads by", THREAD_SORTS, THREAD_SORT_LABELS)}
        {hideGroups ? null : (
          <>
            <MenuSeparator />
            {choices("groups", "Sort groups by", GROUP_SORTS, GROUP_SORT_LABELS)}
          </>
        )}
        {ownOrder ? null : (
          <p className="max-w-56 px-2 py-1 text-xs text-muted-foreground">
            {hideGroups
              ? "Dragging to reorder is off while groups are hidden."
              : "Dragging to reorder is off. Set both to Your own order to turn it on."}
          </p>
        )}
        {/* custom: tkstang/needs-you-panel */}
        <MenuSeparator />
        {choices("needs", "Sort Needs you by", NEEDS_SORTS, NEEDS_SORT_LABELS)}
        <MenuSeparator />
        {/* custom: tkstang/list-order */}
        {props.keepsGroups ? null : (
          <MenuCheckboxItem
            variant="switch"
            checked={!sort.hideGroups}
            onCheckedChange={(checked) => setSidebarSort({ hideGroups: checked !== true })}
          >
            Show groups
          </MenuCheckboxItem>
        )}
        {/* custom: tkstang/thread-nesting */}
        <MenuCheckboxItem
          variant="switch"
          checked={nesting}
          onCheckedChange={(checked) => setNestingEnabled(checked === true)}
        >
          Nest started threads
        </MenuCheckboxItem>
        <MenuItem disabled={hideGroups} onClick={() => props.onSetGroupsCollapsed(true)}>
          <MenuItemLabel>Collapse all groups</MenuItemLabel>
        </MenuItem>
        <MenuItem disabled={hideGroups} onClick={() => props.onSetGroupsCollapsed(false)}>
          <MenuItemLabel>Expand all groups</MenuItemLabel>
        </MenuItem>
        {/* Leaves collapsed groups closed: their threads show unfolded once the group opens. */}
        <MenuItem
          disabled={props.onSetNestsFolded === null}
          onClick={() => props.onSetNestsFolded?.(true)}
        >
          <MenuItemLabel>Collapse all nested threads</MenuItemLabel>
        </MenuItem>
        <MenuItem
          disabled={props.onSetNestsFolded === null}
          onClick={() => props.onSetNestsFolded?.(false)}
        >
          <MenuItemLabel>Expand all nested threads</MenuItemLabel>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
