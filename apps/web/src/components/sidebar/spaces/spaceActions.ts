/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-dots): making, opening and removing Spaces from anywhere in the app.
import { settlePromise } from "@t3tools/client-runtime/state/runtime";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { readLocalApi } from "~/localApi";
import { readThreadShells } from "~/state/entities";
import { useUiStateStore } from "~/uiStateStore";
import { toastManager } from "../../ui/toast";
import { showPickedSpace } from "../sidebarViewStore";
import { resolveHeldSelection, spaceSelectionKeys } from "./sidebarSpaces.logic";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import { refuseFollowedEdit } from "./spaceFollow";
import type { TakenGroup } from "./spaceDots.logic";

export interface SpaceGroup {
  readonly id: string;
  readonly name: string;
}

function openSpace(id: string) {
  const store = useSidebarSpacesStore.getState();
  const space = store.spaces.find((candidate) => candidate.id === id);
  if (!space) return;
  clearSidebarSelection();
  showPickedSpace();
  const keys = spaceSelectionKeys(space, store.spaces, []);
  store.setSelection({ spaceId: id, appliedKeys: keys });
  useUiStateStore.getState().setSidebarProjectScopeKeys(keys);
}

/** The groups with the projects that hold their loaded threads. */
function describeGroups(groupIds: readonly string[]): TakenGroup[] {
  const refs = new Map(groupIds.map((id) => [id, new Set<string>()]));
  for (const thread of readThreadShells()) {
    if (thread.group) {
      refs.get(thread.group.id)?.add(`${thread.environmentId}:${thread.projectId}`);
    }
  }
  return [...refs].map(([groupId, projectRefs]) => ({ groupId, projectRefs: [...projectRefs] }));
}

function notify(title: string, description: string, undo?: () => void) {
  const id = toastManager.add({
    type: "success",
    title,
    description,
    ...(undo
      ? {
          actionProps: {
            children: "Undo",
            onClick: () => {
              undo();
              toastManager.close(id);
            },
          },
        }
      : {}),
  });
}

/**
 * Makes a Space and opens it. Groups given to a permanent Space move into it, with a notice to
 * undo that; a temporary Space only shows them (dec_7hct5vpd4a5y). Takes any number of groups.
 * `open: false` leaves the main window where it is, for a Space window's sidebar.
 */
export function createSpace(
  input: {
    /** Left out, the Space is named after its first group. */
    readonly name?: string;
    readonly groups?: readonly SpaceGroup[];
    readonly projectKeys?: readonly string[];
    readonly threadKeys?: readonly string[];
    readonly temporary?: boolean;
    readonly open?: boolean;
  } = {},
): string | null {
  const { groups = [], projectKeys = [], threadKeys, temporary = false, open = true } = input;

  const store = useSidebarSpacesStore.getState();
  const scopeKeys = useUiStateStore.getState().sidebarProjectScopeKeys;
  const before = {
    selection: store.selection,
    scopeKeys,
    held: resolveHeldSelection(store, scopeKeys) !== null,
  };
  const first = input.name?.trim() || groups[0]?.name.trim() || "New Space";
  const base = groups.length > 1 ? `${first} + ${groups.length - 1}` : first;
  const names = new Set(store.spaces.map((space) => space.name));
  let name = base;
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
  const groupIds = groups.map((group) => group.id);
  const id = store.addSpace(name, projectKeys, groupIds, temporary, threadKeys);
  if (id === null) return null;
  if (!temporary) store.takeGroups(id, describeGroups(groupIds));
  if (open) openSpace(id);
  if (groups.length === 0) return id;
  if (temporary) {
    notify("Temporary Space made", "The threads also stay in their own Space.");
    return id;
  }
  notify("Space made", movedNotice(groups.length), () => {
    if (refuseFollowedEdit()) return;
    const current = useSidebarSpacesStore.getState();
    const ui = useUiStateStore.getState();
    const held = resolveHeldSelection(current, ui.sidebarProjectScopeKeys)?.space.id === id;
    current.removeSpace(id);
    if (!held) return;
    const { spaces } = useSidebarSpacesStore.getState();
    const { selection, scopeKeys } = before;
    // The Space open before may be gone by now; removing this one already left it for All.
    if (before.held && resolveHeldSelection({ spaces, selection }, scopeKeys) === null) return;
    current.setSelection(selection);
    ui.setSidebarProjectScopeKeys([...scopeKeys]);
  });
  return id;
}

const movedNotice = (count: number) =>
  `${count === 1 ? "The group" : `${count} groups`} moved here and no longer ${count === 1 ? "lists" : "list"} in your other Spaces.`;

/** Makes a temporary Space permanent, which takes its groups as a new Space from them would. */
export function makeSpacePermanent(id: string) {
  const store = useSidebarSpacesStore.getState();
  const space = store.spaces.find((candidate) => candidate.id === id);
  if (!space?.temporary || refuseFollowedEdit()) return;
  const groupIds = space.groupIds ?? [];
  store.setTemporary(id, false);
  store.takeGroups(id, describeGroups(groupIds));
  notify(
    `${space.name} is permanent`,
    groupIds.length > 0 ? movedNotice(groupIds.length) : "It now keeps its place and its dot.",
    () => {
      const current = useSidebarSpacesStore.getState();
      current.setTemporary(id, true, "undo-promotion");
      if (space.keepDot) current.setKeepDot(id, true);
    },
  );
}

/** Asks first, as Settings does (Thomas, 2026-12-14). */
export async function confirmRemoveSpace(space: {
  readonly id: string;
  readonly name: string;
}): Promise<void> {
  const api = readLocalApi();
  if (!api) return;
  const { spaces } = useSidebarSpacesStore.getState();
  if (!spaces.find(({ id }) => id === space.id)?.temporary && refuseFollowedEdit()) return;
  const confirmed = await settlePromise(() =>
    api.dialogs.confirm(
      [
        `Delete ${space.name}?`,
        "Its projects, thread groups and threads stay; only the Space is removed.",
      ].join("\n"),
      { variant: "destructive" },
    ),
  );
  if (confirmed._tag === "Failure" || !confirmed.value) return;
  useSidebarSpacesStore.getState().removeSpace(space.id);
}
