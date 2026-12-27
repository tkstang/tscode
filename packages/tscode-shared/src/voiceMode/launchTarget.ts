// oxlint-disable effecttsgo/global-date -- voice runs outside Effect
// Custom (tkstang/voice): where a launch by voice goes, and the model and mode a new thread there
// starts with, as the new-thread button would choose them. See fork/features/voice.md.
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";

import { machineLeadsClash, pickMachine, pickNamed, type LaunchTarget } from "./proposals.logic.ts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { VoiceMachine } from "./voiceReads.logic.ts";

export interface VoiceLaunchPlatform {
  /** Every environment's name, disabled and offline ones too. */
  readonly allMachineLabels: () => readonly {
    readonly environmentId: string;
    readonly label: string;
  }[];
  readonly projects: () => readonly EnvironmentProject[];
  readonly settings: (environmentId: EnvironmentId) => ServerSettings | undefined;
  readonly providers: (environmentId: EnvironmentId) => readonly ServerProvider[];
  /** The provider and model a project uses when it sets none. */
  readonly projectDefaultModel: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ) => ModelSelection | null;
}

export async function resolveLaunchTarget(
  platform: VoiceLaunchPlatform,
  machines: readonly VoiceMachine[],
  machineName: string,
  projectName: string,
): Promise<LaunchTarget | { readonly code: string }> {
  const known = platform.allMachineLabels();
  const machine = pickMachine(known, machines, machineName);
  if ("code" in machine) return machine;
  // A launch reads back "on <machine> in <project>". Another machine's projects may not be loaded,
  // so its name alone must not run into this one's lead: the same name, or one name being the
  // other plus " in …", could let the machine and project trade words.
  const clash = known.some(
    ({ environmentId, label }) =>
      environmentId !== machine.environmentId && machineLeadsClash(machine.label, label),
  );
  if (clash) return { code: "destination-ambiguous" };
  const environmentId = machine.environmentId as EnvironmentId;
  const projects = platform.projects().filter((project) => project.environmentId === environmentId);
  const project = pickNamed(projects, (entry) => entry.title, projectName, {
    none: "project-not-found",
    many: "project-ambiguous",
  });
  if ("code" in project) return project;
  const settings = platform.settings(environmentId);
  if (settings === undefined) return { code: "not-connected" };
  const projectId = project.id as ProjectId;
  const providers = platform.providers(environmentId);
  const resolved = resolveProjectSettings(settings, projectId, project).settings;
  const configured =
    resolved.defaultModelSelection ?? platform.projectDefaultModel(environmentId, projectId);
  const resolution = resolveNewThreadModelSelection({
    defaultSelection: configured,
    fallbackSelection: settings.fallbackModelSelection ?? null,
    providers,
    settings,
    projectId,
    now: Date.now(),
  });
  const selection = resolution.fallback ? resolution.selection : configured;
  if (selection == null) return { code: "no-default-model" };
  return {
    environmentId,
    projectId,
    machine: machine.label,
    project: project.title,
    modelSelection: selection,
    provider:
      providers.find((entry) => entry.instanceId === selection.instanceId)?.displayName ??
      selection.instanceId,
    driver: providers.find((entry) => entry.instanceId === selection.instanceId)?.driver ?? "",
    // Offline machines too: Thomas may mean one, and its words must not match this one.
    otherDestinations: machines.flatMap((entry) =>
      platform
        .projects()
        .filter(
          (other) =>
            other.environmentId === entry.environmentId &&
            !(other.environmentId === environmentId && other.id === project.id),
        )
        .map((other) => ({ machine: entry.label, project: other.title })),
    ),
    runtimeMode: resolved.defaultRuntimeMode,
  };
}
