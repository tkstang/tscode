import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

// custom: two levels of groups, shared by desktop and mobile (tkstang/group-nesting)
export type GroupLinks = Readonly<Record<string, string>>;

export function loadedOuterGroups(
  threads: readonly (Grouped & { readonly archivedAt: string | null })[],
  links: GroupLinks,
) {
  const ids = new Set(Object.values(links));
  const outers = new Map<string, ThreadGroup>();
  if (ids.size > 0) {
    for (const { group, archivedAt } of threads) {
      if (group && archivedAt === null && ids.has(group.id)) outers.set(group.id, group);
    }
  }
  return outers;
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
 * Nests the groups of one section, whatever the others list. An inner group lists inside its outer
 * one when that has a thread here, when all of the outer group's are away in Needs you or Working, or
 * when `outers` has it. Otherwise it lists by itself.
 */
export function nestGroups<T extends Grouped>(input: {
  readonly threads: readonly T[];
  readonly links: GroupLinks;
  /** Threads of the same Space that left their section for Needs you or Working. */
  readonly away: readonly T[];
  /** The section in order with those, so an outer group keeps its place while all of its own are away. */
  readonly places?: readonly T[] | undefined;
  /** Outer groups to show even with no thread of their own here. */
  readonly outers?: ReadonlyMap<string, ThreadGroup> | undefined;
  /** Whether a group has a heading here. The threads of one without list as plain rows. */
  readonly hasHeading?: ((groupId: string) => boolean) | undefined;
}): NestedSection<T> {
  if (Object.keys(input.links).length === 0)
    return { threads: input.threads, inner: new Map(), emptyOuter: new Map() };
  const { hasHeading = () => true } = input;
  const byGroup = new Map<string, T[]>();
  for (const thread of input.threads) {
    if (!thread.group || !hasHeading(thread.group.id)) continue;
    const members = byGroup.get(thread.group.id);
    if (members) members.push(thread);
    else byGroup.set(thread.group.id, [thread]);
  }
  const awayGroups = new Map([
    ...(input.outers ?? []),
    ...input.away.flatMap(({ group }) => (group ? [[group.id, group] as const] : [])),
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
  const placeEmpty = (outerId: string) => {
    if (placed.has(outerId)) return;
    emptyOuter.set(inner.get(outerId)![0]!.threads[0]!, awayGroups.get(outerId)!);
    place(outerId);
  };
  // Outer groups that keep an away thread's place, by the thread listed after them.
  const held = new Map<T | undefined, string[]>();
  const holds = new Set<string>();
  const { places = [] } = input;
  const listed = new Set(input.threads);
  const isAway = new Set(input.away);
  for (const [at, thread] of places.entries()) {
    const outerId = thread.group?.id;
    if (outerId === undefined || !isAway.has(thread) || !inner.has(outerId)) continue;
    if (byGroup.has(outerId) || holds.has(outerId)) continue;
    // Not one drawn inside this heading.
    const next = places.slice(at + 1).find((other) => {
      const id = other.group?.id ?? "";
      return listed.has(other) && !(innerIds.has(id) && input.links[id] === outerId);
    });
    holds.add(outerId);
    held.set(next, [...(held.get(next) ?? []), outerId]);
  }
  for (const thread of input.threads) {
    held.get(thread)?.forEach(placeEmpty);
    const id = thread.group?.id;
    if (id === undefined || !hasHeading(id)) {
      threads.push(thread);
    } else if (!innerIds.has(id)) {
      place(id);
      threads.push(thread);
    } else {
      // With no thread of its own here, the outer group stands where its first inner one does.
      const outerId = input.links[id]!;
      if (!byGroup.has(outerId) && !holds.has(outerId)) placeEmpty(outerId);
    }
  }
  held.get(undefined)?.forEach(placeEmpty);
  return { threads, inner, emptyOuter };
}

/**
 * Custom (tkstang/pinned-only): the groups with a heading in Pinned. Those with several pinned threads,
 * and the outer groups around them. The only pinned thread of another group lists there as a plain row.
 */
export function pinnedHeadings<T extends Grouped>(
  /** Pinned, with its threads that are in Needs you or Working. */
  places: readonly T[],
  links: GroupLinks,
): ReadonlySet<string> {
  const seen = new Set<string>();
  const headings = new Set<string>();
  for (const { group } of places) {
    if (!group) continue;
    if (seen.has(group.id)) {
      headings.add(group.id);
      const outerId = links[group.id];
      if (outerId !== undefined) headings.add(outerId);
    }
    seen.add(group.id);
  }
  return headings;
}
