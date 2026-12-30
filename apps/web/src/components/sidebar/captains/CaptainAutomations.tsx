/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// custom: a captain's scheduled tasks and its first mate's (tkstang/captain-team)
import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { useNavigate } from "@tanstack/react-router";
import {
  captainAutomations,
  type CaptainAutomation,
  type CaptainTeam,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { useMessages } from "gt-react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { STATUS_DOT_CLASS } from "../../chat/ThreadAutomationsPanel";
import { scheduleLabel, scheduledRelativeLabel } from "../../settings/scheduledTasksSettings.logic";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Switch } from "../../ui/switch";
import type { CompactRowContext } from "../CompactThreadRow";

// custom: one schedule stream and optimistic switch for both views (tkstang/automations-page)
import { RUN_STATUS } from "../../home/automations/automations.logic";
import { useAutomationHosts, useAutomationSwitches } from "../../home/automations/useAutomations";

export function useCaptainAutomations(captains: readonly string[], teams: readonly CaptainTeam[]) {
  const hosts = useAutomationHosts();
  return {
    byCaptain: captainAutomations(captains, teams, hosts),
    failed: hosts.filter((host) => host.failed).map((host) => host.environmentId),
  };
}

export function CaptainAutomations({
  rows,
  context,
}: {
  readonly rows: readonly CaptainAutomation[];
  readonly context: CompactRowContext;
}) {
  const navigate = useNavigate();
  const messages = useMessages();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const switches = useAutomationSwitches();
  const open = ({ environmentId, task }: CaptainAutomation) => {
    void navigate({ to: "/home/automations", search: { environmentId, taskId: task.id } });
  };
  const schedule = (task: ScheduledTask, timeZone: string | undefined, enabled: boolean) => {
    const label = scheduleLabel(
      task.schedule,
      context.actions.timestampFormat,
      timeZone,
      task.nextRunAt,
      messages,
    );
    const next = !enabled
      ? "paused"
      : !task.blockedByPolicy && task.nextRunAt
        ? `next ${scheduledRelativeLabel(task.nextRunAt, now, messages)}`
        : null;
    return (
      <span className="flex flex-wrap gap-x-2 overflow-hidden">
        <span>{label}</span>
        {next && (
          <span className="relative before:absolute before:-start-1.5 before:content-['·']">
            {next}
          </span>
        )}
      </span>
    );
  };
  return (
    <section>
      <h4 className="px-2 pt-2.5 pb-0.5 text-xs text-sidebar-muted-foreground">Automations</h4>
      <ul className="flex flex-col gap-px">
        {rows.map((row) => {
          const { task, environmentId } = row;
          const key = `${environmentId}:${task.id}`;
          const { pending, enabled } = switches.state(row);
          const status = reportedScheduledRunStatus(task);
          return (
            <li key={key} className="relative rounded-md hover:bg-sidebar-row-hover">
              <SharedTooltipTrigger
                side="right"
                label={
                  <>
                    <p dir={textDirection(task.title)}>{task.title}</p>
                    {status === "failed" && task.lastRunError && <p>{task.lastRunError}</p>}
                    {task.blockedByPolicy && <p>{task.blockedByPolicy}</p>}
                  </>
                }
                render={
                  <button
                    type="button"
                    onClick={() => open(row)}
                    className={cn(
                      "block w-full cursor-pointer rounded-md px-2 py-1.5 text-start text-xs text-sidebar-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      !enabled && "opacity-70",
                    )}
                  />
                }
              >
                <span className="block pe-8">
                  <span
                    dir={textDirection(task.title)}
                    className="line-clamp-2 text-sm font-medium text-pretty wrap-anywhere text-sidebar-foreground"
                  >
                    {task.title}
                  </span>
                </span>
                {schedule(task, row.timeZone, enabled)}
                <span className="flex flex-wrap items-center gap-x-1.5">
                  <span
                    aria-hidden
                    className={cn("size-1.5 rounded-full", STATUS_DOT_CLASS[status])}
                  />
                  <span className={cn(status === "failed" && "text-destructive")}>
                    {RUN_STATUS[status]}
                  </span>
                  {task.blockedByPolicy && (
                    <span className="text-warning-foreground">Blocked by policy</span>
                  )}
                </span>
                {status === "failed" && task.lastRunError && (
                  <span className="line-clamp-2 wrap-anywhere">{task.lastRunError}</span>
                )}
              </SharedTooltipTrigger>
              <div className="absolute end-2 top-2 flex">
                <Switch
                  size="sm"
                  checked={enabled}
                  aria-label={task.title}
                  disabled={!row.canOperate || pending}
                  onCheckedChange={(next) => void switches.toggle(row, next)}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
