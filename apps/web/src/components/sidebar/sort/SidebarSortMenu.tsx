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
  type SidebarSort,
  THREAD_SORTS,
  type ThreadSort,
} from "./sidebarSort.logic";
import { setSidebarSort, useSidebarSortStore } from "./sidebarSortStore";

const SORT_LABELS: Readonly<Record<ThreadSort, string>> = {
  recent: "Recent activity",
  mine: "Your last message",
  name: "Name",
  own: "Your own order",
};

/** Custom (tkstang/sidebar-sort): the list's order, and folding every group or nested thread. */
export function SidebarSortMenu(props: {
  /** Folds or unfolds every group heading listed (tkstang/bulk-send). */
  readonly onSetGroupsCollapsed: (collapsed: boolean) => void;
  /** The same for every thread with others under it (tkstang/thread-nesting). Null without any. */
  readonly onSetNestsFolded: ((folded: boolean) => void) | null;
}) {
  const sort = useSidebarSortStore();
  const ownOrder = isOwnOrder(sort);
  const nesting = useThreadNestingStore((state) => state.enabled);
  const choices = <K extends keyof SidebarSort>(
    field: K,
    label: string,
    options: ReadonlyArray<SidebarSort[K]>,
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
              {SORT_LABELS[option]}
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
        {choices("threads", "Sort threads by", THREAD_SORTS)}
        <MenuSeparator />
        {choices("groups", "Sort groups by", GROUP_SORTS)}
        {ownOrder ? null : (
          <p className="max-w-56 px-2 py-1 text-xs text-muted-foreground">
            Dragging to reorder is off. Set both to Your own order to turn it on.
          </p>
        )}
        <MenuSeparator />
        {/* custom: tkstang/thread-nesting */}
        <MenuCheckboxItem
          variant="switch"
          checked={nesting}
          onCheckedChange={(checked) => setNestingEnabled(checked === true)}
        >
          Nest started threads
        </MenuCheckboxItem>
        <MenuItem onClick={() => props.onSetGroupsCollapsed(true)}>
          <MenuItemLabel>Collapse all groups</MenuItemLabel>
        </MenuItem>
        <MenuItem onClick={() => props.onSetGroupsCollapsed(false)}>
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
