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
import { heldNeeds } from "./sidebarSpaces.logic";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

export function useHeldNeeds(inside?: string) {
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  const active = useNeedSnoozes((state) => state.active);
  const groups = useSidebarProjectSnapshots({});
  return heldNeeds(spaces, pickableProjectGroups(groups), active, inside);
}

function outside(
  projects: Parameters<typeof buildSidebarProjectSnapshots>[0]["projects"],
  settings: ReturnType<typeof getClientSettings>,
  primaryEnvironmentId: Parameters<typeof buildSidebarProjectSnapshots>[0]["primaryEnvironmentId"],
  spaces: Parameters<typeof heldNeeds>[0],
  active: Parameters<typeof heldNeeds>[2],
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
  return heldNeeds(spaces, pickableProjectGroups(groups), active);
}

let previous: { args: Parameters<typeof outside>; test: ReturnType<typeof heldNeeds> } | undefined;
export function readHeldNeeds(registry: AtomRegistry.AtomRegistry) {
  const { active } = useNeedSnoozes.getState();
  if (!active.size) {
    previous = undefined;
    return null;
  }
  const args: Parameters<typeof outside> = [
    registry.get(environmentProjects.projectsAtom),
    getClientSettings(),
    registry.get(primaryEnvironmentIdAtom),
    useSidebarSpacesStore.getState().spaces,
    active,
  ];
  if (!previous || args.some((value, i) => value !== previous?.args[i]))
    previous = { args, test: outside(...args) };
  return previous.test;
}
