import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { captainName, isCaptain } from "@tscode/shared/mobile-spaces/captains.logic";
import {
  captainAutomations,
  type CaptainAutomation,
  type CaptainTeam,
  type TeamPlace,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import * as Schema from "effect/Schema";

export const automationKey = ({ environmentId, task }: CaptainAutomation) =>
  `${environmentId}:${task.id}`;
export const hasProblem = (task: ScheduledTask) =>
  task.enabled && (task.lastRunStatus === "failed" || task.blockedByPolicy !== undefined);
export const problemCount = (hosts: readonly { readonly tasks: readonly ScheduledTask[] }[]) =>
  hosts.reduce((sum, host) => sum + host.tasks.filter(hasProblem).length, 0);
export const RUN_STATUS = {
  never: "Never ran",
  queued: "Queued",
  running: "Running",
  succeeded: "Started",
  failed: "Couldn’t start",
};
export const kinds = ["Repeating", "One time", "Webhook", "Loops"] as const;
export const states = ["Active", "Paused", "Problems", "All"] as const;
export const columns = ["Name", "Schedule", "Next run", "Last run", "Machine", "On"] as const;
export const groups = ["None", "Captain", "Kind", "Machine", "Project"] as const;
export const Order = Schema.Struct({
  sort: Schema.Literals(columns),
  descending: Schema.Boolean,
  group: Schema.Literals(groups),
});
export type Order = typeof Order.Type;
export interface Filters {
  status: (typeof states)[number];
  query: string;
  captain: string;
  machine: string;
  kind: string;
}
export const initialFilters: Filters = {
  status: "Active",
  query: "",
  captain: "",
  machine: "",
  kind: "",
};

type Host = Omit<CaptainAutomation, "task"> & {
  readonly tasks: readonly ScheduledTask[];
  readonly machine: string;
};
export function automationRows(
  hosts: readonly Host[],
  threads: ReadonlyMap<string, { readonly title: string }>,
  teams: readonly CaptainTeam[],
  places: ReadonlyMap<string, TeamPlace>,
  projectTitle: (id: EnvironmentId, projectId: string) => string | null,
) {
  const captains = new Set(teams.map((team) => team.captain));
  for (const [key, thread] of threads) if (isCaptain(key, thread.title)) captains.add(key);
  const owners = new Map<string, string>();
  for (const [captain, rows] of captainAutomations([...captains], teams, hosts))
    for (const row of rows) owners.set(automationKey(row), captain);
  const names = new Map<string, number>();
  for (const host of hosts)
    for (const task of host.tasks) names.set(task.title, (names.get(task.title) ?? 0) + 1);
  return hosts.flatMap(({ tasks, ...host }) =>
    tasks.map((task) => {
      const key = automationKey({ ...host, task });
      const destination = task.threadId ? `${host.environmentId}:${task.threadId}` : "";
      const thread =
        threads.get(destination)?.title.replace(/^\[SCHED\]\s*/i, "") ??
        (task.threadId ? "Thread not loaded" : "");
      const project = projectTitle(host.environmentId, task.projectId) ?? "No project";
      const owner =
        owners.get(key) ??
        (captains.has(destination) ? destination : places.get(destination)?.captain);
      const captain = owner
        ? captainName(threads.get(owner)?.title ?? "Captain not loaded")
        : "No captain";
      const name = names.get(task.title)! > 1 ? `${task.title} · ${thread || project}` : task.title;
      const kind =
        task.schedule.type === "webhook"
          ? "Webhook"
          : task.schedule.type === "once"
            ? "One time"
            : task.title.toLowerCase() === "kim-loop"
              ? "Loops"
              : "Repeating";
      return {
        ...host,
        task,
        key,
        thread,
        project,
        captain,
        owner,
        name,
        kind,
        search: [name, thread, project, captain, task.prompt].join("\n").toLowerCase(),
      };
    }),
  );
}

export type AutomationRow = ReturnType<typeof automationRows>[number];
export function duplicateName(title: string, rows: readonly AutomationRow[]) {
  const names = new Set(rows.map((row) => row.task.title));
  let suffix = 1;
  while (names.has(`${title} (copy${suffix === 1 ? "" : " " + suffix})`)) suffix++;
  return `${title} (copy${suffix === 1 ? "" : " " + suffix})`;
}

function sortValue(row: AutomationRow, column: Order["sort"]) {
  const { task } = row;
  switch (column) {
    case "Name":
      return row.name;
    case "Machine":
      return row.machine;
    case "Next run":
      return task.enabled && !task.blockedByPolicy ? task.nextRunAt : null;
    case "Last run":
      return task.lastRunAt;
    case "On":
      return Number(task.enabled);
    case "Schedule": {
      const schedule = task.schedule;
      switch (schedule.type) {
        case "interval":
          return `interval ${schedule.everyMs}`;
        case "once":
          return `once ${schedule.runAt}`;
        case "fixed_time":
          return `fixed ${schedule.timeOfDay}`;
        case "webhook":
          return "webhook";
      }
    }
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function listAutomations(
  rows: readonly AutomationRow[],
  filter: Filters,
  order: Order,
  folded?: ReadonlySet<string>,
) {
  const query = filter.query.trim().toLowerCase();
  const counts = { Active: 0, Paused: 0, Problems: 0, All: rows.length };
  const pausedLoops: AutomationRow[] = [];
  const groupOf = (row: AutomationRow) => {
    switch (order.group) {
      case "Captain":
        return row.captain;
      case "Kind":
        return row.kind;
      case "Machine":
        return row.machine;
      case "Project":
        return row.project;
      case "None":
        return "";
    }
  };
  const matches = rows.filter((row) => {
    const { task } = row;
    const status = task.enabled ? "Active" : "Paused";
    counts[status]++;
    if (hasProblem(task)) counts.Problems++;
    if (
      (filter.captain && filter.captain !== (row.owner ?? "-")) ||
      (filter.machine && row.environmentId !== filter.machine) ||
      !row.search.includes(query)
    )
      return false;
    if (!task.enabled && row.kind === "Loops" && !folded?.has(groupOf(row))) pausedLoops.push(row);
    return (
      (filter.status === "All" ||
        filter.status === status ||
        (filter.status === "Problems" && hasProblem(task))) &&
      (!filter.kind || row.kind === filter.kind)
    );
  });
  matches.sort((a, b) => {
    const x = sortValue(a, order.sort),
      y = sortValue(b, order.sort);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return collator.compare(String(x), String(y)) * (order.descending ? -1 : 1);
  });
  const buckets = new Map<string, AutomationRow[]>();
  for (const row of matches) {
    const label = groupOf(row);
    const bucket = buckets.get(label) ?? [];
    bucket.push(row);
    buckets.set(label, bucket);
  }
  const selectable = [...buckets].flatMap(([group, entries]) =>
    folded?.has(group) ? [] : entries.filter((row) => row.canOperate),
  );
  return { counts, pausedLoops, matches, buckets, selectable };
}
