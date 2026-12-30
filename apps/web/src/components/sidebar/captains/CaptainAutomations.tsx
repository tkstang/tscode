/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// custom: a captain's scheduled tasks and its first mate's (tkstang/captain-team)
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  reportedScheduledRunStatus,
  scheduledTaskThreadMode,
  type ScheduledTask,
} from "@t3tools/contracts/scheduledTask";
import { useNavigate } from "@tanstack/react-router";
import {
  captainAutomations,
  type CaptainAutomation,
  type CaptainTeam,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react";
import { useState } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";
import { STATUS_DOT_CLASS } from "../../chat/ThreadAutomationsPanel";
import { scheduleLabel, scheduledRelativeLabel } from "../../settings/scheduledTasksSettings.logic";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Switch } from "../../ui/switch";
import { stackedThreadToast, toastManager } from "../../ui/toast";
import type { CompactRowContext } from "../CompactThreadRow";

const hostsAtom = environmentAtomList(
  "captain-automations",
  Atom.family((environmentId) =>
    Atom.make((get) => {
      const query = get(serverEnvironment.scheduledTasksLive({ environmentId, input: {} }));
      const data = AsyncResult.getOrElse(query, () => null);
      return {
        environmentId,
        failed: AsyncResult.isFailure(query) && data === null,
        canOperate: get(serverEnvironment.setScheduledTaskEnabled.permissionAtom(environmentId)),
        timeZone: data?.timeZone,
        tasks: data?.tasks ?? [],
      };
    }),
  ),
);

export function useCaptainAutomations(captains: readonly string[], teams: readonly CaptainTeam[]) {
  const ids = useConnectedEnvironmentIds();
  const hosts = useAtomValue(hostsAtom(environmentIdsKey(ids)));
  return {
    byCaptain: captainAutomations(captains, teams, hosts),
    failed: hosts.filter((host) => host.failed).map((host) => host.environmentId),
  };
}

type Toggle = { readonly enabled: boolean; readonly confirmedAt?: string };

const STATUS = {
  never: "Never run",
  queued: "Queued",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
};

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
  const setEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled);
  const [changes, setChanges] = useState<ReadonlyMap<string, Toggle>>(new Map());
  const toggle = async (row: CaptainAutomation, key: string, enabled: boolean) => {
    const { environmentId, task } = row;
    if (!row.canOperate || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope))
      return;
    const confirmed = changes.get(key);
    setChanges((current) => new Map(current).set(key, { enabled }));
    const result = await setEnabled({ environmentId, input: { id: task.id, enabled } });
    setChanges((current) => {
      const next = new Map(current);
      // The command can return before the live list catches up.
      if (result._tag === "Success")
        next.set(key, { enabled, confirmedAt: result.value.task.updatedAt });
      else if (confirmed) next.set(key, confirmed);
      else next.delete(key);
      return next;
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not update automation",
          description: atomCommandFailureMessage(result, messages),
        }),
      );
    }
  };
  const open = ({ environmentId, task }: CaptainAutomation) => {
    if (task.threadId !== null && scheduledTaskThreadMode(task) !== "new_thread") {
      context.actions.onThreadActivate(scopeThreadRef(environmentId, task.threadId));
    } else {
      void navigate({
        to: "/settings/scheduled-tasks",
        search: { environmentId, taskId: task.id },
      });
    }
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
          const change = changes.get(key);
          const pending = change !== undefined && change.confirmedAt === undefined;
          const enabled =
            change && (!change.confirmedAt || change.confirmedAt > task.updatedAt)
              ? change.enabled
              : task.enabled;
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
                    {STATUS[status]}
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
                  onCheckedChange={(next) => void toggle(row, key, next)}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
