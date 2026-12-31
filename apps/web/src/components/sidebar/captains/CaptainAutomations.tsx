/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scheduledTaskThreadMode, type ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { Link } from "@tanstack/react-router";
import {
  captainAutomations,
  groupCaptainAutomations,
  type CaptainTeam,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import * as Schema from "effect/Schema";
import { CollapsibleSectionHeader } from "../../ui/collapsible-section-header";
import type { ReactNode } from "react";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useSidebarAutomationHosts } from "../../home/automations/useAutomations";
import { scheduledRelativeLabel } from "../../settings/scheduledTasksSettings.logic";
import { CompactThreadRow, type CompactRowContext } from "../CompactThreadRow";

export function useCaptainAutomations(captains: readonly string[], teams: readonly CaptainTeam[]) {
  const { known, failed } = useSidebarAutomationHosts();
  const unavailable = new Set([
    ...failed,
    ...known.filter((host) => host.failed).map((host) => host.environmentId),
  ]);
  return {
    byCaptain: captainAutomations(captains, teams, known),
    unavailable,
    now: Date.parse(`${useNowMinute()}:00Z`),
  };
}

export type Schedules = ReturnType<typeof groupCaptainAutomations> & {
  readonly captain: string;
  readonly now: number;
};

function problem(tasks: readonly ScheduledTask[]) {
  if (tasks.some((task) => task.lastRunStatus === "failed"))
    return <span className="text-destructive!">Failed</span>;
  if (tasks.some((task) => task.blockedByPolicy))
    return <span className="text-warning-foreground!">Blocked</span>;
  return null;
}

function ScheduleLink({ captain, children }: { captain: string; children: ReactNode }) {
  return (
    <Link
      to="/home/automations"
      search={{ captain }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      className="block w-fit max-w-full rounded-sm text-xs text-pretty text-sidebar-muted-foreground outline-none hover:text-sidebar-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      {children}
    </Link>
  );
}

export function automationLine(schedules: Schedules, key: string) {
  const tasks = schedules.byThread.get(key);
  if (!tasks) return null;
  const issue = problem(tasks);
  const next = tasks
    .flatMap((task) =>
      task.enabled && !task.blockedByPolicy && task.nextRunAt ? [task.nextRunAt] : [],
    )
    .sort()[0];
  const status = tasks.every((task) => !task.enabled)
    ? "Paused"
    : next
      ? `next ${scheduledRelativeLabel(next, schedules.now)}`
      : null;
  return (
    <ScheduleLink captain={schedules.captain}>
      {tasks.length === 1 ? "Automation" : `${tasks.length} automations`}
      {issue && <> · {issue}</>}
      {status && (
        <>
          {" "}
          · <span className="inline-block max-w-full">{status}</span>
        </>
      )}
    </ScheduleLink>
  );
}

const teamSections = [
  "First mate",
  "Needs you",
  "From the first mate",
  "Working",
  "Quiet",
  "Automations",
] as const;
export type TeamSectionTitle = (typeof teamSections)[number];

const sectionKey = (captain: string, title: string) => `tscode:captain:${captain}:${title}`;

export function setCaptainSectionsOpen(captain: string, open: boolean) {
  for (const title of teamSections) {
    writeLocalStorageValue(sectionKey(captain, title), open, title !== "Quiet", Schema.Boolean);
  }
}

export function FoldSection({
  captain,
  title,
  count,
  issue,
  onToggleAll,
  children,
}: {
  captain: string;
  title: TeamSectionTitle;
  count: number;
  issue?: ReactNode;
  onToggleAll?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useLocalStorage(
    sectionKey(captain, title),
    title !== "Quiet",
    Schema.Boolean,
  );
  return (
    <section>
      <h4>
        <CollapsibleSectionHeader
          variant="sidebar"
          expanded={open}
          onClick={(event) => {
            if (event.shiftKey) onToggleAll?.(!open);
            setOpen(!open);
          }}
          accessory={
            <>
              {!open && issue}
              <span className="font-normal tabular-nums">{count}</span>
            </>
          }
        >
          {title}
        </CollapsibleSectionHeader>
      </h4>
      {open && children}
    </section>
  );
}

export function CaptainAutomations({
  schedules,
  listed,
  threadByKey,
  context,
}: {
  schedules: Schedules;
  listed: ReadonlySet<string>;
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  context: CompactRowContext;
}) {
  const { captain, byThread, withoutThread } = schedules;
  const keys = [...byThread.keys()].filter((key) => key !== captain && !listed.has(key));
  const tasks = [...keys.flatMap((key) => byThread.get(key)!), ...withoutThread];
  if (!tasks.length) return null;
  const count = withoutThread.length;
  const issue = problem(withoutThread);
  const startsNew = withoutThread.every((task) => scheduledTaskThreadMode(task) === "new_thread");
  return (
    <FoldSection title="Automations" captain={captain} count={tasks.length} issue={problem(tasks)}>
      <ul className="flex flex-col gap-px">
        {keys.map((key) => (
          <CompactThreadRow
            key={key}
            thread={threadByKey.get(key)!}
            context={context}
            threadLine={automationLine(schedules, key)}
          />
        ))}
        {count > 0 && (
          <li className="px-2 py-1">
            <ScheduleLink captain={captain}>
              {startsNew
                ? count === 1
                  ? "1 automation starts a new thread"
                  : `${count} automations start new threads`
                : count === 1
                  ? "1 automation without an available thread"
                  : `${count} automations without an available thread`}
              {issue && <> · {issue}</>}
            </ScheduleLink>
          </li>
        )}
      </ul>
    </FoldSection>
  );
}
