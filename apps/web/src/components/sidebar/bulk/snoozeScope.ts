import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import {
  attachedThreads,
  isMetaGroup,
  metaGroupId,
  placeMetaThreads,
} from "@tscode/shared/metas-view";
import { isClosedThread, teamPlaces } from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { isCaptain } from "@tscode/shared/mobile-spaces/captains.logic";
import { useQuestionSources } from "~/needsYou/questionSources";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShells } from "~/state/entities";
import { useReader } from "../../metas/reader";
import { useGroupNestingStore } from "../nesting/groupNestingStore";
import { readSpaceGroups } from "../spaces/heldNeeds";
import { resolveSpaceRowMembership } from "../spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { keyOf } from "../viewThreads";

export type SnoozeScope =
  | { kind: "groups"; ids: ReadonlySet<string> }
  | { kind: "captain" | "space" | "project" | "meta"; id: string };

export function threadScopes(thread: Thread) {
  const key = keyOf(thread);
  const scopes: SnoozeScope[] = [];
  if (isCaptain(key, thread.title, useQuestionSources.getState().teams))
    scopes.push({ kind: "captain", id: key });
  const metas = useReader.getState().index.store.getState().data;
  if (metas)
    for (const meta of metas.values()) {
      if (attachedThreads([meta]).get(key)?.role === "lead")
        scopes.push({ kind: "meta", id: meta.id });
    }
  return scopes;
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

/** Resolve against the loaded shells before the sidebar applies Space, Filters and folds. */
export function scopeThreads(scope: SnoozeScope) {
  const threads = readThreadShells().filter((t) => t.archivedAt === null && t.deletedAt == null);
  if (scope.kind === "project" || scope.kind === "space") {
    const groups = readSpaceGroups(appAtomRegistry);
    const members = new Map(
      groups.map((g) => [
        g.projectKey,
        g.memberProjectRefs.map((p) => p.environmentId + ":" + p.projectId),
      ]),
    );
    if (scope.kind === "project") {
      const projects = new Set(members.get(scope.id));
      return threads.filter((t) => projects.has(t.environmentId + ":" + t.projectId));
    }
    const { spaces } = useSidebarSpacesStore.getState();
    const space = spaces.find((s) => s.id === scope.id);
    return space
      ? threads.filter(
          resolveSpaceRowMembership({
            space,
            spaces,
            pickableKeys: [...members.keys()],
            memberProjectKeys: (key) => members.get(key) ?? [],
          }),
        )
      : [];
  }
  const sources = useQuestionSources.getState();
  const parent = (key: string) => sources.parentOf(key, "");
  const keys = threads.map(keyOf);
  const roots = new Set<string>();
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
    for (const [key, place] of places) if (place.captain === scope.id) roots.add(key);
    // Another captain, or a mate of one, begins a crew of its own.
    stops = (t, key) =>
      isCaptain(key, t.title, sources.teams) || (places.get(key)?.captain ?? scope.id) !== scope.id;
  } else if (scope.kind === "groups") {
    const { links } = useGroupNestingStore.getState();
    for (const t of threads)
      if (t.group && (scope.ids.has(t.group.id) || scope.ids.has(links[t.group.id] ?? "")))
        roots.add(keyOf(t));
  }
  descendants(roots, threads, parent, stops);
  if (scope.kind === "meta" || (scope.kind === "groups" && [...scope.ids].some(isMetaGroup))) {
    const metas = useReader.getState().index.store.getState().data;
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
  return threads.filter((t) => roots.has(keyOf(t)));
}
