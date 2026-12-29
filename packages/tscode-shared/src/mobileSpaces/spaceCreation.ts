import { settleTakes } from "./spaceMembership.ts";
import type { SidebarSpace, GroupTake } from "./sidebarSpaces.logic.ts";
export const SPACE_COLORS = [
  { name: "Purple", value: "#8b7cf6" },
  { name: "Blue", value: "#4c8dff" },
  { name: "Teal", value: "#34b3a0" },
  { name: "Sky", value: "#5bb0d8" },
  { name: "Yellow", value: "#d4a017" },
  { name: "Orange", value: "#f0883e" },
  { name: "Pink", value: "#e0569b" },
] as const;

/** Gives each Space without a color the least used one, so new ones tell apart. */
export function withSpaceColors(spaces: ReadonlyArray<SidebarSpace>): ReadonlyArray<SidebarSpace> {
  const uses = new Map<string, number>(SPACE_COLORS.map(({ value }) => [value, 0]));
  const use = (color: string) => uses.set(color, (uses.get(color) ?? 0) + 1);
  for (const { color } of spaces) if (color !== undefined) use(color);
  return spaces.map((space) => {
    if (space.color !== undefined || space.rest) return space;
    const [color] = [...uses].reduce((least, entry) => (entry[1] < least[1] ? entry : least));
    use(color);
    return { ...space, color };
  });
}

/** Permanent Spaces first, then temporary ones: the order of the list and of the dots. */
export function orderSpaces(spaces: ReadonlyArray<SidebarSpace>): SidebarSpace[] {
  return [
    ...spaces.filter((space) => !space.temporary),
    ...spaces.filter((space) => space.temporary),
  ];
}

export type TakenGroup = Pick<GroupTake, "groupId" | "projectRefs">;

/**
 * Move groups into a permanent Space. The Spaces that list the group itself stop doing so and are
 * remembered; a Space that lists its project leaves it out through `spaceMembership`.
 */
export function takeGroups(
  spaces: ReadonlyArray<SidebarSpace>,
  ownerId: string,
  groups: ReadonlyArray<TakenGroup>,
): ReadonlyArray<SidebarSpace> {
  const owner = spaces.find((space) => space.id === ownerId);
  if (!owner || owner.rest || owner.temporary || groups.length === 0) return spaces;
  const ids = new Set(groups.map((group) => group.groupId));
  const loses = (space: SidebarSpace) => space.id !== ownerId && !space.temporary;
  const takes = groups.map(({ groupId, projectRefs }): GroupTake => {
    const had =
      owner.groupIds?.includes(groupId) && owner.takes?.find((t) => t.groupId === groupId);
    const from = spaces
      .filter((space) => loses(space) && space.groupIds?.includes(groupId))
      .map((space) => space.id);
    return { groupId, projectRefs, from: [...new Set([...(had ? had.from : []), ...from])] };
  });
  const moved = spaces.map((space) => {
    if (space.id === ownerId) {
      return {
        ...space,
        groupIds: [...new Set([...(space.groupIds ?? []), ...ids])],
        takes: [...(space.takes ?? []).filter((take) => !ids.has(take.groupId)), ...takes],
      };
    }
    if (!loses(space) || !space.groupIds?.some((id) => ids.has(id))) return space;
    return { ...space, groupIds: space.groupIds.filter((id) => !ids.has(id)) };
  });
  // Settled as a restart would. Otherwise what is stored and what it reads back differ from then on.
  return settleTakes(moved);
}

export function describeGroups(
  threads: readonly {
    environmentId: string;
    projectId: string;
    group?: { id: string } | null | undefined;
  }[],
  groupIds: readonly string[],
): TakenGroup[] {
  const refs = new Map(groupIds.map((id) => [id, new Set<string>()]));
  for (const thread of threads) {
    if (thread.group) {
      refs.get(thread.group.id)?.add(`${thread.environmentId}:${thread.projectId}`);
    }
  }
  return [...refs].map(([groupId, projectRefs]) => ({ groupId, projectRefs: [...projectRefs] }));
}

export function uniqueSpaceName(spaces: readonly SidebarSpace[], base: string) {
  const names = new Set(spaces.map((space) => space.name));
  let name = base;
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
  return name;
}
