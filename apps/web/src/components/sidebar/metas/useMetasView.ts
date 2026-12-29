// Custom (tkstang/metas-view): which listed threads belong to a Meta, from the Metas reader and T3's
// own record of who started each thread.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { attachedThreads, type MetaPlace, placeMetaThreads } from "@tscode/shared/metas-view";
import { metasAsGroups } from "@tscode/shared/metas-groups";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useMetasIndex, useMetasOnce } from "../../metas/useMetas";
import { ALL_SPACE_ID } from "../spaces/sidebarSpaces.logic";
import { useHeldSpace } from "../spaces/useHeldSpace";
import {
  keyOf,
  type ThreadOrigins,
  type ThreadRow,
  useViewLaunchLinks,
  waitingCounts,
} from "../viewThreads";
import { useMetasViewStore } from "./metasViewStore";

const NO_PLACES: ReadonlyMap<string, MetaPlace> = new Map();

export function useMetasView(input: {
  readonly open: boolean;
  readonly origins: ThreadOrigins;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
}) {
  const { open } = input;
  const { reader, index } = useMetasIndex(open);
  const { arrangement, showStarted } = useMetasViewStore();
  // For the kinds in the closed view and on the hover cards. Opening a thread reads it again.
  useMetasOnce(true);
  const metas = index.data;
  const attached = metas ? attachedThreads(metas.values()) : NO_PLACES;
  const { threadByKey, placed, launchLink } = input.origins;
  // As in the thread list, a hand-made place counts only while that thread is there.
  const startedBy = (key: string) => {
    const place = placed[key];
    if (place !== undefined && threadByKey.get(place)?.archivedAt === null) return place;
    return launchLink(key);
  };
  // Settled threads are history: only the ones attached to a Meta still count.
  const { places, unknown } = placeMetaThreads(
    attached,
    open && metas
      ? [...threadByKey.values()]
          .filter((thread) => thread.archivedAt === null && thread.settledOverride !== "settled")
          .map(keyOf)
      : [],
    startedBy,
  );

  useViewLaunchLinks(unknown, threadByKey, input.connectedEnvironmentIds);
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

export type { MetasAsGroups } from "@tscode/shared/metas-groups";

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
    ...waitingCounts(needsInputThreads, filteredKeys, theirs),
  };
}

export type MetasList = ReturnType<typeof useMetasList>;
