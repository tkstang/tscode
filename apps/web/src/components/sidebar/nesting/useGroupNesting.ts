import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import type { SidebarSection } from "../../Sidebar.logic";
import { type GroupLinks, lendToPinned, nestGroups } from "./groupNesting.logic";
import { useGroupNestingStore } from "./groupNestingStore";

type Thread = EnvironmentThreadShell;

const NO_LINKS: GroupLinks = {};
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
/** The row id of a group's heading. */
const headingId = (section: SidebarSection, groupId: string) => `group:${section}:${groupId}`;
const idsOf = (threads: readonly Thread[]) =>
  new Set(threads.flatMap(({ group }) => (group ? [group.id] : [])));

export interface GroupNesting {
  readonly pinned: readonly Thread[];
  readonly active: readonly Thread[];
  /** The threads of the groups inside each outer one, by the outer heading's row id. */
  readonly inner: ReadonlyMap<string, ReadonlyArray<readonly Thread[]>>;
  /** The outer heading's row id, by the inner heading's. */
  readonly outerIds: ReadonlyMap<string, string>;
  /** Outer groups with no thread of their own in the section, by heading row id. */
  readonly emptyOuter: ReadonlyMap<
    string,
    { readonly section: SidebarSection; readonly group: ThreadGroup }
  >;
  /** Their heading row ids, by the key of the first thread listed under them. */
  readonly emptyOuterAt: ReadonlyMap<string, string>;
  /** Every thread of an inner group. They list inside another heading and hold no place. */
  readonly innerKeys: ReadonlySet<string>;
  /**
   * The threads inside an outer heading that hold its place and move with it, by heading row id: in
   * the main list when its group has none of its own in any section, and in Pinned those of the
   * pinned groups inside one that isn't pinned.
   */
  readonly standing: ReadonlyMap<string, readonly Thread[]>;
  /** Unpinned threads that list in Pinned, since the group around theirs is there. */
  readonly lent: readonly Thread[];
  readonly links: GroupLinks;
}

/** Custom (tkstang/group-nesting): Pinned and the main list with inner groups in their outer ones. */
export function useGroupNesting(input: {
  /** Project folders list no groups. */
  readonly enabled: boolean;
  readonly pinned: readonly Thread[];
  readonly active: readonly Thread[];
  /** The same Space's rows in Needs you and Working. */
  readonly away: readonly Thread[];
  readonly pinnedPlaces: readonly Thread[];
  /** Every loaded thread, for the outer groups whose own threads are settled, snoozed or filtered. */
  readonly loaded: readonly Thread[];
  /** Custom (tkstang/metas-view): stand-in groups, in place of the user's. */
  readonly standIns:
    | { readonly links: GroupLinks; readonly outers: ReadonlyMap<string, ThreadGroup> }
    | null
    | undefined;
}): GroupNesting {
  const stored = useGroupNestingStore((state) => state.links);
  const links = input.enabled ? (input.standIns?.links ?? stored) : NO_LINKS;
  // A group is pinned when one of its threads is, also while that one is away.
  const pinnedGroups = idsOf(
    [...input.pinned, ...input.away].filter((thread) => thread.pinnedAt != null),
  );
  const isPinned = (thread: Thread) => thread.group != null && pinnedGroups.has(thread.group.id);
  const pinnedAway = input.away.filter(isPinned);
  const linkedOuterIds = new Set(Object.values(links));
  const known = new Map(
    input.loaded.flatMap(({ group, archivedAt }) =>
      group && archivedAt === null && linkedOuterIds.has(group.id)
        ? [[group.id, group] as const]
        : [],
    ),
  );
  const sectioned = lendToPinned({
    pinned: input.pinned,
    active: input.active,
    links,
    away: pinnedAway,
    places: input.pinnedPlaces,
    isKnown: input.standIns ? undefined : (groupId) => known.has(groupId),
  });
  const { raised } = sectioned;
  const pinned = nestGroups({
    threads: sectioned.pinned,
    links,
    away: pinnedAway,
    elsewhere: idsOf(sectioned.active),
    outers: new Map([...known].filter(([id]) => raised.has(id))),
  });
  const activeAway = input.away.filter((thread) => !isPinned(thread));
  const pinnedIds = idsOf(sectioned.pinned);
  const outers = new Map([...known].filter(([id]) => !pinnedIds.has(id) && !raised.has(id)));
  const active = nestGroups({
    threads: sectioned.active,
    links,
    away: activeAway,
    elsewhere: pinnedIds,
    outers: input.standIns?.outers ?? outers,
  });
  const awayIds = idsOf(activeAway);
  const lentIds = idsOf(sectioned.lent);
  const standing = new Map([
    ...[...raised].map(
      (id) =>
        [
          headingId("pinned", id),
          (pinned.inner.get(id) ?? []).flatMap((group) =>
            lentIds.has(group.id) ? [] : group.threads,
          ),
        ] as const,
    ),
    ...[...active.emptyOuter.values()].flatMap(({ id }) =>
      input.standIns || awayIds.has(id)
        ? []
        : [
            [
              headingId("active", id),
              (active.inner.get(id) ?? []).flatMap(({ threads }) => threads),
            ] as const,
          ],
    ),
  ]);
  const sections = [
    ["pinned", pinned],
    ["active", active],
  ] as const;
  return {
    pinned: pinned.threads,
    active: active.threads,
    inner: new Map(
      sections.flatMap(([section, { inner }]) =>
        [...inner].map(([outerId, groups]) => [
          headingId(section, outerId),
          groups.map(({ threads }) => threads),
        ]),
      ),
    ),
    outerIds: new Map(
      sections.flatMap(([section, { inner }]) =>
        [...inner].flatMap(([outerId, groups]) =>
          groups.map(({ id }) => [headingId(section, id), headingId(section, outerId)] as const),
        ),
      ),
    ),
    emptyOuter: new Map(
      sections.flatMap(([section, { emptyOuter }]) =>
        [...emptyOuter.values()].map((group) => [headingId(section, group.id), { section, group }]),
      ),
    ),
    emptyOuterAt: new Map(
      sections.flatMap(([section, { emptyOuter }]) =>
        [...emptyOuter].map(([thread, group]) => [keyOf(thread), headingId(section, group.id)]),
      ),
    ),
    innerKeys: new Set(
      sections.flatMap(([, { inner }]) =>
        [...inner.values()].flat().flatMap(({ threads }) => threads.map(keyOf)),
      ),
    ),
    standing,
    lent: sectioned.lent,
    links,
  };
}

/** What group nesting adds to a heading's outline. */
export interface NestedOutline {
  /** The row id of the outer heading this one is drawn inside. */
  readonly outerId?: string;
  /** Its own fold. `collapsed` is also true while the outer group is folded. */
  readonly folded?: boolean;
  /** The name of its outer group, when that isn't here to be drawn inside. */
  readonly outerName?: string;
  /** Not pinned: it lists in Pinned only because its outer group does, or one inside it is pinned. */
  readonly lent?: boolean;
  /** The threads of the groups inside it. */
  readonly innerMembers?: readonly Thread[];
}

interface Outline extends NestedOutline {
  readonly id: string;
  readonly group: ThreadGroup;
  readonly members: readonly Thread[];
  readonly collapsed: boolean;
}

/** Adds the nesting to the outlines, and an outline for each outer group with no thread here. */
export function nestOutlines<T extends Outline>(input: {
  readonly outlines: ReadonlyMap<string, T>;
  readonly nesting: Pick<
    GroupNesting,
    "inner" | "outerIds" | "emptyOuter" | "standing" | "lent" | "links"
  >;
  readonly loadedThreads: readonly Thread[];
  readonly emptyOutline: (id: string, section: SidebarSection, group: ThreadGroup) => T;
}): { readonly outlines: Map<string, T>; readonly empty: readonly T[] } {
  const { nesting } = input;
  if (Object.keys(nesting.links).length === 0)
    return { outlines: new Map(input.outlines), empty: [] };
  const byId = new Map([...input.outlines.values()].map((outline) => [outline.id, outline]));
  const empty = [...nesting.emptyOuter].map(([id, { section, group }]) => ({
    ...input.emptyOutline(id, section, group),
    innerMembers: (nesting.inner.get(id) ?? []).flat(),
    lent: section === "pinned" && nesting.standing.has(id),
  }));
  for (const outline of empty) byId.set(outline.id, outline);
  const names = new Map(
    input.loadedThreads.flatMap(({ group, archivedAt }) =>
      group && archivedAt === null ? [[group.id, group.name]] : [],
    ),
  );
  const lentIds = idsOf(nesting.lent);
  const nested = new Map<string, T>();
  const nestedOf = (outline: T): T => {
    const outerId = nesting.outerIds.get(outline.id);
    const inner = nesting.inner.get(outline.id);
    const linked = nesting.links[outline.group.id];
    if (outerId !== undefined) {
      return {
        ...outline,
        outerId,
        lent: lentIds.has(outline.group.id),
        folded: outline.collapsed,
        collapsed: outline.collapsed || byId.get(outerId)?.collapsed === true,
      };
    }
    if (inner !== undefined)
      return { ...outline, innerMembers: inner.flat(), lent: lentIds.has(outline.group.id) };
    const outerName = linked === undefined ? undefined : names.get(linked);
    return outerName === undefined ? outline : { ...outline, outerName };
  };
  const outlines = new Map(
    [...input.outlines].map(([key, outline]) => {
      const known = nested.get(outline.id) ?? nestedOf(outline);
      nested.set(outline.id, known);
      return [key, known];
    }),
  );
  return { outlines, empty };
}
