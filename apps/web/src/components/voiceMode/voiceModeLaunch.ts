// Custom (tkstang/voice): where a launch by voice goes, from the web client's state. See
// fork/features/voice.md.
import type { VoiceLaunchPlatform } from "@t3tools/client-runtime/voice-mode/launchTarget";

import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import { readProjects } from "../../state/entities";
import { readEnvironment, readEnvironmentProviders } from "../../state/environments";
import { allMachineLabels } from "./voiceModeReads";

export const voiceModeLaunch: VoiceLaunchPlatform = {
  allMachineLabels,
  projects: readProjects,
  settings: (environmentId) => readEnvironment(environmentId)?.serverConfig?.settings,
  providers: (environmentId) => readEnvironmentProviders(environmentId) ?? [],
  projectDefaultModel: (environmentId, projectId) => {
    const settings = readEnvironment(environmentId)?.serverConfig?.settings;
    return settings === undefined
      ? null
      : resolveProjectDefaultProviderModelSelection(
          readEnvironmentProviders(environmentId) ?? [],
          settings,
          projectId,
        );
  },
};
