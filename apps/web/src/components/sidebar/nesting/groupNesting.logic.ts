import type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";
export type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";

/**
 * Custom (tkstang/group-nesting): thread groups inside groups, two levels deep. T3 stores one flat
 * group per thread, so which group an inner one belongs to is kept here, by group id.
 */

const MAX_LINKS = 200;

/** Reads stored links leniently, and keeps them two levels deep whatever an edit elsewhere left. */
export function decodeGroupLinks(value: unknown): GroupLinks {
  const outer = value && typeof value === "object" && "outer" in value ? value.outer : null;
  if (!outer || typeof outer !== "object" || Array.isArray(outer)) return {};
  const entries = Object.entries(outer).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === "string" && entry[1] !== "" && entry[0] !== entry[1],
  );
  const inner = new Set(entries.map(([id]) => id));
  return Object.fromEntries(entries.filter(([, id]) => !inner.has(id)).slice(-MAX_LINKS));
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
  return Object.fromEntries([...others, [groupId, outerId] as const].slice(-MAX_LINKS));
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

/**
 * `order`, plus the keys only `full` lists, each before the key it stands before in `full`. The moved
 * rows anchor none, since they would go along with them.
 */
export function withKeysInPlace(
  order: readonly string[],
  full: readonly string[],
  moved: ReadonlySet<string>,
): string[] {
  const known = new Set(order);
  const before = new Map<string, string[]>();
  let waiting: string[] = [];
  for (const key of full) {
    if (!known.has(key)) waiting.push(key);
    else if (!moved.has(key) && waiting.length > 0) {
      before.set(key, waiting);
      waiting = [];
    }
  }
  return [...order.flatMap((key) => [...(before.get(key) ?? []), key]), ...waiting];
}

/** `order` with the items of `siblings` in their new sequence, in the places they hold now. */
export function withSiblingsReordered(
  order: readonly string[],
  siblings: readonly string[],
): string[] {
  const moved = new Set(siblings);
  let next = 0;
  return order.map((key) => (moved.has(key) ? siblings[next++]! : key));
}
