/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { LayersIcon, LayersPlusIcon } from "lucide-react";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../../ui/menu";
import { Button } from "../../ui/button";
import { useSidebarHost } from "../sidebarHost";
import { openNewSpaceDialog } from "./NewSpaceDialog";
import { spaceListsThread } from "./sidebarSpaces.logic";
import { createSpace } from "./spaceActions";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

type Member = { field: "groupIds" | "projectKeys"; memberKey: string };

function createFromProject(projectKey: string, name: string) {
  const store = useSidebarSpacesStore.getState();
  const names = new Set(store.spaces.map((s) => s.name));
  let label = name;
  for (let n = 2; names.has(label); n++) label = `${name} ${n}`;
  store.addSpace(label, [projectKey]);
}

function MembershipItems(props: Member) {
  const spaces = useSidebarSpacesStore((state) => state.spaces).filter((s) => !s.rest);
  return spaces.map((space) => (
    <MenuCheckboxItem
      key={space.id}
      checked={space[props.field]?.includes(props.memberKey) ?? false}
      onCheckedChange={() =>
        useSidebarSpacesStore.getState().toggleMember(space.id, props.field, props.memberKey)
      }
    >
      {space.name}
    </MenuCheckboxItem>
  ));
}

/** Add to Space only adds. A new Space from the group takes it (tkstang/space-dots). */
export function GroupSpaceMenu({ id, name }: { id: string; name: string }) {
  const open = !useSidebarHost()?.fixedSpace;
  const hasSpaces = useSidebarSpacesStore((state) => state.spaces.some((s) => !s.rest));
  return (
    <>
      {hasSpaces ? (
        <MenuSub>
          <MenuSubTrigger>
            <LayersIcon />
            Add to Space
          </MenuSubTrigger>
          <MenuSubPopup>
            <MembershipItems field="groupIds" memberKey={id} />
          </MenuSubPopup>
        </MenuSub>
      ) : null}
      <MenuItem onClick={() => createSpace({ groups: [{ id, name }], open })}>
        <LayersPlusIcon />
        New Space from this group
      </MenuItem>
      <MenuItem onClick={() => createSpace({ groups: [{ id, name }], temporary: true, open })}>
        <LayersPlusIcon />
        New temporary Space from this group
      </MenuItem>
    </>
  );
}

export function ProjectSpaceMenu({
  projectKey,
  displayName,
}: {
  projectKey: string;
  displayName: string;
}) {
  const hasSpaces = useSidebarSpacesStore((state) => state.spaces.some((s) => !s.rest));
  return (
    <Menu>
      <MenuTrigger render={<Button variant="outline" size="sm" />}>Add to Space</MenuTrigger>
      <MenuPopup align="end">
        <MembershipItems field="projectKeys" memberKey={projectKey} />
        {hasSpaces ? <MenuSeparator /> : null}
        <MenuItem onClick={() => createFromProject(projectKey, displayName)}>
          New Space from project
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function projectSpaceActions(project: { projectKey: string; displayName: string }) {
  const spaces = useSidebarSpacesStore.getState().spaces.filter((s) => !s.rest);
  return {
    item: {
      id: "spaces",
      label: "Add to Space",
      children: [
        ...spaces.map((space) => ({
          id: `space:${space.id}`,
          label: space.name,
          checked: space.projectKeys.includes(project.projectKey),
        })),
        { id: "new-space", label: "New Space from project", separatorBefore: spaces.length > 0 },
      ],
    },
    handle(id: string | null) {
      if (id === "new-space") createFromProject(project.projectKey, project.displayName);
      else if (id?.startsWith("space:"))
        useSidebarSpacesStore
          .getState()
          .toggleMember(id.slice(6), "projectKeys", project.projectKey);
      else return false;
      return true;
    },
  };
}

type ThreadSpaceMenuId = "spaces" | "new-thread-space" | `thread-space:${string}`;

/**
 * Custom (tkstang/space-threads): the thread row's Add to Space submenu, one checkbox per Space
 * that lists the thread directly, then New Space…. Unspaced is computed, never listed.
 * `open: false` is for a Space window, as in `createSpace`.
 */
export function threadSpaceActions(
  threadKey: string,
  open = true,
  allSpaces = useSidebarSpacesStore.getState().spaces,
) {
  const spaces = allSpaces.filter((s) => !s.rest);
  const item: ContextMenuItem<ThreadSpaceMenuId> = {
    id: "spaces",
    label: "Add to Space",
    children: [
      ...spaces.map((space) => ({
        id: `thread-space:${space.id}` as const,
        label: space.name,
        checked: spaceListsThread(space, threadKey),
      })),
      { id: "new-thread-space", label: "New Space…", separatorBefore: spaces.length > 0 },
    ],
  };
  return {
    item,
    handle(id: string | null): id is ThreadSpaceMenuId {
      if (id === "new-thread-space") {
        openNewSpaceDialog({ threadKey, open });
        return true;
      }
      if (!id?.startsWith("thread-space:")) return false;
      useSidebarSpacesStore
        .getState()
        .toggleMember(id.slice("thread-space:".length), "threadKeys", threadKey);
      return true;
    },
  };
}
