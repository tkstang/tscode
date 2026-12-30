// Custom (tkstang/captain-team): which team each of the sidebar's threads counts with, and the ones
// "Hide captains' mates" leaves out. See the maintainer page captains-list.md.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  countOnCaptains,
  hiddenMates,
  isClosedThread,
  teamPlaces,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { originOf } from "@tscode/shared/mobile-spaces/superpinView";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useCaptainTeams } from "~/needsYou/captainTeams";
import { useQuestionSources } from "~/needsYou/questionSources";
import { useThreadNestingStore } from "../nesting/threadNestingStore";
import { type ThreadOrigins, useViewLaunchLinks } from "../viewThreads";

// custom: the tile names are a per-device preference (tkstang/captains-section)
export function useCaptainNames() {
  return useLocalStorage("tkstang:captains:names", true, Schema.Boolean);
}

export function useCaptainsEverywhere() {
  return useLocalStorage("tkstang:captains:everywhere", false, Schema.Boolean);
}

/** Also in the Filters menus and in Settings. Null without teams, when nothing shows it. */
export function useHideMates() {
  const available = useCaptainTeams((state) => state.available);
  const [hidden, setHidden] = useLocalStorage(
    "tkstang:captain-team:hide-mates",
    false,
    Schema.Boolean,
  );
  return available ? { hidden, setHidden } : null;
}

export function useSidebarTeams(input: {
  readonly origins: ThreadOrigins;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
}) {
  const { origins } = input;
  const teams = useCaptainTeams((state) => state.teams);
  const detached = useThreadNestingStore((state) => state.detached);
  const rest = useQuestionSources((state) => state.rest);
  const { places, unknown } = teamPlaces(
    teams,
    origins.threadByKey.keys(),
    originOf({ ...origins, detached: new Set(detached) }),
    (key) => origins.threadByKey.get(key)?.title,
    rest,
    (key) => isClosedThread(origins.threadByKey.get(key)),
  );
  useViewLaunchLinks(unknown, origins.threadByKey, input.connectedEnvironmentIds);
  const hides = useHideMates()?.hidden === true;
  return {
    teams,
    places,
    /** Of the listed threads, those to leave out. */
    hidden: (
      threads: readonly EnvironmentThreadShell[],
      rest: Pick<
        Parameters<typeof hiddenMates>[0],
        "filteredKeys" | "excludedEnvironmentIds" | "openKey"
      >,
    ) =>
      hides && places.size > 0
        ? hiddenMates({ ...rest, teams, threads, places, now: new Date().toISOString() })
        : NO_KEYS,
    onCaptains: (threads: readonly EnvironmentThreadShell[], hidden: ReadonlySet<string>) =>
      countOnCaptains(threads, hidden, places, new Date().toISOString()),
  };
}
const NO_KEYS: ReadonlySet<string> = new Set();
