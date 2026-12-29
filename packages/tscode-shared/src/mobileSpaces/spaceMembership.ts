import {
  spaceListsThread,
  toggleThreadKey,
  type GroupTake,
  type SidebarSpace,
} from "./sidebarSpaces.logic.ts";

export type SpaceMember = {
  readonly field: "threadKeys" | "groupIds" | "projectKeys";
  readonly key: string;
};

export function listsMember(space: SidebarSpace, { field, key }: SpaceMember) {
  return field === "threadKeys" ? spaceListsThread(space, key) : !!space[field]?.includes(key);
}

/** The Mac toggles its current copy. A phone applies the choice it showed to a fresh copy. */
export function changeMembership(
  spaces: readonly SidebarSpace[],
  id: string,
  member: SpaceMember,
  action: "add" | "remove" | "toggle",
) {
  const { field, key } = member;
  const changed = spaces.map((space) => {
    if (space.id !== id || space.rest) return space;
    const listed = listsMember(space, member);
    if (action !== "toggle" && listed === (action === "add")) return space;
    const keys = space[field] ?? [];
    return {
      ...space,
      [field]:
        field === "threadKeys"
          ? toggleThreadKey(keys, key)
          : listed
            ? keys.filter((k) => k !== key)
            : [...keys, key],
    };
  });
  const settled = settleTakes(changed);
  // The Mac keeps empty arrays in its live store but omits them on disk readback and on the wire.
  if (action === "toggle") return settled;
  return canonicalSpaces(settled);
}

export function canonicalSpaces(settled: readonly SidebarSpace[]) {
  return settled.map(({ groupIds, threadKeys, takes, ...space }) => ({
    ...space,
    ...(groupIds?.length ? { groupIds } : {}),
    ...(threadKeys?.length ? { threadKeys } : {}),
    ...(takes?.length ? { takes } : {}),
  }));
}

/** The Space that took a group from `spaceId` afterwards, if one did. */
function laterOwner(spaces: ReadonlyArray<SidebarSpace>, spaceId: string, groupId: string) {
  return spaces.find(
    (space) =>
      space.id !== spaceId &&
      space.takes?.some((take) => take.groupId === groupId && take.from.includes(spaceId)),
  );
}

/** End one take: its group goes back, or a later owner now owes it to where it came from. */
function giveBack(
  spaces: ReadonlyArray<SidebarSpace>,
  ownerId: string,
  take: GroupTake,
): SidebarSpace[] {
  const later = laterOwner(spaces, ownerId, take.groupId);
  return spaces.map((space) => {
    if (space.id === later?.id) {
      return {
        ...space,
        takes: (space.takes ?? []).map((other) =>
          other.groupId !== take.groupId
            ? other
            : {
                ...other,
                from: [
                  ...new Set([...other.from.filter((id) => id !== ownerId), ...take.from]),
                ].filter((id) => id !== space.id),
              },
        ),
      };
    }
    if (later || !take.from.includes(space.id) || space.rest || space.temporary) return space;
    return { ...space, groupIds: [...new Set([...(space.groupIds ?? []), take.groupId])] };
  });
}

/** End every take whose Space no longer lists the group, unless a later Space took it from there. */
export function settleTakes(spaces: ReadonlyArray<SidebarSpace>): ReadonlyArray<SidebarSpace> {
  for (const space of spaces) {
    for (const take of space.takes ?? []) {
      const owns =
        !space.temporary &&
        (space.groupIds?.includes(take.groupId) ||
          laterOwner(spaces, space.id, take.groupId) !== undefined);
      if (owns) continue;
      const { takes, ...rest } = space;
      const left = (takes ?? []).filter((other) => other !== take);
      const without = spaces.map((other) =>
        other !== space ? other : left.length > 0 ? { ...rest, takes: left } : rest,
      );
      return settleTakes(giveBack(without, space.id, take));
    }
  }
  return spaces;
}

/** Remove a Space, giving back the groups it took. `takes` names those of one already gone. */
export function withoutSpace(
  spaces: ReadonlyArray<SidebarSpace>,
  id: string,
  takes: ReadonlyArray<GroupTake> = spaces.find((space) => space.id === id)?.takes ?? [],
): ReadonlyArray<SidebarSpace> {
  let next: ReadonlyArray<SidebarSpace> = spaces.filter((space) => space.id !== id);
  for (const take of takes) next = giveBack(next, id, take);
  // Older builds made ids from names, so a new Space could take this one's id and be owed its groups.
  next = next.map((space) =>
    space.takes?.some((take) => take.from.includes(id))
      ? {
          ...space,
          takes: space.takes.map((take) => ({
            ...take,
            from: take.from.filter((other) => other !== id),
          })),
        }
      : space,
  );
  return settleTakes(next);
}

export function hiddenKeys(keys: readonly string[], targets: readonly string[], hidden: boolean) {
  return hidden
    ? [...new Set([...keys, ...targets])]
    : keys.filter((key) => !targets.includes(key));
}
