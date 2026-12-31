// Custom (tkstang/snooze-all): which threads a bulk snooze takes, on the Mac and the phone. See the
// maintainer page snooze-all.md.
import type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";

import {
  attachedThreads,
  isMetaGroup,
  type MetaEntry,
  metaGroupId,
  placeMetaThreads,
} from "../metasView.ts";
import { type CaptainTeam, isClosedThread, teamPlaces } from "./captainTeams.logic.ts";
import { isCaptain } from "./captains.logic.ts";
import type { QuestionSources } from "./listedNeeds.ts";
import { resolveSpaceRowMembership, type SidebarSpace } from "./sidebarSpaces.logic.ts";

export type SnoozeScope =
  | { readonly kind: "groups"; readonly ids: ReadonlySet<string> }
  /** Only these, and nothing nested under them. */
  | { readonly kind: "threads"; readonly ids: ReadonlySet<string> }
  | { readonly kind: "captain" | "space" | "project" | "meta"; readonly id: string };

type Metas = ReadonlyMap<string, MetaEntry>;
interface ProjectRef {
  readonly environmentId: string;
  readonly projectId: string;
}

export interface SnoozeScopeSources {
  /** Every loaded thread, before a Space, a filter or a fold leaves any out. */
  readonly threads: () => readonly Thread[];
  readonly projectGroups: () => readonly {
    readonly projectKey: string;
    readonly memberProjectRefs: readonly ProjectRef[];
  }[];
  readonly spaces: () => readonly SidebarSpace[];
  /**
   * Its `parentOf` says undefined for every link that isn't read, also on a machine that is away.
   * Its `rest` counts snoozed threads as if they were awake.
   */
  readonly relations: () => QuestionSources;
  readonly groupLinks: () => GroupLinks;
  readonly metas: () => Metas | null;
}

const keyOf = (thread: Pick<Thread, "environmentId" | "id">) =>
  `${thread.environmentId}:${thread.id}`;

const leads = new WeakMap<Metas, ReadonlyMap<string, readonly string[]>>();
/** The open Metas that each thread leads. */
function metasLedBy(metas: Metas, key: string) {
  let found = leads.get(metas);
  if (!found) {
    const byThread = new Map<string, string[]>();
    for (const meta of metas.values())
      for (const [lead, { role }] of attachedThreads([meta]))
        if (role === "lead") byThread.set(lead, [...(byThread.get(lead) ?? []), meta.id]);
    found = byThread;
    leads.set(metas, found);
  }
  return found.get(key) ?? [];
}

/** What a thread stands for: its crew as a captain, and each Meta it leads. */
export function threadScopes(
  thread: Pick<Thread, "environmentId" | "id" | "title">,
  { teams, metas }: { readonly teams: readonly CaptainTeam[]; readonly metas: Metas | null },
): SnoozeScope[] {
  const key = keyOf(thread);
  return [
    ...(isCaptain(key, thread.title, teams) ? [{ kind: "captain" as const, id: key }] : []),
    ...(metas ? metasLedBy(metas, key).map((id) => ({ kind: "meta" as const, id })) : []),
  ];
}

function descendants(
  roots: Set<string>,
  threads: readonly Thread[],
  parent: (key: string) => string | null | undefined,
  stops: (thread: Thread, key: string) => boolean = () => false,
) {
  const children = new Map<string, string[]>();
  for (const thread of threads) {
    const key = keyOf(thread);
    const above = parent(key);
    if (!above || stops(thread, key)) continue;
    const below = children.get(above) ?? [];
    below.push(key);
    children.set(above, below);
  }
  for (const key of roots) for (const below of children.get(key) ?? []) roots.add(below);
}

export interface ScopeThreads {
  readonly threads: readonly Thread[];
  /** Those that can turn out to be another captain's, since a link above them isn't read. */
  readonly unsure: readonly Thread[];
  /** The threads with those links. */
  readonly unread: ReadonlySet<string>;
}
const NONE_UNSURE = { unsure: [], unread: new Set<string>() } as const;

/** The first thread from this one up whose starter isn't known, or null. A captain settles it. */
function unreadAbove(
  key: string,
  parent: (key: string) => string | null | undefined,
  settles: (key: string) => boolean,
) {
  const seen = new Set<string>();
  let next: string | null = key;
  while (next !== null && !seen.has(next) && !settles(next)) {
    seen.add(next);
    const above = parent(next);
    if (above === undefined) return next;
    next = above;
  }
  return null;
}

export function scopeThreads(scope: SnoozeScope, from: SnoozeScopeSources): ScopeThreads {
  const threads = from.threads().filter((t) => t.archivedAt === null && t.deletedAt == null);
  if (scope.kind === "threads")
    return { threads: threads.filter((t) => scope.ids.has(keyOf(t))), ...NONE_UNSURE };
  if (scope.kind === "project" || scope.kind === "space") {
    const members = new Map(
      from
        .projectGroups()
        .map((g) => [
          g.projectKey,
          g.memberProjectRefs.map((p) => p.environmentId + ":" + p.projectId),
        ]),
    );
    if (scope.kind === "project") {
      const projects = new Set(members.get(scope.id));
      return {
        threads: threads.filter((t) => projects.has(t.environmentId + ":" + t.projectId)),
        ...NONE_UNSURE,
      };
    }
    const spaces = from.spaces();
    const space = spaces.find((s) => s.id === scope.id);
    const includes =
      space &&
      resolveSpaceRowMembership({
        space,
        spaces,
        pickableKeys: [...members.keys()],
        memberProjectKeys: (key) => members.get(key) ?? [],
      });
    return { threads: includes ? threads.filter(includes) : [], ...NONE_UNSURE };
  }
  const sources = from.relations();
  const parent = (key: string) => sources.parentOf(key, "");
  const keys = threads.map(keyOf);
  const roots = new Set<string>();
  const unsure = new Set<string>();
  const unread = new Set<string>();
  let stops: Parameters<typeof descendants>[3];
  if (scope.kind === "captain") {
    roots.add(scope.id);
    const { places } = teamPlaces(
      sources.teams,
      keys,
      parent,
      (key) => sources.shells.get(key)?.title,
      sources.rest,
      (key) => isClosedThread(sources.shells.get(key)),
    );
    const isAnyCaptain = (key: string) =>
      isCaptain(key, sources.shells.get(key)?.title ?? "", sources.teams);
    for (const [key, place] of places) {
      if (place.captain !== scope.id) continue;
      const missing = place.rest ? unreadAbove(key, parent, isAnyCaptain) : null;
      if (missing === null) roots.add(key);
      else {
        unsure.add(key);
        unread.add(missing);
      }
    }
    // Another captain, or a mate of one, begins a crew of its own.
    stops = (t, key) =>
      isCaptain(key, t.title, sources.teams) || (places.get(key)?.captain ?? scope.id) !== scope.id;
  } else if (scope.kind === "groups") {
    const links = from.groupLinks();
    for (const t of threads)
      if (t.group && (scope.ids.has(t.group.id) || scope.ids.has(links[t.group.id] ?? "")))
        roots.add(keyOf(t));
  }
  descendants(roots, threads, parent, stops);
  descendants(unsure, threads, parent, stops);
  if (scope.kind === "meta" || (scope.kind === "groups" && [...scope.ids].some(isMetaGroup))) {
    const metas = from.metas();
    if (metas) {
      const ids =
        scope.kind === "meta"
          ? new Set([scope.id])
          : new Set(
              [...metas.keys()].filter(
                (id) => scope.kind === "groups" && scope.ids.has(metaGroupId(id)),
              ),
            );
      for (const id of ids)
        for (const meta of metas.values()) if (meta.parents.includes(id)) ids.add(meta.id);
      const { places } = placeMetaThreads(attachedThreads(metas.values()), keys, parent);
      for (const [key, place] of places) if (ids.has(place.metaId)) roots.add(key);
      for (const key of attachedThreads([...metas.values()].filter((m) => ids.has(m.id))).keys())
        roots.add(key);
    }
  }
  return {
    threads: threads.filter((t) => roots.has(keyOf(t))),
    unsure: threads.filter((t) => unsure.has(keyOf(t)) && !roots.has(keyOf(t))),
    unread,
  };
}
