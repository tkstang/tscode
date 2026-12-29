/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { randomUUID } from "~/lib/utils";
import { readThreadShells } from "~/state/entities";
import type { useSetThreadGroups } from "../../ThreadGroupDialog";
import { toastManager } from "../../ui/toast";
import { refuseFollowedEdit } from "../spaces/spaceFollow";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import {
  liveGroupLinks,
  MAX_GROUP_LINKS,
  liveGroupIds,
  subgroupMembers,
  subgroupProblem,
} from "@tscode/shared/mobile-spaces/groupLinks";
import { setOuterGroup, useGroupNestingStore } from "./groupNestingStore";

function refuseFullGroupList() {
  toastManager.add({
    type: "info",
    title: `You can nest up to ${MAX_GROUP_LINKS} groups`,
    description: "Take a group out first.",
  });
  return false;
}

const keyOf = ({ environmentId, id }: EnvironmentThreadShell) => `${environmentId}:${id}`;

/**
 * Custom (tkstang/group-nesting): puts a group inside another, or takes it out, with Undo. False when
 * this Mac follows another, whose groups can't be changed here.
 */
export function placeGroup(
  group: Pick<ThreadGroup, "id" | "name">,
  outer: Pick<ThreadGroup, "id" | "name"> | null,
): boolean {
  if (refuseFollowedEdit()) return false;
  const undo = setOuterGroup(group.id, outer?.id ?? null);
  if (!undo) return refuseFullGroupList();
  const toast = toastManager.add({
    type: "success",
    title: outer ? `Put inside ${outer.name}` : "Taken out",
    description: outer
      ? `${group.name} now lists and folds with ${outer.name}.`
      : `${group.name} lists by itself again.`,
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        // This Mac can start following while the notice is up.
        if (!refuseFollowedEdit() && !undo()) refuseFullGroupList();
      },
    },
  });
  return true;
}

/** Lists a new group in every Space that lists `outerId`, or its threads would leave those Spaces. */
function listWithOuter(groupId: string, outerId: string): () => void {
  const toggle = (id: string) =>
    useSidebarSpacesStore.getState().toggleMember(id, "groupIds", groupId);
  const added = useSidebarSpacesStore
    .getState()
    .spaces.filter(({ groupIds }) => groupIds?.includes(outerId))
    .map(({ id }) => id);
  added.forEach(toggle);
  return () => {
    for (const { id, groupIds } of useSidebarSpacesStore.getState().spaces)
      if (added.includes(id) && groupIds?.includes(groupId)) toggle(id);
  };
}

/**
 * Makes a group of `threads` inside `outer`, the group they are in, with Undo. False when no thread
 * moved, which `setGroups` reports.
 */
export async function createSubgroup(input: {
  readonly outer: ThreadGroup;
  readonly name: string;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly setGroups: ReturnType<typeof useSetThreadGroups>;
}): Promise<boolean> {
  const { outer, name, setGroups } = input;
  if (refuseFollowedEdit()) return false;
  // Read again: threads can settle or leave while the dialog is open.
  const shells = readThreadShells().filter((thread) => thread.archivedAt === null);
  const members = subgroupMembers(shells, outer.id);
  const picked = new Set(input.threads.map(keyOf));
  const threads = members.filter((thread) => picked.has(keyOf(thread)));
  const links = liveGroupLinks(useGroupNestingStore.getState().links, liveGroupIds(shells));
  const issue = subgroupProblem(links, outer.id, threads.length, members.length);
  const problem =
    issue === "inner"
      ? `${outer.name} is inside another group now, and groups go two levels deep.`
      : issue === "gone"
        ? `The threads you picked are settled or no longer in ${outer.name}.`
        : issue === "empty"
          ? `${outer.name} would have no thread left that isn’t settled.`
          : null;
  if (problem !== null) {
    toastManager.add({ type: "info", title: "No subgroup made", description: problem });
    return false;
  }
  const group = { id: randomUUID(), name };
  // First, so the new group never lists on its own while the threads move.
  const unlink = setOuterGroup(group.id, outer.id);
  if (!unlink) return refuseFullGroupList();
  const unlist = listWithOuter(group.id, outer.id);
  const takeOut = () => {
    unlink();
    unlist();
  };
  const failed = await setGroups(threads.map((thread) => ({ thread, group })));
  const kept = new Set(failed.map(({ thread }) => thread));
  const moved = threads.filter((thread) => !kept.has(thread));
  if (moved.length === 0) {
    takeOut();
    return false;
  }
  const toast = toastManager.add({
    type: "success",
    title: `Made ${name} in ${outer.name}`,
    description:
      moved.length === 1 ? "1 thread moved there." : `${moved.length} threads moved there.`,
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        // This Mac can start following while the notice is up.
        if (refuseFollowedEdit()) return;
        // One that went to another group since stays there.
        void setGroups(
          moved.map((thread) => ({ thread: { ...thread, group }, group: thread.group ?? null })),
        ).then((left) => {
          if (left.length === 0) takeOut();
        });
      },
    },
  });
  return true;
}
