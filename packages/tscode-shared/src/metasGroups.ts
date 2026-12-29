// Custom (tkstang/metas-view): the thread list with the Metas in place of its groups. Shared by the
// sidebar and the phone.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import {
  groupMetas,
  META_KINDS,
  metaGroupId,
  type MetaEntry,
  type MetaGroup,
  type MetaPlace,
} from "./metasView.ts";

const WORDS = /[\p{L}\p{N}]+/gu;
const keyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  `${thread.environmentId}:${thread.id}`;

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
export function metasAsGroups(
  metas: ReadonlyMap<string, MetaEntry>,
  places: ReadonlyMap<string, MetaPlace>,
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>,
  /** For a list without groups inside groups: a Meta below lists in the outermost group. */
  flat = false,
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
  const kindOfKey = (key: string) => rootOf.get(places.get(key)?.metaId ?? "")?.kind;
  const kindOf = (thread: EnvironmentThreadShell) => kindOfKey(keyOf(thread));
  return {
    links,
    outers,
    kindOf,
    kindOfKey,
    /** Threads of different trees never nest, though those that work alone have no group. */
    familyOf: (thread: EnvironmentThreadShell) => rootOf.get(metaIdOf(thread))?.id,
    threadOf: (thread: EnvironmentThreadShell) => {
      const group = groups.get(metaIdOf(thread)) ?? null;
      const outerId = flat && group !== null ? links[group.id] : undefined;
      return inGroup(thread, (outerId === undefined ? undefined : outers.get(outerId)) ?? group);
    },
    /** As it is on the server, with its own group and pin. */
    realThread: (thread: EnvironmentThreadShell) => threadByKey.get(keyOf(thread)) ?? thread,
    inKindOrder: (threads: readonly EnvironmentThreadShell[]) => {
      const rank = (thread: EnvironmentThreadShell) => {
        const kind = kindOf(thread);
        return kind === undefined ? META_KINDS.length : META_KINDS.indexOf(kind);
      };
      // A copy, as Hermes has no toSorted.
      return [...threads].sort((a, b) => rank(a) - rank(b));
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
