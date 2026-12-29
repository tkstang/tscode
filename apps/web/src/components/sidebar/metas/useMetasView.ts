// Custom (tkstang/metas-view): which listed threads belong to a Meta, from the Metas reader and T3's
// own record of who started each thread.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { SpaceRow } from "@t3tools/client-runtime/state/every-space-rows";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  attachedThreads,
  groupMetas,
  META_KINDS,
  metaGroupId,
  type MetaEntry,
  type MetaGroup,
  type MetaPlace,
  placeMetaThreads,
} from "@tscode/shared/metas-view";
import { useEffect } from "react";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useMetasIndex, useMetasOnce } from "../../metas/useMetas";
import { mayHaveLaunchLink, requestLaunchLinks, useLaunchLinksStore } from "../nesting/launchLinks";
import { useThreadNestingStore } from "../nesting/threadNestingStore";
import { ALL_SPACE_ID } from "../spaces/sidebarSpaces.logic";
import { useHeldSpace } from "../spaces/useHeldSpace";
import type { SpaceRouteReveal } from "../spaces/useSpaceRouteReveal";
import { useMetasViewStore } from "./metasViewStore";

const WORDS = /[\p{L}\p{N}]+/gu;
const NO_PLACES: ReadonlyMap<string, MetaPlace> = new Map();
type ThreadRow = Pick<SpaceRow, "environmentId" | "id">;
/** As scopedThreadKey, for the rows a Space's rule reads too. */
const keyOf = (thread: ThreadRow) => `${thread.environmentId}:${thread.id}`;

export function useMetasView(input: {
  readonly open: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
}) {
  const { open } = input;
  const { reader, index } = useMetasIndex(open);
  const links = useLaunchLinksStore((state) => state.links);
  const retries = useLaunchLinksStore((state) => state.retries);
  const placed = useThreadNestingStore((state) => state.placed);
  const { arrangement, showStarted, kindLabel } = useMetasViewStore();
  // For the kinds in the closed view. Opening a thread reads it again.
  useMetasOnce(kindLabel !== "none");
  const metas = index.data;
  const attached = metas ? attachedThreads(metas.values()) : NO_PLACES;
  const threadByKey = new Map(input.threads.map((thread) => [keyOf(thread), thread]));
  // As in the thread list, a hand-made place counts only while that thread is there.
  const startedBy = (key: string) => {
    const place = placed[key];
    if (place !== undefined && threadByKey.get(place)?.archivedAt === null) return place;
    if (links[key] !== undefined) return links[key];
    const thread = threadByKey.get(key);
    return thread && mayHaveLaunchLink(thread) ? undefined : null;
  };
  // Settled threads are history: only the ones attached to a Meta still count.
  const { places, unknown } = placeMetaThreads(
    attached,
    open && metas
      ? input.threads
          .filter((thread) => thread.archivedAt === null && thread.settledOverride !== "settled")
          .map(keyOf)
      : [],
    startedBy,
  );

  const connected = new Set(input.connectedEnvironmentIds);
  const unread = [...unknown].filter((key) => connected.has(threadByKey.get(key)!.environmentId));
  // Text, so the effect runs when the threads to read change, as in useThreadNesting.
  const request = unread.length === 0 ? null : JSON.stringify([retries, ...unread]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers which thread started each one in the open view
  useEffect(() => {
    if (request === null) return;
    const [, ...keys] = JSON.parse(request) as [number, ...string[]];
    requestLaunchLinks(keys);
  }, [request]);

  const groups = open && arrangement !== "metas";
  return {
    configured: reader.hasToken,
    refused: reader.refused,
    index,
    attached,
    startedBy,
    /** While the view is open, with the started threads. */
    places,
    /** The usual list, with only these threads. */
    groups,
    includes: groups
      ? (thread: ThreadRow) => {
          const role = places.get(keyOf(thread))?.role;
          return role !== undefined && (showStarted || role !== "started");
        }
      : null,
    /** That list with the Metas in place of its groups. */
    asGroups:
      open && metas && arrangement === "by-meta" ? metasAsGroups(metas, places, threadByKey) : null,
  };
}

export type MetasView = ReturnType<typeof useMetasView>;

// One copy per shell and group, so rows and sorted lists keep their identity.
const groupedCopies = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();

function inGroup(thread: EnvironmentThreadShell, group: MetaGroup | null): EnvironmentThreadShell {
  const copy = groupedCopies.get(thread);
  if (copy && copy.group?.id === group?.id && copy.group?.name === group?.name) return copy;
  // A pin would lift a whole Meta above the areas. Superpins, which lift one thread, still do.
  const next = { ...thread, group, pinnedAt: null };
  groupedCopies.set(thread, next);
  return next;
}

/** What the thread list needs to take Metas for groups. None of it reaches T3's server. */
function metasAsGroups(
  metas: ReadonlyMap<string, MetaEntry>,
  places: ReadonlyMap<string, MetaPlace>,
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>,
) {
  const { groups, links, outers, rootOf } = groupMetas({
    metas,
    places,
    threadKeys: new Set(
      [...threadByKey]
        .filter(
          ([, { archivedAt, settledOverride }]) => !archivedAt && settledOverride !== "settled",
        )
        .map(([key]) => key),
    ),
  });
  const metaIdOf = (thread: EnvironmentThreadShell) => places.get(keyOf(thread))?.metaId ?? "";
  const kindOf = (thread: EnvironmentThreadShell) => rootOf.get(metaIdOf(thread))?.kind;
  return {
    links,
    outers,
    kindOf,
    /** Threads of different trees never nest, though those that work alone have no group. */
    familyOf: (thread: EnvironmentThreadShell) => rootOf.get(metaIdOf(thread))?.id,
    threadOf: (thread: EnvironmentThreadShell) =>
      inGroup(thread, groups.get(metaIdOf(thread)) ?? null),
    /** As it is on the server, with its own group and pin. */
    realThread: (thread: EnvironmentThreadShell) => threadByKey.get(keyOf(thread)) ?? thread,
    inKindOrder: (threads: readonly EnvironmentThreadShell[]) => {
      const rank = (thread: EnvironmentThreadShell) => {
        const kind = kindOf(thread);
        return kind === undefined ? META_KINDS.length : META_KINDS.indexOf(kind);
      };
      return threads.toSorted((a, b) => rank(a) - rank(b));
    },
    /** The Meta that a thread leads, when neither its title nor the heading above says so. */
    noteOf: (thread: EnvironmentThreadShell) => {
      const place = places.get(keyOf(thread));
      const name = place?.role === "lead" ? metas.get(place.metaId)?.name : undefined;
      if (place === undefined || name === undefined) return undefined;
      const title = thread.title.toLowerCase();
      if (thread.group == null) return title.includes(name.toLowerCase()) ? undefined : name;
      if (thread.group.id === metaGroupId(place.metaId)) return undefined;
      // Under another Meta's heading, one word they share is enough to know it by.
      const titleWords = new Set(title.match(WORDS));
      return name
        .toLowerCase()
        .match(WORDS)
        ?.some((word) => word.length > 3 && titleWords.has(word))
        ? undefined
        : name;
    },
  };
}

export type MetasAsGroups = ReturnType<typeof metasAsGroups>;

/** Which threads of Metas the held Space lists, and how many wait on the user in any Space. */
export function useMetasList(input: {
  readonly view: Pick<MetasView, "attached" | "startedBy">;
  readonly open: boolean;
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly filters: {
    readonly automationKeys: ReadonlySet<string>;
    /** Rows the Filters leave out of every Space. */
    readonly filteredKeys: ReadonlySet<string>;
  };
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  /** The sidebar's sections across every Space. */
  readonly everySpace: {
    readonly openThreads: readonly EnvironmentThreadShell[];
    readonly needsInputThreads: readonly EnvironmentThreadShell[];
  };
}) {
  const { view, excludedEnvironmentIds, open, groups } = input;
  const { filteredKeys, automationKeys } = input.filters;
  const { openThreads, needsInputThreads } = input.everySpace;
  const space = useHeldSpace({ open, groups, automationKeys });
  // On its own, so a closed view follows only the threads that wait.
  const theirs = placeMetaThreads(
    view.attached,
    needsInputThreads.map(keyOf),
    view.startedBy,
  ).places;
  const waiting = needsInputThreads.filter((thread) => {
    const key = keyOf(thread);
    return theirs.has(key) && !filteredKeys.has(key);
  });
  const needApproval = waiting.filter(
    (thread) => resolveThreadListRowStatus(thread) === "approval",
  ).length;
  return {
    /** Open threads of every Space that are not listed under a parent. */
    openThreads,
    waitingThreads: needsInputThreads,
    /** Whether the held Space, the machine filter and the Filters list this thread. */
    includes: (thread: EnvironmentThreadShell) =>
      thread.archivedAt === null &&
      space.includes(thread) &&
      !excludedEnvironmentIds.has(thread.environmentId) &&
      (space.onlyAutomations || !filteredKeys.has(keyOf(thread))),
    everySpace: space.id === ALL_SPACE_ID,
    needInput: waiting.length - needApproval,
    needApproval,
  };
}

export type MetasList = ReturnType<typeof useMetasList>;

/** The held Space's rule, and only what the view includes. */
export function onlyMetaThreads(
  reveal: Pick<SpaceRouteReveal, "includes">,
  only: ((thread: ThreadRow) => boolean) | null,
): Pick<SpaceRouteReveal, "includes"> {
  if (only === null) return reveal;
  const { includes } = reveal;
  return { includes: (row) => only(row) && (includes?.(row) ?? true) };
}
