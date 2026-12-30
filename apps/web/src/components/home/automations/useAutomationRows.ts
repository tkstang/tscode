import { useQuietThreadShells } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { useSidebarTeams } from "../../sidebar/captains/useSidebarTeams";
import { useThreadOrigins } from "../../sidebar/viewThreads";
import { automationRows } from "./automations.logic";
import type { useAutomationHosts } from "./useAutomations";

export function useAutomationRows(
  automationHosts: ReturnType<typeof useAutomationHosts>,
  projectTitle: Parameters<typeof automationRows>[4],
) {
  const { environments } = useEnvironments();
  const origins = useThreadOrigins(useQuietThreadShells());
  const { teams, places } = useSidebarTeams({
    origins,
    connectedEnvironmentIds: automationHosts.map((host) => host.environmentId),
  });
  const hosts = automationHosts.map(({ tasks, environmentId, canOperate, timeZone }) => ({
    tasks,
    environmentId,
    canOperate,
    timeZone,
    machine:
      environments.find((env) => env.environmentId === environmentId)?.label ?? "Unknown machine",
  }));
  const machines = hosts
    .filter((host) => host.canOperate)
    .map((host) => ({
      environmentId: host.environmentId,
      label: host.machine,
      timeZone: host.timeZone,
    }));
  const rows = automationRows(hosts, origins.threadByKey, teams, places, projectTitle);
  return { rows, machines, threadByKey: origins.threadByKey };
}
