/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-dots): the row of dots above the sidebar's footer, one per Space.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { PlusIcon } from "lucide-react";
import { useRef, type MouseEvent } from "react";

import { openContextMenuFromKeyboard } from "~/contextMenuSource";
import { useGroupSelectionStore } from "~/groupSelectionStore";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { Button } from "../../ui/button";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../../ui/menu";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import type { SidebarSpace } from "./sidebarSpaces.logic";
import { createSpace } from "./spaceActions";
import type { SpaceDotSettings } from "./spaceDots.logic";
import { SpaceFace } from "./SpaceFace";
import { groupsLabel, threadGroupChoices } from "./spaceNarrowing.logic";

export function needsInputLabel(count: number): string {
  return `${count} ${count === 1 ? "needs" : "need"} input`;
}

export interface SpaceDotItem {
  readonly id: string;
  readonly name: string;
  readonly space: SidebarSpace | undefined;
  readonly needsInput: number;
}

export function SpaceDots(props: {
  readonly permanent: readonly SpaceDotItem[];
  readonly temporary: readonly SpaceDotItem[];
  readonly activeId: string | null;
  readonly openDot: SpaceDotSettings["openDot"];
  readonly onSelect: (id: string) => void;
  readonly onOptions: (id: string, anchor: Element) => void;
  /** An empty Space was made, so its options open to name it. */
  readonly onCreated: (id: string, anchor: Element) => void;
  /** Whether the open Space lists a thread, for the groups the + menu offers. */
  readonly listsThread: (thread: EnvironmentThreadShell) => boolean;
}) {
  const dot = (item: SpaceDotItem) => (
    <SpaceDot
      key={item.id}
      item={item}
      open={item.id === props.activeId}
      openDot={props.openDot}
      onSelect={() => props.onSelect(item.id)}
      onOptions={(event) => {
        event.preventDefault();
        event.stopPropagation();
        props.onOptions(item.id, event.currentTarget);
      }}
    />
  );
  return (
    <div
      data-custom="sidebar-space-dots"
      className="relative flex min-h-10 shrink-0 items-center justify-center border-t border-sidebar-border px-11"
    >
      <div
        role="group"
        aria-label="Spaces"
        className="flex min-w-0 flex-wrap items-center justify-center"
      >
        {props.permanent.map(dot)}
        {props.temporary.length > 0 ? <span className="w-3" /> : null}
        {props.temporary.map(dot)}
      </div>
      <div className="absolute end-2 top-1">
        <NewSpaceMenu onCreated={props.onCreated} listsThread={props.listsThread} />
      </div>
    </div>
  );
}

function SpaceDot(props: {
  readonly item: SpaceDotItem;
  readonly open: boolean;
  readonly openDot: SpaceDotSettings["openDot"];
  readonly onSelect: () => void;
  readonly onOptions: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { item, open } = props;
  const waiting = item.needsInput > 0 ? needsInputLabel(item.needsInput) : null;
  const face = open && props.openDot === "icon";
  return (
    <SharedTooltipTrigger
      label={waiting === null ? item.name : `${item.name} · ${waiting}`}
      side="top"
      render={
        <button
          type="button"
          aria-pressed={open}
          aria-label={waiting === null ? item.name : `${item.name}, ${waiting}`}
          data-needs-input={waiting === null ? undefined : ""}
          onClick={props.onSelect}
          onContextMenu={props.onOptions}
          onKeyDown={openContextMenuFromKeyboard}
          className={cn(
            "group/space-dot relative grid h-8 cursor-pointer place-items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            open
              ? "mx-1 w-8 bg-sidebar-row-active"
              : // Wider while pointed at, without moving its neighbors.
                "w-[18px] hover:z-1 hover:-mx-[5px] hover:w-7 hover:bg-sidebar-row-active focus-visible:z-1 focus-visible:-mx-[5px] focus-visible:w-7 focus-visible:bg-sidebar-row-active",
          )}
        >
          <SpaceFace
            id={item.id}
            space={item.space}
            className={
              face ? "" : "not-group-hover/space-dot:not-group-focus-visible/space-dot:hidden"
            }
          />
          {face ? null : (
            <span
              aria-hidden
              className={cn(
                "rounded-full group-hover/space-dot:hidden group-focus-visible/space-dot:hidden",
                open
                  ? "size-2.5 bg-muted-foreground dark:bg-sidebar-foreground"
                  : cn(
                      "size-[5px]",
                      waiting === null ? "bg-sidebar-foreground/38" : NEEDS_INPUT_INDIGO.dot,
                    ),
              )}
            />
          )}
        </button>
      }
    />
  );
}

/** dec_5n5wck3xwlcf */
function NewSpaceMenu(props: {
  readonly onCreated: (id: string, anchor: Element) => void;
  readonly listsThread: (thread: EnvironmentThreadShell) => boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // The new Space's options take the focus, so the closing menu must not pull it back to the +.
  const naming = useRef(false);
  // custom: selected groups are named here instead of picked from a list (tkstang/bulk-send)
  const selected = [...useGroupSelectionStore((state) => state.groups).values()];
  const createEmpty = (temporary: boolean) => {
    naming.current = true;
    const id = createSpace({ temporary });
    if (triggerRef.current) props.onCreated(id, triggerRef.current);
  };
  return (
    <Menu
      onOpenChange={(open) => {
        if (open) naming.current = false;
      }}
    >
      <MenuTrigger
        ref={triggerRef}
        render={<Button size="icon-sm" variant="ghost-muted" aria-label="New Space" />}
      >
        <PlusIcon />
      </MenuTrigger>
      <MenuPopup side="top" align="end" finalFocus={() => !naming.current}>
        <MenuItem onClick={() => createEmpty(false)}>
          <MenuItemLabel>New Space…</MenuItemLabel>
        </MenuItem>
        <MenuItem onClick={() => createEmpty(true)}>
          <MenuItemLabel>New temporary Space…</MenuItemLabel>
        </MenuItem>
        <MenuSeparator />
        {[false, true].map((temporary) =>
          selected.length > 0 ? (
            <MenuItem
              key={String(temporary)}
              onClick={() => createSpace({ groups: selected, temporary })}
            >
              <MenuItemLabel>
                {`New ${temporary ? "temporary " : ""}Space from ${groupsLabel(selected)}`}
              </MenuItemLabel>
            </MenuItem>
          ) : (
            <MenuSub key={String(temporary)}>
              <MenuSubTrigger>
                {temporary ? "New temporary Space from a group" : "New Space from a group"}
              </MenuSubTrigger>
              <MenuSubPopup>
                <GroupItems temporary={temporary} listsThread={props.listsThread} />
              </MenuSubPopup>
            </MenuSub>
          ),
        )}
      </MenuPopup>
    </Menu>
  );
}

/** Mounted only while its submenu is open, so the dots don't follow every thread change. */
function GroupItems(props: {
  readonly temporary: boolean;
  readonly listsThread: (thread: EnvironmentThreadShell) => boolean;
}) {
  const groups = threadGroupChoices(useQuietThreadShells().filter(props.listsThread));
  if (groups.length === 0) return <MenuItem disabled>No groups in this Space</MenuItem>;
  return groups.map(({ key, label }) => (
    <MenuItem
      key={key}
      onClick={() =>
        createSpace({ groups: [{ id: key, name: label }], temporary: props.temporary })
      }
    >
      <MenuItemLabel>{label}</MenuItemLabel>
    </MenuItem>
  ));
}
