import type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
/** Which thread group sits inside which, shared beside the Spaces in a document of its own. */
export interface GroupLinksDocument {
  readonly version: 1;
  /** The outer group of each inner one, by group id. Two levels deep. */
  readonly outer: Readonly<Record<string, string>>;
}

export const MAX_GROUP_LINKS = 200;

/** Reject a damaged document as a whole, as `parseSpaceSnapshot` does. */
export function parseGroupLinks(value: unknown): GroupLinksDocument | null {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2) return null;
  if (!("version" in value) || value.version !== 1 || !("outer" in value)) return null;
  const { outer } = value;
  if (!outer || typeof outer !== "object" || Array.isArray(outer)) return null;
  const entries = Object.entries(outer);
  if (entries.length > MAX_GROUP_LINKS) return null;
  const inner = new Set(entries.map(([id]) => id));
  const links: Array<[string, string]> = [];
  for (const [id, outerId] of entries) {
    if (id === "" || typeof outerId !== "string" || outerId === "" || inner.has(outerId)) {
      return null;
    }
    links.push([id, outerId]);
  }
  return { version: 1, outer: Object.fromEntries(links) };
}
/**
 * Puts a group inside another, or on its own for null. `canPutInside` says when to offer it; links
 * it looked past, of groups that are gone, end here, so there are never more than two levels.
 */
export function withGroupLink(
  links: GroupLinks,
  groupId: string,
  outerId: string | null,
): GroupLinks {
  if (outerId === null || outerId === groupId) {
    const { [groupId]: _previous, ...rest } = links;
    return rest;
  }
  const others = Object.entries(links).filter(
    ([id, outer]) => id !== groupId && id !== outerId && outer !== groupId,
  );
  if (others.length >= MAX_GROUP_LINKS) return links;
  return Object.fromEntries([...others, [groupId, outerId] as const]);
}

/**
 * `links` without the change that made `after` of `before`. When something else changed since, only
 * this group goes back, and only to a place it can still have.
 */
export function withoutGroupLinkChange(
  links: GroupLinks,
  change: { readonly groupId: string; readonly before: GroupLinks; readonly after: GroupLinks },
): GroupLinks {
  const { groupId, before, after } = change;
  if (links === after) return before;
  if (links[groupId] !== after[groupId]) return links;
  const outerId = before[groupId];
  if (outerId === undefined) return withGroupLink(links, groupId, null);
  return canPutInside(links, groupId, outerId) ? withGroupLink(links, groupId, outerId) : links;
}

/** The links between groups that exist. A dissolved group keeps its link, which must not count. */
export function liveGroupLinks(links: GroupLinks, groupIds: ReadonlySet<string>): GroupLinks {
  return Object.fromEntries(
    Object.entries(links).filter(([id, outerId]) => groupIds.has(id) && groupIds.has(outerId)),
  );
}

/** An inner group holds no groups, and one that holds some can't go inside another. */
export function canPutInside(links: GroupLinks, groupId: string, outerId: string): boolean {
  return (
    groupId !== outerId &&
    links[groupId] !== outerId &&
    links[outerId] === undefined &&
    !Object.values(links).includes(groupId)
  );
}

export function liveGroupIds(threads: readonly EnvironmentThreadShell[]) {
  return new Set(threads.flatMap((t) => (t.archivedAt === null && t.group ? [t.group.id] : [])));
}
export function canJoinSubgroup(thread: EnvironmentThreadShell) {
  return thread.archivedAt === null && thread.settledOverride !== "settled";
}

export function subgroupMembers(threads: readonly EnvironmentThreadShell[], id: string) {
  return threads.filter((t) => t.group?.id === id && canJoinSubgroup(t));
}

export function subgroupProblem(
  links: GroupLinks,
  outerId: string,
  picked: number,
  members: number,
) {
  return links[outerId] !== undefined
    ? "inner"
    : picked === 0
      ? "gone"
      : picked === members
        ? "empty"
        : null;
}

/** Missing shells and optimistic local projections cannot rule out a move that went unanswered. */
export function subgroupIsEmpty(
  id: string,
  moveUnknown: boolean,
  targets: readonly string[],
  threads: readonly Pick<EnvironmentThreadShell, "environmentId" | "id" | "group">[],
) {
  if (moveUnknown || threads.some((row) => row.group?.id === id)) return false;
  const loaded = new Set(threads.map((row) => row.environmentId + ":" + row.id));
  return targets.every((key) => loaded.has(key));
}
