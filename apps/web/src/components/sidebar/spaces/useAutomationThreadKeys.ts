import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";

import { useConnectedEnvironmentIds } from "~/state/environments";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { serverEnvironment } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";

import { AUTOMATION_KEYS_SEPARATOR, makeAutomationAtoms } from "./automationKeysAtom";

/**
 * Raw V2 shells keep `createdBy`, `creationSource` and `tags`, which the sidebar model drops.
 * They are read for every environment that still lists rows; task lists only for connected ones.
 */
const automationAtoms = makeAutomationAtoms({
  tasks: (environmentId) => serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  threads: (environmentId) => environmentThreadShells.environmentThreadsAtom(environmentId),
});

interface RowEnvironments {
  readonly rowEnvironmentIds: ReadonlyArray<EnvironmentId>;
}

function useAutomationKey({ rowEnvironmentIds }: RowEnvironments): string {
  const connectedIds = useConnectedEnvironmentIds();
  return [environmentIdsKey(rowEnvironmentIds), environmentIdsKey(connectedIds)].join(
    AUTOMATION_KEYS_SEPARATOR,
  );
}

/** Sidebar keys (`environmentId:threadId`) of automation threads. */
export function useAutomationThreadKeys(input: RowEnvironments): ReadonlySet<string> {
  return useAtomValue(automationAtoms.keys(useAutomationKey(input)));
}

/** Environments whose scheduled tasks never loaded, so their automations aren't known. */
export function useUnindexedEnvironmentIds(input: RowEnvironments): ReadonlyArray<string> {
  const ids = useAtomValue(automationAtoms.unindexed(useAutomationKey(input)));
  return ids === "" ? [] : ids.split("\n");
}
