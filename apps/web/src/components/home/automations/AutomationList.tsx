/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { reportedScheduledRunStatus } from "@t3tools/contracts/scheduledTask";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useMessages } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useClientSettings } from "~/hooks/useSettings";
import { isEditableFocused } from "~/lib/editableFocus";
import { cn } from "~/lib/utils";
import { registerCommands } from "~/shortcuts/dispatcher";
import { formatTimeOfDay, formatUpcomingTimestamp } from "~/timestampFormat";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Switch } from "../../ui/switch";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../../ui/menu";
import { ToggleGroup, Toggle } from "../../ui/toggle-group";
import { scheduleLabel } from "../../settings/scheduledTasksSettings.logic";
import { homeKeysAllowed } from "../homeKeys";
import { formatAgo } from "../homePage.logic";
import {
  columns,
  groups,
  initialFilters,
  kinds,
  listAutomations,
  Order,
  RUN_STATUS,
  states,
  type AutomationRow,
  type Filters,
} from "./automations.logic";
import { readCheck } from "./automationDraft.logic";
import type { useAutomationSwitches } from "./useAutomations";
import { stackedThreadToast, toastManager } from "../../ui/toast";

export function Choices({
  label,
  value,
  items,
  choose,
}: {
  label: string;
  value: string;
  items: ReadonlyMap<string, string>;
  choose: (key: string) => void;
}) {
  return (
    <Menu>
      <MenuTrigger render={<Button size="compact" variant={value ? "secondary" : "outline"} />}>
        <span className="max-w-40 truncate">
          {value ? `${label} · ${items.get(value) ?? "Unavailable"}` : label}
        </span>
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup align="start" width="content">
        {[...items].map(([id, name]) => (
          <MenuItem key={id} onClick={() => choose(id)}>
            {name}
            {value === id && <CheckIcon />}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

const columnsClass =
  "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_6rem] items-center gap-2 @min-[33rem]/list:grid-cols-[minmax(0,1fr)_9rem_7rem] @min-[42rem]/list:grid-cols-[minmax(0,1fr)_10rem_6rem_7rem] @min-[52rem]/list:grid-cols-[minmax(0,1fr)_12rem_7rem_8rem_6rem]";
const columnClasses = {
  Name: "",
  Schedule: "hidden @min-[33rem]/list:block",
  "Next run": "hidden @min-[42rem]/list:block",
  "Last run": "",
  Machine: "hidden @min-[52rem]/list:block",
  On: "w-7",
};
const rowClass = "flex items-center gap-3 border-b px-3 @min-[42rem]/list:px-5";
const defaultOrder: Order = { sort: "Next run", descending: false, group: "None" };
function flip(keys: ReadonlySet<string>, key: string) {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
}

export function AutomationList({
  captain,
  onCaptain,
  rows,
  active,
  editing,
  switches,
  answered,
  now,
  deleting,
  onDelete,
  onOpen,
}: {
  captain: string | undefined;
  onCaptain: (captain: string) => void;
  rows: readonly AutomationRow[];
  active: string;
  editing: ReadonlySet<string>;
  answered: boolean;
  switches: ReturnType<typeof useAutomationSwitches>;
  now: number;
  deleting: boolean;
  onDelete: (rows: readonly AutomationRow[]) => void;
  onOpen: (row: AutomationRow) => void;
}) {
  const format = useClientSettings((settings) => settings.timestampFormat);
  const messages = useMessages();
  const search = useRef<HTMLInputElement>(null);
  const [order, setOrder] = useLocalStorage("tscode:automations:order", defaultOrder, Order);
  const [localFilters, setFilters] = useState<Filters>(
    captain ? { ...initialFilters, captain, status: "All" } : initialFilters,
  );
  const filters = { ...localFilters, captain: captain ?? "" };
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [undo, setUndo] = useState<{
    changed: readonly AutomationRow[];
    enabled: boolean;
  } | null>(null);
  const switching = switches.busy;
  const effective = rows.map((row) => {
    const { enabled, pending, updatedAt } = switches.state(row);
    return {
      ...row,
      canOperate: row.canOperate && !pending && !deleting && !switching,
      task: { ...row.task, enabled, updatedAt },
    };
  });
  const { counts, pausedLoops, matches, buckets, selectable } = listAutomations(
    effective,
    filters,
    order,
    folded,
  );
  const checked = selectable.filter((row) => selected.has(row.key));
  const filter = (change: Partial<Filters>) => {
    if (change.captain !== undefined) onCaptain(change.captain);
    setFilters({ ...filters, ...change });
    setSelected(new Set());
    setFolded(new Set());
  };
  const changeEnabled = async (
    targets: readonly AutomationRow[],
    enabled: boolean,
    undoing = false,
  ) => {
    if (switching || deleting) return;
    setUndo(null);
    const changed: AutomationRow[] = [];
    let skipped = 0;
    let unknown = 0;
    const machines = new Set(targets.map((row) => row.environmentId));
    await Promise.all(
      [...machines].map(async (machine) => {
        for (const row of targets) {
          if (row.environmentId !== machine || row.task.enabled === enabled) continue;
          const task = await switches.toggle(row, enabled);
          if (task === "skipped") skipped++;
          else if (task === "unknown") unknown++;
          else if (task) changed.push({ ...row, task });
        }
      }),
    );
    if (skipped)
      toastManager.add(
        stackedThreadToast({
          type: "warning",
          title: `${undoing ? "Undo" : enabled ? "Resume" : "Pause"} skipped ${skipped} ${skipped === 1 ? "automation" : "automations"}`,
          description: "They changed or are no longer available.",
        }),
      );
    if (unknown)
      toastManager.add(
        stackedThreadToast({
          type: "warning",
          title: `No answer for ${unknown} ${unknown === 1 ? "automation" : "automations"}`,
          description: "The connection was lost. Check in the list whether they changed.",
        }),
      );
    if (changed.length && !undoing) setUndo({ changed, enabled });
    const attempted = new Set(targets.map((row) => row.key));
    setSelected((current) => new Set([...current].filter((key) => !attempted.has(key))));
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register the page search shortcut with the app dispatcher
  useEffect(
    () =>
      registerCommands(
        {},
        {
          when: homeKeysAllowed,
          onKeyDown: (event) => {
            if (
              event.key !== "/" ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              isEditableFocused(event.target)
            )
              return false;
            event.preventDefault();
            search.current?.focus();
            return true;
          },
        },
      ),
    [],
  );
  const sortHeading = (column: Order["sort"]) => (
    <button
      key={column}
      type="button"
      aria-label={
        order.sort === column
          ? `${column}, sorted ${order.descending ? "descending" : "ascending"}`
          : column
      }
      className={cn(
        "cursor-pointer truncate text-left hover:text-foreground",
        columnClasses[column],
      )}
      onClick={() =>
        setOrder({
          ...order,
          sort: column,
          descending: order.sort === column ? !order.descending : column === "Last run",
        })
      }
    >
      {column}
      {order.sort === column &&
        (order.descending ? (
          <ArrowDownIcon className="inline size-3" />
        ) : (
          <ArrowUpIcon className="inline size-3" />
        ))}
    </button>
  );
  const captains = new Map(rows.map((row) => [row.owner ?? "-", row.captain]));
  const machines = new Map(rows.map((row) => [row.environmentId, row.machine]));
  return (
    <section
      aria-label="Automation list"
      className={cn(
        "@container/list flex min-w-0 flex-1 flex-col",
        active && "@max-[60rem]/setup:hidden",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 p-3 @min-[42rem]/list:px-5">
        <div className="relative w-full @min-[38rem]/list:w-72">
          <Input
            ref={search}
            size="sm"
            aria-label="Search automations"
            placeholder="Search names, threads and prompts"
            value={filters.query}
            onChange={(event) => filter({ query: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                if (filters.query) filter({ query: "" });
              }
            }}
          />
          {!filters.query && (
            <kbd className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 rounded border px-1 text-2xs text-muted-foreground">
              /
            </kbd>
          )}
        </div>
        <ToggleGroup
          aria-label="Show automations"
          value={[filters.status]}
          onValueChange={(values) => {
            if (values[0]) filter({ status: values[0] as Filters["status"] });
          }}
        >
          {states.map((status) => (
            <Toggle key={status} value={status}>
              {status}
              <span
                className={cn(
                  "tabular-nums",
                  status === "Problems" && counts.Problems > 0
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {counts[status]}
              </span>
            </Toggle>
          ))}
        </ToggleGroup>
        <Choices
          label="Captain"
          value={filters.captain}
          items={new Map([["", "Any"], ...captains])}
          choose={(captain) => filter({ captain })}
        />
        <Choices
          label="Kind"
          value={filters.kind}
          items={new Map([["", "Any"], ...kinds.map((kind) => [kind, kind] as const)])}
          choose={(kind) => filter({ kind })}
        />
        <Choices
          label="Machine"
          value={filters.machine}
          items={new Map([["", "Any"], ...machines])}
          choose={(machine) => filter({ machine })}
        />
        <div className="ml-auto">
          <Choices
            label="Group"
            value={order.group === "None" ? "" : order.group}
            items={new Map(groups.map((group) => [group === "None" ? "" : group, group]))}
            choose={(group) => {
              setFolded(new Set());
              setOrder({ ...order, group: (group || "None") as Order["group"] });
            }}
          />
        </div>
      </div>
      {filters.status !== "Active" && pausedLoops.length > 0 && filters.kind !== "Loops" && (
        <div className="flex items-center gap-3 border-y bg-muted/40 px-4 py-1.5 text-xs">
          <span>
            {pausedLoops.length === 1
              ? "1 paused kim-loop"
              : `${pausedLoops.length} paused kim-loops`}
          </span>
          <Button
            size="compact"
            variant="outline"
            disabled={!pausedLoops.some((row) => row.canOperate)}
            onClick={() => {
              setFilters({ ...filters, status: "Paused", kind: "Loops" });
              setSelected(
                new Set(pausedLoops.filter((row) => row.canOperate).map((row) => row.key)),
              );
            }}
          >
            Select loops
          </Button>
        </div>
      )}
      <div className={cn(rowClass, "py-2 text-xs text-muted-foreground")}>
        <Checkbox
          aria-label={
            selectable.length === 1
              ? "Select 1 visible automation"
              : `Select all ${selectable.length} visible automations`
          }
          disabled={!selectable.length}
          checked={!!checked.length && checked.length === selectable.length}
          indeterminate={!!checked.length && checked.length !== selectable.length}
          onCheckedChange={(next) =>
            setSelected(new Set(next ? selectable.map((row) => row.key) : []))
          }
        />
        <div className={columnsClass}>{columns.slice(0, -1).map(sortHeading)}</div>
        {sortHeading("On")}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {answered && !matches.length && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No matching automations.
            <div>
              <Button
                size="sm"
                variant="link"
                onClick={() => filter({ ...initialFilters, status: "All" })}
              >
                Clear search and filters
              </Button>
            </div>
          </div>
        )}
        {[...buckets].map(([group, entries]) => (
          <div key={group}>
            {group && (
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 border-b bg-muted/50 px-4 py-2 text-xs font-medium"
                aria-expanded={!folded.has(group)}
                onClick={() => {
                  if (!folded.has(group)) {
                    const next = new Set(selected);
                    for (const row of entries) next.delete(row.key);
                    setSelected(next);
                  }
                  setFolded(flip(folded, group));
                }}
              >
                {folded.has(group) ? (
                  <ChevronRightIcon className="size-3.5" />
                ) : (
                  <ChevronDownIcon className="size-3.5" />
                )}
                {group}
                <span className="text-muted-foreground">{entries.length}</span>
              </button>
            )}
            {!folded.has(group) &&
              entries.map((row) => {
                const { task, key } = row;
                const status = reportedScheduledRunStatus(task);
                const age = formatAgo(task.lastRunAt, now);
                const { hours } = readCheck(task.gateScript);
                const hour = (h: number) => formatTimeOfDay(`${h}:00`, format);
                const schedule =
                  scheduleLabel(task.schedule, format, row.timeZone, task.nextRunAt, messages) +
                  (hours ? `, ${hour(hours.from)} – ${hour(hours.until)}` : "");
                const next = !task.enabled
                  ? "Paused"
                  : task.blockedByPolicy
                    ? "Blocked"
                    : task.nextRunAt
                      ? formatUpcomingTimestamp(task.nextRunAt, format, now, row.timeZone, messages)
                      : "–";
                const subtitle =
                  [row.name === task.title ? row.thread : "", row.owner ? row.captain : ""]
                    .filter(Boolean)
                    .join(" · ") || row.project;
                return (
                  <div
                    key={key}
                    className={cn(
                      rowClass,
                      "text-sm hover:bg-accent/50",
                      selected.has(key) && "bg-muted",
                      active === key && "bg-primary/10",
                      !task.enabled && "text-muted-foreground",
                    )}
                  >
                    <Checkbox
                      aria-label={`Select ${row.name}`}
                      disabled={!row.canOperate}
                      checked={selected.has(key)}
                      onCheckedChange={() => setSelected(flip(selected, key))}
                    />
                    <SharedTooltipTrigger
                      label={
                        <>
                          {row.name} · {schedule} · {row.machine}
                          {task.lastRunError && <p>{task.lastRunError}</p>}
                          {task.blockedByPolicy && <p>{task.blockedByPolicy}</p>}
                        </>
                      }
                      render={
                        <button
                          type="button"
                          className={cn(columnsClass, "cursor-pointer py-2 text-left")}
                          aria-current={active === key ? "true" : undefined}
                          onClick={() => onOpen(row)}
                        />
                      }
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {editing.has(key) ? "• " : ""}
                          {row.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {subtitle}
                          <span className="@min-[52rem]/list:hidden"> · {row.machine}</span>
                        </span>
                      </span>
                      <span className="hidden text-xs text-pretty @min-[33rem]/list:line-clamp-2">
                        {schedule}
                      </span>
                      <span className={cn(columnClasses["Next run"], "text-xs text-pretty")}>
                        {next}
                      </span>
                      <span className="text-xs">
                        <span
                          className={cn(
                            "flex items-center gap-1",
                            status === "failed" && "text-destructive",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              status === "failed"
                                ? "bg-destructive"
                                : status === "never"
                                  ? "border border-muted-foreground"
                                  : status === "succeeded"
                                    ? "bg-success"
                                    : "bg-primary",
                            )}
                          />
                          {RUN_STATUS[status]}
                        </span>
                        {task.blockedByPolicy ? (
                          <span className="text-warning-foreground">Policy block</span>
                        ) : (
                          task.lastRunAt && (
                            <span className="text-muted-foreground">
                              {age === "now" ? age : `${age} ago`}
                            </span>
                          )
                        )}
                      </span>
                      <span className={cn(columnClasses.Machine, "truncate text-xs")}>
                        {row.machine}
                      </span>
                    </SharedTooltipTrigger>
                    <Switch
                      size="sm"
                      aria-label={row.name}
                      checked={task.enabled}
                      disabled={!row.canOperate}
                      onCheckedChange={(enabled) => void changeEnabled([row], enabled)}
                    />
                  </div>
                );
              })}
          </div>
        ))}
      </div>
      {checked.length > 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-2 border-t bg-card p-2 text-xs">
          <strong>{checked.length} selected</strong>
          <Button
            size="compact"
            variant="outline"
            disabled={!checked.some((row) => row.task.enabled)}
            onClick={() => void changeEnabled(checked, false)}
          >
            <PauseIcon />
            Pause
          </Button>
          <Button
            size="compact"
            variant="outline"
            disabled={!checked.some((row) => !row.task.enabled)}
            onClick={() => void changeEnabled(checked, true)}
          >
            <PlayIcon />
            Resume
          </Button>
          <Button size="compact" variant="destructive-outline" onClick={() => onDelete(checked)}>
            <Trash2Icon />
            Delete…
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Clear selection"
            onClick={() => setSelected(new Set())}
          >
            <XIcon />
          </Button>
        </div>
      ) : (
        undo && (
          <div
            className="flex items-center justify-center gap-3 border-t bg-card p-2 text-xs"
            role="status"
          >
            {undo.enabled ? "Resumed" : "Paused"} {undo.changed.length}
            <Button
              size="compact"
              variant="outline"
              disabled={deleting}
              onClick={() => void changeEnabled(undo.changed, !undo.enabled, true)}
            >
              Undo
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Dismiss"
              onClick={() => setUndo(null)}
            >
              <XIcon />
            </Button>
          </div>
        )
      )}
    </section>
  );
}
