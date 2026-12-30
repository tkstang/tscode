/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/bulk-send): the menu of the selected thread groups, and what one group's own menu
// gains. See fork/features/bulk-send.md.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isMetaGroup } from "@tscode/shared/metas-view";
import {
  CheckCheckIcon,
  CircleCheckIcon,
  Columns2Icon,
  FoldVerticalIcon,
  FolderTreeIcon,
  FunnelIcon,
  LayersIcon,
  LayersPlusIcon,
  SendIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { SPLIT_COPY } from "~/splitPanes/copy";
import { useUiStateStore } from "~/uiStateStore";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
} from "../../ui/menu";
import { type GroupPlacement, GroupPlacementItems } from "../nesting/InnerGroups";
import { useSidebarHost } from "../sidebarHost";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { createSpace, type SpaceGroup } from "../spaces/spaceActions";
import { GroupSpaceMenu } from "../spaces/SpaceMembershipMenu";
import { narrowToGroups } from "../spaces/spaceNarrowing.logic";
import { BulkSnoozeItems } from "./BulkSnoozeItems";
import { isUnreadThread, markThreads } from "./bulkRead";
import { countOf, isFinishedThread, isSetAside } from "./bulkSend.logic";
import { sendMessageTo } from "./bulkThreadActions";

/** What the sidebar supplies. All of it is read or run from an open menu, never while drawing rows. */
export interface BulkGroupActions {
  /** The groups' threads this sidebar lists, in any section, closed ones included. */
  readonly threadsOf: (groupIds: ReadonlySet<string>) => ReadonlyArray<EnvironmentThreadShell>;
  /** Null where splits don't show: a Space window, or a narrow one (tkstang/open-as-split). */
  readonly openAsSplit: ((threads: ReadonlyArray<EnvironmentThreadShell>) => void) | null;
  readonly settle: (threads: ReadonlyArray<EnvironmentThreadShell>) => void;
  /** Whether every listed heading of the groups is folded. */
  readonly areCollapsed: (groupIds: ReadonlySet<string>) => boolean;
  readonly setCollapsed: (groupIds: ReadonlySet<string>, collapsed: boolean) => void;
}

/** Mounted only while its menu is open, so its counts are read once. */
export function BulkGroupItems(props: {
  readonly groups: ReadonlyArray<SpaceGroup>;
  readonly actions: BulkGroupActions;
  readonly children?: ReactNode;
  readonly edit?: ReactNode;
  readonly placement?: GroupPlacement | null;
}) {
  const { groups, actions } = props;
  const fixedSpace = !!useSidebarHost()?.fixedSpace;
  // custom: a Space must never hold a Meta that stands in for a group (tkstang/metas-view)
  const standIns = groups.some((group) => isMetaGroup(group.id));
  const [ids] = useState(() => new Set(groups.map((group) => group.id)));
  const [threads] = useState(() => actions.threadsOf(ids));
  const [recipients] = useState(() =>
    threads.filter((thread) => !isSetAside(thread, new Date().toISOString())),
  );
  const [collapsed] = useState(() => actions.areCollapsed(ids));
  const [unread] = useState(() => threads.filter(isUnreadThread));
  const [finishedCount] = useState(
    () => threads.filter((thread) => isFinishedThread(thread, new Date().toISOString())).length,
  );
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  const selection = useSidebarSpacesStore((state) => state.selection);
  const persistedScopeKeys = useUiStateStore((state) => state.sidebarProjectScopeKeys);
  const several = groups.length > 1;
  const these = several ? `these (${groups.length})` : "this group";
  const narrowing = narrowToGroups({ spaces, selection }, persistedScopeKeys, groups);
  return (
    <>
      {actions.openAsSplit === null ? null : (
        <MenuItem
          disabled={recipients.length < 2}
          onClick={() => actions.openAsSplit?.(recipients)}
        >
          <Columns2Icon />
          {SPLIT_COPY.openAsSplit(recipients.length)}
        </MenuItem>
      )}
      <MenuItem
        disabled={recipients.length === 0}
        onClick={() => sendMessageTo(recipients, "group")}
      >
        <SendIcon />
        {`Send message to ${countOf(recipients.length, "thread")}…`}
      </MenuItem>
      <MenuSeparator />
      {props.children}
      <BulkSnoozeItems scope={{ kind: "groups", ids }} />
      <MenuItem
        disabled={finishedCount === 0}
        onClick={() => {
          // Read again: a thread can start working or ask something while the menu is open.
          const now = new Date().toISOString();
          actions.settle(actions.threadsOf(ids).filter((thread) => isFinishedThread(thread, now)));
          clearSidebarSelection();
        }}
      >
        <CircleCheckIcon />
        {`Settle ${countOf(finishedCount, "finished thread")}`}
      </MenuItem>
      <MenuItem
        disabled={unread.length === 0}
        onClick={() => {
          void markThreads(unread, "Read");
          clearSidebarSelection();
        }}
      >
        <CheckCheckIcon />
        Mark all as read
      </MenuItem>
      {props.edit || !standIns ? <MenuSeparator /> : null}
      {props.edit}
      {standIns ? null : (
        <MenuSub>
          <MenuSubTrigger>
            <FolderTreeIcon />
            Organize
          </MenuSubTrigger>
          <MenuSubPopup>
            {several ? (
              <SeveralGroupsSpaceItems groups={groups} open={!fixedSpace} />
            ) : (
              <GroupSpaceMenu id={groups[0]!.id} name={groups[0]!.name} />
            )}
            {props.placement ? <GroupPlacementItems placement={props.placement} /> : null}
          </MenuSubPopup>
        </MenuSub>
      )}
      <MenuSeparator />
      {fixedSpace || standIns ? null : (
        <MenuItem
          disabled={narrowing === null}
          onClick={() => {
            useSidebarSpacesStore.getState().setNarrowing(narrowing);
            clearSidebarSelection();
          }}
        >
          <FunnelIcon />
          {`Show only ${these}`}
        </MenuItem>
      )}
      <MenuItem
        onClick={() => {
          actions.setCollapsed(ids, !collapsed);
          clearSidebarSelection();
        }}
      >
        <FoldVerticalIcon />
        {`${collapsed ? "Expand" : "Collapse"} ${several ? `(${groups.length})` : "group"}`}
      </MenuItem>
    </>
  );
}

function SeveralGroupsSpaceItems(props: {
  readonly groups: ReadonlyArray<SpaceGroup>;
  readonly open: boolean;
}) {
  const { groups, open } = props;
  const spaces = useSidebarSpacesStore((state) => state.spaces).filter((space) => !space.rest);
  return (
    <>
      {spaces.length > 0 ? (
        <MenuSub>
          <MenuSubTrigger>
            <LayersIcon />
            Add to Space
          </MenuSubTrigger>
          <MenuSubPopup>
            {spaces.map((space) => {
              const missing = groups.filter((group) => !space.groupIds?.includes(group.id));
              return (
                <MenuCheckboxItem
                  key={space.id}
                  checked={missing.length === 0}
                  // Adds the ones that are missing; with none missing, takes them all out again.
                  onCheckedChange={() => {
                    const { toggleMember } = useSidebarSpacesStore.getState();
                    for (const group of missing.length > 0 ? missing : groups) {
                      toggleMember(space.id, "groupIds", group.id);
                    }
                  }}
                >
                  {space.name}
                </MenuCheckboxItem>
              );
            })}
          </MenuSubPopup>
        </MenuSub>
      ) : null}
      {[false, true].map((temporary) => (
        <MenuItem
          key={String(temporary)}
          onClick={() => {
            if (createSpace({ groups, temporary, open }) !== null) clearSidebarSelection();
          }}
        >
          <LayersPlusIcon />
          {`New ${temporary ? "temporary " : ""}Space from these (${groups.length})`}
        </MenuItem>
      ))}
    </>
  );
}

export interface SeveralGroupsMenuRequest {
  readonly x: number;
  readonly y: number;
  readonly groups: ReadonlyArray<SpaceGroup>;
}

/** The menu a selected heading opens in place of its own while several groups are selected. */
export function SeveralGroupsMenu(props: {
  /** Null while it is closed. */
  readonly request: SeveralGroupsMenuRequest | null;
  readonly onClose: () => void;
  readonly actions: BulkGroupActions;
}) {
  const { request } = props;
  // Its items clear the selection, and the popup still draws while it fades out.
  const [shown, setShown] = useState(request);
  if (request !== null && request !== shown) setShown(request);
  return (
    <Menu
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      {shown ? (
        <MenuPopup
          align="start"
          sideOffset={0}
          anchor={{
            getBoundingClientRect: () =>
              DOMRect.fromRect({ x: shown.x, y: shown.y, width: 0, height: 0 }),
          }}
        >
          <BulkGroupItems groups={shown.groups} actions={props.actions} />
        </MenuPopup>
      ) : null}
    </Menu>
  );
}
