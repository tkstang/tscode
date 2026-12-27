// Custom (tkstang/side-panel): the T3 servers and projects a new thread can start in.
import { useAtomValue } from "@effect/atom-react";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import * as Atom from "effect/reactivity/Atom";

import { environmentProjects } from "../state/projects";
import { environmentPresentations } from "../state/presentation";
import { environmentShell } from "../state/shell";
import type { PanelServer } from "./panelThreads.logic";

const panelServersAtom = Atom.make((get) =>
  [...get(environmentPresentations.presentationsAtom)].map(
    ([environmentId, { entry, connection, serverConfig }]): PanelServer => {
      const listed =
        serverConfig !== null && get(environmentShell.statusAtom(environmentId)) === "live";
      const connecting = connection.phase === "available" || connection.phase === "connecting";
      return {
        environmentId,
        name: entry.target.label,
        state: !entry.enabled
          ? "disconnected"
          : connection.phase === "connected"
            ? listed
              ? "connected"
              : "connecting"
            : connecting
              ? "connecting"
              : "disconnected",
        noProject: serverConfig?.scratchWorkspaceRoot != null,
      };
    },
  ),
).pipe(Atom.withLabel("side-panel-servers"));

const panelProjectsAtom = Atom.make((get) => {
  const presentations = get(environmentPresentations.presentationsAtom);
  return get(environmentProjects.projectsAtom).filter(
    (project) =>
      project.archivedAt == null &&
      !isScratchProject(
        project,
        presentations.get(project.environmentId)?.serverConfig?.scratchWorkspaceRoot,
      ),
  );
}).pipe(Atom.withLabel("side-panel-projects"));

export const usePanelServers = () => useAtomValue(panelServersAtom);
export const usePanelProjects = () => useAtomValue(panelProjectsAtom);
