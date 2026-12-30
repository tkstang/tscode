/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatDuration } from "@t3tools/shared/orchestrationTiming";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarDaysIcon, ChevronDownIcon, ChevronRightIcon, ListIcon, XIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { assistantCitationRoute } from "~/lib/assistantCitationNavigation";
import { isEditableFocused } from "~/lib/editableFocus";
import { cn } from "~/lib/utils";
import { registerCommands } from "~/shortcuts/dispatcher";
import { formatDateTimeTimestamp, formatShortTimestamp } from "~/timestampFormat";
import ChatMarkdown from "../../ChatMarkdown";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Popover, PopoverTrigger, PopoverPopup } from "../../ui/popover";
import { Input } from "../../ui/input";
import { useHome } from "../HomePage";
import { homeKeysAllowed } from "../homeKeys";
import { Choices } from "./AutomationList";
import { useAutomationRows } from "./useAutomationRows";
import { kinds } from "./automations.logic";
import {
  clearRunFilters,
  describeRuns,
  groupRuns,
  lastWeek,
  outcomes,
  type Run,
  type RunFilters,
  type Outcome,
} from "./automationRuns.logic";
import { useRunReader } from "./runReader";

const dayFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const tone = {
  Done: "success",
  "Nothing new": "secondary",
  "Asked you": "warning",
  Failed: "error",
  Running: "info",
  Queued: "secondary",
  Stopped: "outline",
} as const;
const colors: Record<Outcome, string> = {
  Done: "bg-success",
  "Nothing new": "bg-muted-foreground/40",
  "Asked you": "bg-warning",
  Failed: "bg-destructive",
  Running: "bg-info",
  Queued: "bg-muted-foreground/70",
  Stopped: "bg-muted-foreground",
};
const countLabel = (n: number) => `${n} ${n === 1 ? "run" : "runs"}`;
type Format = Parameters<typeof formatShortTimestamp>[1];
function duration(run: Run, now: number) {
  if (!run.started || (!run.end && run.finished)) return "–";
  return formatDuration((run.end ?? now) - run.start);
}

function Week({
  week,
  days,
  choose,
}: {
  week: readonly number[];
  days: ReadonlyMap<number, Run[]>;
  choose: (day: number) => void;
}) {
  const max = Math.max(1, ...week.map((day) => days.get(day)?.length ?? 0));
  return (
    <section aria-label="Last seven days" className="mx-auto max-w-4xl p-3 @min-[34rem]/runs:p-6">
      <h2 className="font-medium">Last seven days</h2>
      <div className="my-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {outcomes.map((outcome) => (
          <span key={outcome} className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", colors[outcome])} />
            {outcome}
          </span>
        ))}
      </div>
      {week.map((day) => {
        const list = days.get(day) ?? [];
        const counts = outcomes
          .map((outcome) => ({
            outcome,
            count: list.filter((run) => run.outcome === outcome).length,
          }))
          .filter((item) => item.count);
        return (
          <SharedTooltipTrigger
            key={day}
            label={counts.map(({ count, outcome }) => `${count} ${outcome}`).join(" · ")}
            render={
              <button
                type="button"
                disabled={!list.length}
                onClick={() => choose(day)}
                className="grid w-full grid-cols-[1fr_auto] items-center gap-2 border-t py-3 text-left text-xs enabled:cursor-pointer enabled:hover:bg-accent/50 disabled:text-muted-foreground @min-[28rem]/runs:grid-cols-[9rem_1fr_5rem]"
              />
            }
          >
            <span>{dayFormatter.format(day)}</span>
            <span className="col-span-full row-start-2 flex h-2 overflow-hidden rounded-sm bg-muted @min-[28rem]/runs:col-span-1 @min-[28rem]/runs:row-start-auto">
              {counts.map(({ outcome, count }) => (
                <span
                  key={outcome}
                  className={colors[outcome]}
                  style={{ width: `${(100 * count) / max}%` }}
                >
                  <span className="sr-only">
                    {count} {outcome}
                  </span>
                </span>
              ))}
            </span>
            <span className="text-right tabular-nums">{countLabel(list.length)}</span>
          </SharedTooltipTrigger>
        );
      })}
      <p className="mt-3 text-xs text-muted-foreground">
        Done includes completed runs whose answers haven’t been read yet. Choose a day to see its
        runs.
      </p>
    </section>
  );
}

function RunAnswer({
  run,
  format,
  now,
  close,
  failed,
  missing,
  retry,
}: {
  run: Run;
  format: Format;
  now: number;
  close: () => void;
  failed: boolean;
  missing: boolean;
  retry: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keyboard users enter the newly opened answer
  useLayoutEffect(() => panel.current?.focus(), []);
  const { answer, row, threadId } = run;
  const ref = scopeThreadRef(row.environmentId, threadId);
  const quote = answer?.text.trimStart().split(/\r?\n/, 1)[0]?.slice(0, 80);
  const start = answer && quote ? answer.text.indexOf(quote) : 0;
  const target =
    answer && quote
      ? assistantCitationRoute(
          {
            version: 1,
            ...ref,
            messageId: answer.messageId,
            text: quote,
            start,
            end: start + quote.length,
            prefix: "",
            suffix: "",
          },
          null,
        )
      : { to: "/$environmentId/$threadId" as const, params: ref };
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Run answer"
      className="absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col border-l bg-background @min-[58rem]/history:static @min-[58rem]/history:w-[42%] @min-[58rem]/history:shrink-0"
    >
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <h2 className="min-w-0 truncate text-sm font-semibold">{row.task.title}</h2>
        <Button size="icon-xs" variant="ghost" aria-label="Close answer" onClick={close}>
          <XIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="space-y-2 border-b p-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={tone[run.outcome]}>{run.outcome}</Badge>
            {!run.started && "Requested "}
            {formatDateTimeTimestamp(new Date(run.start).toISOString(), format)}
            {run.started && ` · ${duration(run, now)}`}
          </div>
          <p className="wrap-anywhere text-muted-foreground">
            {run.thread} · {row.captain} · {row.machine}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <Link {...target} className="underline">
              {answer ? "Open thread at answer" : "Open thread"}
            </Link>
            <Link
              to="/home/automations"
              search={{ environmentId: row.environmentId, taskId: row.task.id }}
              className="underline"
            >
              Set up
            </Link>
          </div>
        </div>
        <div className="p-4 text-sm wrap-anywhere">
          {answer ? (
            <ChatMarkdown
              text={answer.text}
              cwd={undefined}
              environmentId={row.environmentId}
              threadRef={ref}
              className="text-sm"
            />
          ) : (
            <div role="status" className="space-y-2 text-muted-foreground">
              {run.outcome === "Queued" ? (
                "The run is waiting to start."
              ) : run.outcome === "Running" ? (
                "The run hasn’t finished yet."
              ) : answer === null ? (
                "No answer"
              ) : missing ? (
                "This answer is too far back or too long to show here. Open the thread to read it."
              ) : failed ? (
                <>
                  <p>Couldn’t load the answer.</p>
                  <Button size="sm" variant="outline" onClick={retry}>
                    Retry
                  </Button>
                </>
              ) : (
                "Loading answer…"
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

function RunRow({
  run,
  format,
  now,
  selected,
  observe,
  open,
}: {
  run: Run;
  format: Format;
  now: number;
  selected: boolean;
  observe: (node: HTMLElement | null) => (() => void) | undefined;
  open: (node: HTMLButtonElement) => void;
}) {
  const { row, answer, outcome } = run;
  const preview = answer?.text.trimStart().split(/\r?\n/, 1)[0];
  const meta = [run.thread, row.owner ? row.captain : null, row.machine]
    .filter(Boolean)
    .join(" · ");
  const time = formatShortTimestamp(new Date(run.start).toISOString(), format);
  return (
    <button
      ref={observe}
      data-run-key={run.key}
      aria-current={selected || undefined}
      type="button"
      onClick={(event) => open(event.currentTarget)}
      className={cn(
        "grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b px-3 py-2.5 text-left text-xs hover:bg-accent/50 @min-[33rem]/runs:grid-cols-[5rem_minmax(0,1fr)_6rem_4rem] @min-[33rem]/runs:px-5 @min-[52rem]/runs:grid-cols-[5rem_minmax(12rem,1fr)_6rem_minmax(0,1.3fr)_4rem]",
        selected && "bg-primary/10",
      )}
    >
      <span className="col-start-1 row-start-1 tabular-nums text-muted-foreground">
        {!run.started && <span className="block text-2xs">Requested</span>}
        {time}
      </span>
      <span className="col-span-full row-start-2 min-w-0 @min-[33rem]/runs:col-span-1 @min-[33rem]/runs:row-start-auto">
        <span className="block truncate text-sm font-medium">{row.task.title}</span>
        <span className="block truncate text-muted-foreground">{meta}</span>
      </span>
      <span className="col-start-2 row-start-1 justify-self-end @min-[33rem]/runs:col-start-3 @min-[33rem]/runs:justify-self-start">
        <Badge variant={tone[outcome]}>{outcome}</Badge>
      </span>
      <span className="min-w-0 truncate text-muted-foreground @max-[33rem]/runs:col-start-1 @max-[33rem]/runs:row-start-3 @min-[33rem]/runs:col-span-2 @min-[33rem]/runs:col-start-2 @min-[33rem]/runs:row-start-2 @min-[52rem]/runs:col-span-1 @min-[52rem]/runs:col-start-auto @min-[52rem]/runs:row-start-auto">
        {preview ?? (answer === null ? "No answer" : "")}
      </span>
      <span className="text-right tabular-nums text-muted-foreground @max-[33rem]/runs:col-start-2 @max-[33rem]/runs:row-start-3">
        {duration(run, now)}
      </span>
    </button>
  );
}

export function AutomationRuns() {
  const { environmentId, taskId } = useSearch({ from: "/_chat/home/automations/runs" });
  const task = environmentId && taskId ? `${environmentId}:${taskId}` : "";
  return <History key={task} task={task} />;
}

function History({ task }: { task: string }) {
  const { automationHosts, projectTitle, nowMs, taskFeeds } = useHome();
  const { rows, threadByKey } = useAutomationRows(automationHosts, projectTitle);
  const navigate = useNavigate();
  const format = useClientSettings((settings) => settings.timestampFormat);
  const search = useRef<HTMLInputElement>(null);
  const [filters, setFilters] = useState<RunFilters>({ ...clearRunFilters, task });
  const [selected, setSelected] = useState("");
  const [weekView, setWeekView] = useState(false);
  const [dayFilter, setDayFilter] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<number | null | undefined>();
  const [showQuiet, setShowQuiet] = useState(false);
  const week = lastWeek(nowMs);
  const reader = useRunReader(
    task ? rows.filter((row) => row.key === task) : rows,
    threadByKey,
    selected,
    automationHosts,
    task ? 0 : week[6]!,
  );
  const returnTo = useRef<HTMLButtonElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the narrow list is hidden until the answer has closed
  useLayoutEffect(() => {
    if (!selected && returnTo.current) {
      if (document.activeElement === document.body) returnTo.current.focus();
      returnTo.current = null;
    }
  }, [selected]);
  const runs = describeRuns(reader.records, rows, threadByKey, reader.answers);
  const current = runs.find((run) => run.key === selected);
  const days = groupRuns(runs, filters);
  const open = expanded === undefined ? days.keys().next().value : expanded;
  const machines = new Map(rows.map((row) => [row.environmentId, row.machine]));
  const captains = new Map(rows.map((row) => [row.owner ?? "-", row.captain]));
  const unavailable = taskFeeds
    .filter((feed) => feed.state !== "ready" && feed.state !== "loading")
    .map((feed) => feed.label);
  const failed = new Set(
    reader.errors.map(({ environmentId }) => machines.get(environmentId) ?? "Unknown machine"),
  );
  const change = (patch: Partial<RunFilters>) => {
    setFilters({ ...filters, ...patch });
    setExpanded(dayFilter ?? undefined);
    setShowQuiet(false);
    setSelected("");
  };
  const close = () => setSelected("");
  const chooseDay = (day: number | null) => {
    setDayFilter(day);
    setExpanded(day ?? undefined);
    setShowQuiet(false);
    setWeekView(false);
    close();
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register shortcuts only while this route owns the keyboard
  useEffect(
    () =>
      registerCommands(
        {},
        {
          when: homeKeysAllowed,
          onKeyDown: (event) => {
            if (
              event.defaultPrevented ||
              event.isComposing ||
              event.metaKey ||
              event.altKey ||
              event.ctrlKey
            )
              return false;
            if (event.key === "Escape" && selected && event.target !== search.current)
              setSelected("");
            else if (
              event.key === "/" &&
              !isEditableFocused(event.target) &&
              search.current?.offsetWidth
            )
              search.current.focus();
            else return false;
            event.preventDefault();
            return true;
          },
        },
      ),
    [selected],
  );
  const pending = reader.pending > 0 || taskFeeds.some((feed) => feed.state === "loading");
  const shown = [...days].filter(([day]) => dayFilter === null || day === dayFilter);
  return (
    <div className="@container/history relative flex min-h-0 flex-1">
      <section
        aria-label="Automation runs"
        className={cn(
          "@container/runs flex min-w-0 flex-1 flex-col",
          current && "@max-[58rem]/history:hidden",
        )}
      >
        <div className="flex flex-wrap items-center gap-2 border-b p-3 @min-[33rem]/runs:px-5">
          <div className="min-w-0 flex-1 basis-[55%] @max-[40rem]/runs:-order-2 @min-[40rem]/runs:max-w-64 @min-[40rem]/runs:basis-32">
            <Input
              ref={search}
              size="sm"
              aria-label="Search runs"
              placeholder="Search runs"
              value={filters.query}
              onChange={(event) => change({ query: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  change({ query: "" });
                }
              }}
            />
          </div>
          <Choices
            label="Outcome"
            value={filters.outcome}
            items={
              new Map([["", "Any"], ...outcomes.map((outcome) => [outcome, outcome] as const)])
            }
            choose={(outcome) => change({ outcome })}
          />
          <Choices
            label="Captain"
            value={filters.captain}
            items={new Map([["", "Any"], ...captains])}
            choose={(captain) => change({ captain })}
          />
          <Choices
            label="Kind"
            value={filters.kind}
            items={new Map([["", "Any"], ...kinds.map((kind) => [kind, kind] as const)])}
            choose={(kind) => change({ kind })}
          />
          <Choices
            label="Machine"
            value={filters.machine}
            items={new Map([["", "Any"], ...machines])}
            choose={(machine) => change({ machine })}
          />
          <div className="ml-auto @max-[40rem]/runs:-order-1">
            <Button
              size="compact"
              variant="outline"
              onClick={() => {
                setWeekView(!weekView);
                close();
              }}
            >
              {weekView ? (
                <>
                  <ListIcon />
                  List
                </>
              ) : (
                <>
                  <CalendarDaysIcon />
                  Week
                </>
              )}
            </Button>
          </div>
          {(task || dayFilter !== null || Object.values(filters).some(Boolean)) && (
            <div className="flex w-full flex-wrap items-center gap-2 text-xs">
              {task && (
                <span className="max-w-full truncate font-medium">
                  {rows.find((row) => row.key === task)?.name ?? "Selected automation"}
                </span>
              )}
              {dayFilter !== null && !weekView && (
                <Button size="compact" variant="secondary" onClick={() => chooseDay(null)}>
                  {dayFormatter.format(dayFilter)}
                  <XIcon />
                </Button>
              )}
              <Button
                size="compact"
                variant="link"
                onClick={() => {
                  change(clearRunFilters);
                  chooseDay(null);
                  if (task) void navigate({ to: "/home/automations/runs", search: {} });
                }}
              >
                Clear filters
              </Button>
            </div>
          )}
        </div>
        <div
          className="min-h-0 flex-1 overflow-auto"
          key={weekView ? "week" : (dayFilter ?? "list")}
        >
          {(pending || failed.size > 0 || unavailable.length > 0) && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs text-muted-foreground"
            >
              {pending && "Loading runs…"}
              {unavailable.length > 0 && `Schedules unavailable from ${unavailable.join(", ")}. `}
              {failed.size > 0 && (
                <>
                  Couldn’t read all runs on {[...failed].join(", ")}.
                  <Button size="compact" variant="outline" onClick={reader.retry}>
                    Retry
                  </Button>
                </>
              )}
            </div>
          )}
          {(filters.query ||
            filters.outcome === "Asked you" ||
            filters.outcome === "Nothing new") && (
            <p className="px-4 py-2 text-xs text-muted-foreground">
              Answer matches include only replies loaded on this device.
            </p>
          )}
          {weekView ? (
            <Week week={week} days={days} choose={chooseDay} />
          ) : (
            <>
              {!shown.length && !pending && (
                <p role="status" className="p-8 text-center text-sm text-muted-foreground">
                  {!taskFeeds.length
                    ? "No machines are connected."
                    : runs.length
                      ? "No matching runs in the loaded threads."
                      : "No matching runs in the threads loaded here. Earlier runs may be in other threads."}
                </p>
              )}
              {shown.map(([day, list]) => {
                const quiet =
                  open === day ? list.filter((run) => run.outcome === "Nothing new") : [];
                const unfolded =
                  showQuiet ||
                  !!filters.query ||
                  filters.outcome === "Nothing new" ||
                  current?.outcome === "Nothing new";
                const active = open === day;
                const label =
                  day === week[0]
                    ? "Today"
                    : day === week[1]
                      ? "Yesterday"
                      : dayFormatter.format(day);
                return (
                  <section key={day} aria-label={label}>
                    <button
                      className="sticky top-0 z-1 flex w-full cursor-pointer items-center gap-2 border-b bg-muted px-3 py-2 text-left text-xs font-medium @min-[33rem]/runs:px-5"
                      aria-expanded={active}
                      type="button"
                      onClick={(event) => {
                        const header = event.currentTarget;
                        if (!active)
                          requestAnimationFrame(() => header.scrollIntoView({ block: "start" }));
                        setExpanded(active ? null : day);
                        setShowQuiet(false);
                        close();
                      }}
                    >
                      {active ? (
                        <ChevronDownIcon className="size-3.5" />
                      ) : (
                        <ChevronRightIcon className="size-3.5" />
                      )}
                      {label}
                      <span className="font-normal text-muted-foreground">
                        {countLabel(list.length)}
                      </span>
                    </button>
                    {active && (
                      <>
                        {list
                          .filter((run) => run.outcome !== "Nothing new" || unfolded)
                          .map((run) => (
                            <RunRow
                              key={run.key}
                              run={run}
                              selected={selected === run.key}
                              now={nowMs}
                              format={format}
                              observe={reader.observe}
                              open={(node) => {
                                returnTo.current = node;
                                setSelected(run.key);
                              }}
                            />
                          ))}
                        {quiet.length > 0 &&
                          !filters.query &&
                          filters.outcome !== "Nothing new" && (
                            <button
                              type="button"
                              aria-expanded={unfolded}
                              onClick={() => {
                                if (current?.outcome === "Nothing new") close();
                                setShowQuiet(!unfolded);
                              }}
                              className="flex w-full cursor-pointer items-center gap-2 border-b px-4 py-3 text-xs text-muted-foreground hover:bg-accent/50"
                            >
                              {unfolded ? (
                                <ChevronDownIcon className="size-3.5" />
                              ) : (
                                <ChevronRightIcon className="size-3.5" />
                              )}
                              Nothing new · {countLabel(quiet.length)}
                            </button>
                          )}
                      </>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </div>
        <div className="border-t px-3 py-2 text-xs text-pretty text-muted-foreground">
          Not listed: runs that a check skipped, and one-time automations once they succeeded.{" "}
          <Popover>
            <PopoverTrigger render={<button type="button" className="cursor-pointer underline" />}>
              More
            </PopoverTrigger>
            <PopoverPopup side="top" align="end">
              <div className="max-w-xs space-y-2 text-xs">
                <p>
                  When each run starts a new thread, this list checks threads loaded here from the
                  last seven days. Open Last runs in Set up to check older loaded threads for one
                  automation. Threads you renamed or replied to may be missing.
                </p>
                <p>
                  If you moved an automation, this device can find earlier runs only in threads it
                  remembers. A delay is visible only until the next run.
                </p>
              </div>
            </PopoverPopup>
          </Popover>
        </div>
      </section>
      {current && (
        <RunAnswer
          key={current.key}
          run={current}
          format={format}
          now={nowMs}
          close={close}
          failed={
            reader.errors.some((source) => source.key === current.sourceKey) ||
            automationHosts.find((host) => host.environmentId === current.row.environmentId)?.query
              ._tag !== "Success"
          }
          missing={reader.missing.has(current.answerKey)}
          retry={reader.retry}
        />
      )}
    </div>
  );
}
