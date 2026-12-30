import {
  pickableProjectGroups,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { mSource } from "gt-react";
import { getClientSettings } from "~/hooks/useSettings";
import { useSidebarProjectSnapshots } from "~/hooks/useSidebarProjectGroups";
import { buildSidebarProjectSnapshots } from "~/sidebarProjectGrouping";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentProjects } from "~/state/projects";
import { useNeedSnoozes } from "./needSnoozeStore";
import { compileHolds } from "./heldNeeds.logic";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

export function useHeldNeeds(inside?: string) {
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  const choices = useNeedSnoozes();
  const groups = useSidebarProjectSnapshots({});
  return compileHolds(spaces, pickableProjectGroups(groups), choices, inside);
}

function projectGroups(
  projects: Parameters<typeof buildSidebarProjectSnapshots>[0]["projects"],
  settings: ReturnType<typeof getClientSettings>,
  primaryEnvironmentId: Parameters<typeof buildSidebarProjectSnapshots>[0]["primaryEnvironmentId"],
) {
  const groups = buildSidebarProjectSnapshots(
    {
      projects,
      settings: selectProjectGroupingSettings(settings),
      groupScratchProjects: true,
      primaryEnvironmentId,
      resolveEnvironmentLabel: () => null,
    },
    mSource,
  );
  return pickableProjectGroups(groups);
}

function inputs(registry: AtomRegistry.AtomRegistry): Parameters<typeof projectGroups> {
  return [
    registry.get(environmentProjects.projectsAtom),
    getClientSettings(),
    registry.get(primaryEnvironmentIdAtom),
  ];
}

export function readSpaceGroups(registry: AtomRegistry.AtomRegistry) {
  return projectGroups(...inputs(registry));
}

function outside(
  spaces: Parameters<typeof compileHolds>[0],
  choices: Parameters<typeof compileHolds>[2],
  ...args: Parameters<typeof projectGroups>
) {
  return compileHolds(spaces, choices.active.size ? projectGroups(...args) : [], choices);
}

let previous:
  | { args: Parameters<typeof outside>; test: ReturnType<typeof compileHolds> }
  | undefined;
export function readHeldNeeds(registry: AtomRegistry.AtomRegistry) {
  const choices = useNeedSnoozes.getState();
  if (!choices.active.size && !choices.threads.size) {
    previous = undefined;
    return null;
  }
  const args: Parameters<typeof outside> = [
    useSidebarSpacesStore.getState().spaces,
    choices,
    ...inputs(registry),
  ];
  if (!previous || args.some((value, i) => value !== previous?.args[i]))
    previous = { args, test: outside(...args) };
  return previous.test;
}
