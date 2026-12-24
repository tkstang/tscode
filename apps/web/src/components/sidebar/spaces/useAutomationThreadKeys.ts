import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";

import { environmentIdsKey } from "~/state/environmentAtomList";
import { environmentSummaries } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";

import { makeAutomationAtoms } from "./automationKeysAtom";

/**
 * Raw V2 shells keep `createdBy`, `creationSource` and `tags`, which the sidebar model drops.
 * They are read for every environment that still lists rows; task lists only for connected ones.
 */
const automationAtoms = makeAutomationAtoms({
  tasks: (environmentId) => serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  connectedIds: environmentSummaries.connectedEnvironmentIdsAtom,
  threads: (environmentId) => environmentThreadShells.environmentThreadsAtom(environmentId),
});

interface RowEnvironments {
  readonly rowEnvironmentIds: ReadonlyArray<EnvironmentId>;
}

/** Sidebar keys (`environmentId:threadId`) of automation threads. */
export function useAutomationThreadKeys(input: RowEnvironments): ReadonlySet<string> {
  return useAtomValue(automationAtoms.keys(environmentIdsKey(input.rowEnvironmentIds)));
}

/** Environments whose scheduled tasks haven't loaded since they connected. */
export function useUnjudgedEnvironmentIds(input: RowEnvironments): ReadonlyArray<string> {
  const ids = useAtomValue(automationAtoms.unjudged(environmentIdsKey(input.rowEnvironmentIds)));
  return ids === "" ? [] : ids.split("\n");
}
