import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";

import {
  isEmptySpaceScope,
  resolveHeldSpaceReveal,
  resolveRowMemberScope,
  spaceMembership,
  type SpaceRow,
  type HeldSpaceReveal,
} from "./sidebarSpaces.logic";
import { useSidebarSpaceScope } from "../sidebarHost";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import { resolveListedHeldSpace } from "./spaceNarrowing.logic";

export interface SpaceRouteReveal extends HeldSpaceReveal<SidebarProjectSnapshot> {
  readonly revealOpenThread: boolean;
  readonly filtersGroups: boolean;
  readonly acrossProjects: boolean;
  readonly includes: ((row: SpaceRow) => boolean) | null;
  /** False without a Space, where a hidden open thread adds its project to the filter. */
  readonly held: boolean;
}

/**
 * Keep the held Space where upstream adds the project of a hidden open thread to the filter; the
 * sidebar lists that thread on its own (`resolveSpaceVisitor`). A narrowed Space lists as its
 * narrowed members, as `useListedScopeKeys` scopes it.
 */
export function useSpaceRouteReveal(input: {
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly spaceProjectGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly allProjectGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly threads: readonly EnvironmentThreadShell[];
}): SpaceRouteReveal {
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  // custom: a Space window's sidebar lists its fixed Space (tkstang/space-window)
  const { selection, narrowing, persistedScopeKeys } = useSidebarSpaceScope();
  const held = resolveListedHeldSpace({ spaces, selection, narrowing }, persistedScopeKeys);
  if (held === null) {
    return {
      includes: null,
      revealOpenThread: true,
      filtersGroups: false,
      acrossProjects: false,
      held: false,
      scopedProjectKeys: input.scopedProjectKeys,
      revealProjectKey: null,
      folderGroups: null,
      revealFolderKey: null,
    };
  }
  const projects = isEmptySpaceScope(held.appliedKeys) ? null : input.scopedProjectKeys;
  const { includes, hasRowMembers, takenGroupIds, ...membership } = spaceMembership(
    held.space,
    spaces,
    projects,
  );
  // custom: also once a taken group reaches another of the Space's projects (tkstang/space-dots)
  const filtersGroups =
    membership.filtersGroups ||
    (takenGroupIds.size > 0 &&
      input.threads.some(
        (thread) =>
          thread.group &&
          takenGroupIds.has(thread.group.id) &&
          projects?.has(`${thread.environmentId}:${thread.projectId}`),
      ));
  // Unspaced stays strictly unassigned, even when a claimed thread is open.
  const revealOpenThread = !held.space.rest;
  // The open thread lists on its own (`resolveSpaceVisitor`), so it adds no project or folder.
  const reveal = resolveHeldSpaceReveal({
    spaceIsEmpty: projects === null,
    scopedProjectKeys: projects,
    spaceProjectGroups: input.spaceProjectGroups,
    allProjectGroups: input.allProjectGroups,
    routeProjectKey: null,
  });
  const base = { ...reveal, revealOpenThread, includes, filtersGroups, held: true };
  if (!hasRowMembers) return { ...base, acrossProjects: false };
  // Restrict the partition and folder layout to known member projects, then
  // check individual rows after partitioning to preserve Working return slots.
  return {
    ...base,
    acrossProjects: true,
    ...resolveRowMemberScope({
      scopedProjectKeys: reveal.scopedProjectKeys,
      threads: input.threads,
      includes,
      allProjectGroups: input.allProjectGroups,
    }),
  };
}
