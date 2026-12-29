import type { HomeProjectScope } from "@t3tools/client-runtime/state/home-project-scopes";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { isPickableProjectMember } from "@t3tools/client-runtime/state/project-grouping";
import type { spaceIndex } from "./inbox.ts";
/**
 * Custom (tkstang/new-thread-picker): where a new thread lands among the sidebar's Spaces, from
 * the draft's group and project, by the same membership rules the sidebar lists with.
 */
import {
  resolveSpaceRowMembership,
  type SidebarSpace,
  type SpaceRow,
} from "./sidebarSpaces.logic.ts";

/** What the line reads when no Space, Unspaced included, would list the thread. */
export const UNSPACED_LABEL = "Unspaced";

/** The Spaces whose own view would list a thread with this project and group, in Space order. */
export function resolveLandingSpaces(input: {
  readonly spaces: readonly SidebarSpace[];
  readonly pickableKeys: readonly string[];
  readonly memberProjectKeys: (groupKey: string) => readonly string[];
  readonly row: SpaceRow;
}): readonly SidebarSpace[] {
  return input.spaces.filter((space) => resolveSpaceRowMembership({ ...input, space })(input.row));
}

/** A temporary Space only shows the thread, so it is never where it lands (tkstang/space-dots). */
export function formatLandsIn(landing: readonly SidebarSpace[]): string {
  const names = landing.filter((space) => !space.temporary).map((space) => space.name);
  return names.length === 0 ? UNSPACED_LABEL : names.join(", ");
}

export interface HeldSpaceHint {
  readonly spaceId: string;
  readonly spaceName: string;
  /** The logical project key to add to the Space. */
  readonly projectKey: string;
}

/**
 * The hint shown while a real Space is held (not All, Unspaced or Automations) and the thread
 * would not list in it. Adding the project always fixes it, so that is the one action.
 */
export function resolveHeldSpaceHint(input: {
  readonly heldSpace: SidebarSpace | null;
  readonly landing: readonly SidebarSpace[];
  readonly projectKey: string | null;
}): HeldSpaceHint | null {
  const { heldSpace, projectKey } = input;
  if (heldSpace === null || heldSpace.rest || projectKey === null) return null;
  if (input.landing.some((space) => space.id === heldSpace.id)) return null;
  // Already a member but not landing (e.g. an archived project group): adding would toggle it out.
  if (heldSpace.projectKeys.includes(projectKey)) return null;
  return { spaceId: heldSpace.id, spaceName: heldSpace.name, projectKey };
}

/**
 * The projects the new-thread project picker starts with while a real Space is held: the Space's
 * loaded projects, plus the draft's own so the current pick stays visible. Null lists every
 * project, also when the held Space has no loaded project (a groups-only Space).
 */
export function resolvePickerSpaceScope(input: {
  readonly heldSpace: SidebarSpace | null;
  readonly pickableKeys: readonly string[];
  readonly activeProjectKey: string;
}): { readonly spaceName: string; readonly keys: ReadonlySet<string> } | null {
  const { heldSpace } = input;
  if (heldSpace === null || heldSpace.rest) return null;
  const members = new Set(heldSpace.projectKeys);
  const keys = input.pickableKeys.filter((key) => members.has(key));
  if (keys.length === 0) return null;
  if (input.activeProjectKey !== "") keys.push(input.activeProjectKey);
  return { spaceName: heldSpace.name, keys: new Set(keys) };
}

/** Groups are known through loaded threads, plus the draft's own pick. */
export function draftGroupNames(
  threads: readonly Pick<EnvironmentThreadShell, "group" | "archivedAt">[],
  current: { readonly id: string; readonly name: string } | null,
) {
  const names = new Map<string, string>();
  for (const thread of threads) {
    if (thread.group && thread.archivedAt === null) names.set(thread.group.id, thread.group.name);
  }
  if (current) names.set(current.id, current.name);
  return new Map([...names].sort(([, a], [, b]) => a.localeCompare(b)));
}

/** A phone can group checkouts differently from the published Space. Limit the actual
 * choices inside each phone row, including the fallback to another connected machine. */
export function phoneProjectScope(
  index: ReturnType<typeof spaceIndex>,
  heldSpace: SidebarSpace | null,
  scopes: readonly HomeProjectScope[],
  active: EnvironmentProject | null,
) {
  const keyOf = (project: EnvironmentProject) =>
    index.projectOf({ environmentId: project.environmentId, projectId: project.id })?.projectKey ??
    "";
  const scope = resolvePickerSpaceScope({
    heldSpace,
    pickableKeys: scopes.flatMap((row) => row.projects.filter(isPickableProjectMember).map(keyOf)),
    activeProjectKey: active ? keyOf(active) : "",
  });
  if (!scope) return null;
  const includes = (project: EnvironmentProject) => scope.keys.has(keyOf(project));
  return {
    spaceName: scope.spaceName,
    includes,
    scopes: scopes.flatMap((row) => {
      const projects = row.projects.filter((p) => isPickableProjectMember(p) && includes(p));
      const first = projects[0];
      if (!first) return [];
      return [
        {
          ...row,
          projects,
          representative: projects.includes(row.representative) ? row.representative : first,
          projectRefs: projects.map((project) => ({
            environmentId: project.environmentId,
            projectId: project.id,
          })),
        },
      ];
    }),
  };
}
