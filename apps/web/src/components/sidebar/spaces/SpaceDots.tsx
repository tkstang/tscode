/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-dots): the row of dots above the sidebar's footer, one per Space.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { PlusIcon } from "lucide-react";
import { useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";

import { openContextMenuFromKeyboard } from "~/contextMenuSource";
import { isMetaGroup } from "@tscode/shared/metas-view";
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
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import { createSpace } from "./spaceActions";
import type { SpaceDotSettings } from "./spaceDots.logic";
import { spaceSnoozeLabel } from "./SpaceSnooze";
import { useClientSettings } from "~/hooks/useSettings";
import { useNeedSnoozes } from "./needSnoozeStore";
import { SpaceFace } from "./SpaceFace";
import { groupsLabel, threadGroupChoices } from "./spaceNarrowing.logic";

export function needsInputLabel(count: number): string {
  return `${count} ${count === 1 ? "needs" : "need"} you`;
}

export interface SpaceDotItem {
  readonly id: string;
  readonly name: string;
  readonly space: SidebarSpace | undefined;
  readonly needsInput: number;
}

/**
 * Drags a dot among the others of its kind, reordering as it goes; Escape puts it back. The
 * listeners are on the window because reordering moves the button itself, which would drop a
 * pointer capture.
 */
function startDotDrag(
  event: ReactPointerEvent<HTMLButtonElement>,
  id: string,
  onDrag: (dragging: boolean) => void,
) {
  const row = event.currentTarget.parentElement;
  const view = event.currentTarget.ownerDocument.defaultView;
  if (event.button !== 0 || !row || !view) return;
  const { clientX: startX, clientY: startY, pointerId } = event;
  const place = (beforeId: string | null) =>
    useSidebarSpacesStore.getState().placeSpace(id, beforeId);
  /** The dots of this one's kind, in order. All and Automations have no kind and stay put. */
  const dots = () => {
    const all = [...row.querySelectorAll<HTMLElement>("[data-space-kind]")];
    const kind = all.find((dot) => dot.dataset.spaceId === id)?.dataset.spaceKind;
    return all.filter((dot) => dot.dataset.spaceKind === kind);
  };
  const next = (ids: readonly (string | undefined)[]) => ids[ids.indexOf(id) + 1] ?? null;
  const idsNow = () => dots().map((dot) => dot.dataset.spaceId);
  // From the store: a temporary Space without a dot can sit between two that have one.
  const { spaces } = useSidebarSpacesStore.getState();
  const self = spaces.find((space) => space.id === id);
  const home = next(
    spaces.filter((space) => !space.temporary === !self?.temporary).map((space) => space.id),
  );
  let dragging = false;
  const move = (moved: PointerEvent) => {
    if (moved.pointerId !== pointerId) return;
    if (!dragging && Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5) return;
    if (!dragging) onDrag((dragging = true));
    const places = dots().map((dot) => ({
      id: dot.dataset.spaceId,
      rect: dot.getBoundingClientRect(),
    }));
    // Many Spaces wrap onto more rows. Above or below them all counts as the nearest row.
    const y = Math.min(
      Math.max(moved.clientY, Math.min(...places.map(({ rect }) => rect.top))),
      Math.max(...places.map(({ rect }) => rect.bottom)) - 1,
    );
    const before =
      places.find(
        ({ id: other, rect }) =>
          other !== id &&
          (rect.top > y || (rect.bottom > y && rect.left + rect.width / 2 > moved.clientX)),
      )?.id ?? null;
    if (before !== next(idsNow())) place(before);
  };
  const end = () => {
    controller.abort();
    if (dragging) onDrag(false);
  };
  const cancel = () => {
    if (dragging) place(home);
    end();
  };
  const controller = new AbortController();
  const { signal } = controller;
  view.addEventListener("pointermove", move, { signal });
  view.addEventListener("pointerup", end, { signal });
  view.addEventListener("pointercancel", cancel, { signal });
  view.addEventListener("blur", cancel, { signal });
  view.addEventListener(
    "keydown",
    (key) => {
      if (key.key !== "Escape" || !dragging) return;
      key.preventDefault();
      key.stopPropagation();
      cancel();
    },
    { capture: true, signal },
  );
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
  const [dragging, setDragging] = useState(false);
  // The click that ends a drag must not open the Space.
  const dragged = useRef(false);
  const until = useNeedSnoozes((state) =>
    item.space && !item.space.temporary ? state.active.get(item.id) : undefined,
  );
  const waiting = !until && item.needsInput > 0 ? needsInputLabel(item.needsInput) : null;
  const format = useClientSettings((s) => s.timestampFormat);
  const detail = until ? spaceSnoozeLabel(until, format) : waiting;
  const face = dragging || (!until && open && props.openDot === "icon");
  return (
    <SharedTooltipTrigger
      label={detail === null ? item.name : `${item.name} · ${detail}`}
      side="top"
      render={
        <button
          type="button"
          aria-pressed={open}
          aria-label={detail === null ? item.name : `${item.name}, ${detail}`}
          data-snoozed={until ? "" : undefined}
          data-needs-input={waiting === null ? undefined : ""}
          data-space-id={item.id}
          data-space-kind={
            item.space ? (item.space.temporary ? "temporary" : "permanent") : undefined
          }
          onPointerDown={(event) => {
            dragged.current = false;
            if (!item.space) return;
            startDotDrag(event, item.id, (next) => {
              if (next) dragged.current = true;
              setDragging(next);
            });
          }}
          onClick={(event) => {
            // A key press has no detail: it is never the end of a drag.
            if (!dragged.current || event.detail === 0) props.onSelect();
            dragged.current = false;
          }}
          onContextMenu={props.onOptions}
          onKeyDown={openContextMenuFromKeyboard}
          className={cn(
            "group/space-dot relative grid h-6 cursor-pointer place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            // Every dot keeps 20px of room, also with the wider box: opening one moves none of them.
            open || dragging
              ? "z-1 -mx-0.5 w-6 bg-sidebar-row-active"
              : "w-5 hover:z-1 hover:-mx-0.5 hover:w-6 hover:bg-sidebar-row-active focus-visible:z-1 focus-visible:-mx-0.5 focus-visible:w-6 focus-visible:bg-sidebar-row-active",
            dragging && "cursor-grabbing",
          )}
        >
          <SpaceFace
            id={item.id}
            space={item.space}
            small
            className={
              face ? "" : "not-group-hover/space-dot:not-group-focus-visible/space-dot:hidden"
            }
          />
          {face ? null : (
            <span
              aria-hidden
              className={cn(
                "rounded-full group-hover/space-dot:hidden group-focus-visible/space-dot:hidden",
                until
                  ? "size-[7px] bg-muted-foreground"
                  : open
                    ? "size-[7px] bg-muted-foreground dark:bg-sidebar-foreground"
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
  // custom: a Space must never hold a Meta that stands in for a group (tkstang/metas-view)
  const selected = [...useGroupSelectionStore((state) => state.groups).values()].filter(
    ({ id }) => !isMetaGroup(id),
  );
  const createEmpty = (temporary: boolean) => {
    naming.current = true;
    const id = createSpace({ temporary });
    if (id !== null && triggerRef.current) props.onCreated(id, triggerRef.current);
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
