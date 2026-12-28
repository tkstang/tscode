import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

/**
 * Custom (tkstang/group-nesting): thread groups inside groups, two levels deep. T3 stores one flat
 * group per thread, so which group an inner one belongs to is kept here, by group id.
 */

/** The outer group of each inner one, by group id. */
export type GroupLinks = Readonly<Record<string, string>>;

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

interface Grouped {
  readonly group?: ThreadGroup | null | undefined;
}

export interface NestedSection<T> {
  /** The section's threads, each inner group's right before those of the group it is in. */
  readonly threads: readonly T[];
  /** The groups inside each outer one listed here, in list order. */
  readonly inner: ReadonlyMap<
    string,
    ReadonlyArray<{ readonly id: string; readonly threads: readonly T[] }>
  >;
  /** Outer groups with no thread of their own here, by the first thread listed under them. */
  readonly emptyOuter: ReadonlyMap<T, ThreadGroup>;
}

/**
 * Nests the groups of one section. An inner group lists inside its outer one when that has a thread
 * here, when all of the outer group's are away in Needs you or Working, or when `outers` has it.
 * Otherwise it lists by itself.
 */
export function nestGroups<T extends Grouped>(input: {
  readonly threads: readonly T[];
  readonly links: GroupLinks;
  /** Threads of the same Space that left their section for Needs you or Working. */
  readonly away: readonly T[];
  /** Groups that list in another section, which then holds their heading. */
  readonly elsewhere: ReadonlySet<string>;
  /** Outer groups to show even with no thread of their own in any section. */
  readonly outers?: ReadonlyMap<string, ThreadGroup> | undefined;
}): NestedSection<T> {
  if (Object.keys(input.links).length === 0)
    return { threads: input.threads, inner: new Map(), emptyOuter: new Map() };
  const byGroup = new Map<string, T[]>();
  for (const thread of input.threads) {
    if (!thread.group) continue;
    const members = byGroup.get(thread.group.id);
    if (members) members.push(thread);
    else byGroup.set(thread.group.id, [thread]);
  }
  const awayGroups = new Map([
    ...(input.outers ?? []),
    ...input.away.flatMap(({ group }) =>
      group && !input.elsewhere.has(group.id) ? [[group.id, group] as const] : [],
    ),
  ]);
  const inner = new Map<string, Array<{ readonly id: string; readonly threads: readonly T[] }>>();
  for (const [id, threads] of byGroup) {
    const outerId = input.links[id];
    if (outerId === undefined || !(byGroup.has(outerId) || awayGroups.has(outerId))) continue;
    const siblings = inner.get(outerId);
    if (siblings) siblings.push({ id, threads });
    else inner.set(outerId, [{ id, threads }]);
  }
  const emptyOuter = new Map<T, ThreadGroup>();
  if (inner.size === 0) return { threads: input.threads, inner, emptyOuter };
  const innerIds = new Set([...inner.values()].flat().map(({ id }) => id));
  const placed = new Set<string>();
  const threads: T[] = [];
  const place = (outerId: string) => {
    if (placed.has(outerId)) return;
    placed.add(outerId);
    for (const group of inner.get(outerId) ?? []) threads.push(...group.threads);
  };
  for (const thread of input.threads) {
    const id = thread.group?.id;
    if (id === undefined) {
      threads.push(thread);
    } else if (!innerIds.has(id)) {
      place(id);
      threads.push(thread);
    } else {
      // With no thread of its own here, the outer group stands where its first inner one does.
      const outerId = input.links[id]!;
      if (byGroup.has(outerId)) continue;
      if (!placed.has(outerId))
        emptyOuter.set(inner.get(outerId)![0]!.threads[0]!, awayGroups.get(outerId)!);
      place(outerId);
    }
  }
  return { threads, inner, emptyOuter };
}

/**
 * Pinned and the main list, with the unpinned groups inside a pinned one lent to Pinned, and all of
 * an unpinned group around a pinned one (`raised`). They only list there: they keep their own pins,
 * order keys and place in the main list.
 */
export function lendToPinned<T extends Grouped>(input: {
  readonly pinned: readonly T[];
  readonly active: readonly T[];
  readonly links: GroupLinks;
  /** Threads of pinned groups that are in Needs you or Working. */
  readonly away: readonly T[];
  /** Pinned in stored order, with those threads. */
  readonly places: readonly T[];
  /** Whether a group exists that has no thread in Pinned. Without it none is raised. */
  readonly isKnown?: ((groupId: string) => boolean) | undefined;
}): {
  readonly pinned: readonly T[];
  readonly active: readonly T[];
  readonly lent: readonly T[];
  readonly raised: ReadonlySet<string>;
} {
  const { links, places } = input;
  const listed = new Set(input.pinned.map(({ group }) => group?.id));
  const outerIds = new Set([...listed, ...input.away.map(({ group }) => group?.id)]);
  for (const { group } of input.active) outerIds.delete(group?.id);
  const raised = new Set(
    input.pinned.flatMap(({ group }) => {
      const outerId = group ? links[group.id] : undefined;
      return outerId !== undefined && !outerIds.has(outerId) && input.isKnown?.(outerId)
        ? [outerId]
        : [];
    }),
  );
  const outerOf = ({ group }: T) => {
    if (group && raised.has(group.id)) return group.id;
    const outerId = group ? links[group.id] : undefined;
    return outerId !== undefined && (outerIds.has(outerId) || raised.has(outerId))
      ? outerId
      : undefined;
  };
  const lent = input.active.filter((thread) => outerOf(thread) !== undefined);
  const active = input.active.filter((thread) => outerOf(thread) === undefined);
  const rows: T[] = [];
  const absent = new Map<string, T[]>();
  // Pinned inner groups before lent ones, whether their outer group has a thread here or not.
  for (const thread of [...input.pinned, ...lent]) {
    const outerId = outerOf(thread);
    // Its own threads follow below, at the place of the first pinned group inside.
    if (thread.group && raised.has(thread.group.id)) continue;
    if (outerId === undefined || listed.has(outerId) || raised.has(outerId)) rows.push(thread);
    else absent.set(outerId, [...(absent.get(outerId) ?? []), thread]);
  }
  const withRaised = (threads: readonly T[]) => {
    const all = [...threads];
    for (const outerId of raised) {
      const at = all.findIndex(({ group }) => group && links[group.id] === outerId);
      all.splice(at, 0, ...lent.filter(({ group }) => group?.id === outerId));
    }
    return { pinned: all, active, lent, raised };
  };
  if (absent.size === 0) return withRaised(rows);
  // With its own threads all away, an outer group still stands at their stored place.
  const placeOf = new Map(places.map((thread, index) => [thread, index]));
  const placed = rows.map((thread) => ({
    threads: [thread],
    place: placeOf.get(thread) ?? Number.POSITIVE_INFINITY,
  }));
  for (const [outerId, threads] of absent) {
    const place = places.findIndex(({ group }) => group?.id === outerId);
    const at = placed.findIndex((other) => other.place > place);
    placed.splice(at < 0 ? placed.length : at, 0, { threads, place });
  }
  return withRaised(placed.flatMap(({ threads }) => threads));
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
