/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { Link, useNavigate } from "@tanstack/react-router";
import {
  NEED_KINDS,
  NEED_NAMES,
  type NeedKind,
} from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import { useMessages } from "gt-react";
import { ArrowRightIcon, CalendarClockIcon, CircleAlertIcon } from "lucide-react";
import { Children, type ReactNode, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { textDirection } from "~/textDirection";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Button, InlineButton } from "../ui/button";
import { Toggle } from "../ui/toggle";
import { hasProblem } from "./automations/automations.logic";
import {
  deriveLiveInbox,
  needsAnswer,
  needsKind,
  quickness,
  type InboxRow,
  type LiveInbox,
} from "./homeInbox.logic";
import { requestInboxCards } from "./homeInboxPass";
import { InboxMark, useInboxStatus, useInboxReader } from "./homeInboxStatus";
import { coverageNotes, TASK_COVERAGE_NOTES, THREAD_COVERAGE_NOTES, useHome } from "./HomePage";
import type { FeedCoverage } from "./homePage.logic";
import { usePullRequestFilter } from "./homePullRequestFilter";
import { pullRequestOrganizations, showsPullRequest } from "./homePullRequestFilter.logic";
import { readyToMerge } from "./homePullRequests.logic";
import { useInboxMeta } from "./HomeInboxList";
import { PullRequestFilterBar } from "./PullRequestFilterBar";
import { StartCaptains } from "./StartCaptains";
import { useOpenHomePullRequest } from "./useOpenHomePullRequest";

const rowClass =
  "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm px-3 text-start hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const column =
  "contents @min-[56rem]:flex @min-[56rem]:min-w-0 @min-[56rem]:flex-col @min-[56rem]:gap-5";

export function HomeStartPage() {
  const home = useHome();
  const messages = useMessages();
  const { apps, coverage, switchboardNotes } = useInboxReader();
  const live = deriveLiveInbox({
    threads: home.threads,
    waiting: home.waiting,
    apps,
    now: home.now,
    keptKeys: new Set(),
    held: [],
  });
  const notes = [
    ...coverageNotes(home.threadCoverage, THREAD_COVERAGE_NOTES).map((note) => messages(note.text)),
    ...coverageNotes(home.taskCoverage, TASK_COVERAGE_NOTES).map((note) => messages(note.text)),
    ...switchboardNotes,
  ];
  return (
    <div
      data-custom="home-start"
      className="@container min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both"
    >
      <div className="mx-auto grid max-w-[1500px] grid-cols-1 [reading-flow:grid-rows] items-start gap-4 p-3 text-sm @min-[56rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @min-[56rem]:gap-5 @min-[56rem]:p-5">
        {notes.length > 0 && (
          <div role="status" className="col-span-full text-xs text-warning-foreground">
            {notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        )}
        <div className={column}>
          <Needs rows={live.work.filter(needsAnswer)} coverage={coverage} />
          <ReadyToMerge />
        </div>
        <div className={column}>
          <StartCaptains />
          <NowAndNext live={live} />
        </div>
      </div>
    </div>
  );
}

function Panel({
  title,
  count,
  to,
  action,
  children,
  last,
}: {
  title: string;
  count?: number;
  to: "/home/inbox" | "/home/automations" | "/home/pull-requests";
  action?: ReactNode;
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <section
      aria-label={title}
      className={`min-w-0 rounded-xl border bg-card ${last ? "order-last" : ""}`}
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
        <h2 className="me-auto text-sm font-semibold">
          <Link className="flex items-center gap-2 hover:underline" to={to}>
            {title}
            {count !== undefined && (
              <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
            )}
            <ArrowRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
          </Link>
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function EmptyStart({ coverage, children }: { coverage: FeedCoverage; children: ReactNode }) {
  return (
    <p className="px-3 py-3 text-sm text-muted-foreground">
      {coverage.kind === "loading"
        ? "Loading…"
        : coverage.kind === "unavailable"
          ? "Not available right now."
          : coverage.kind === "partial"
            ? "Nothing here from the machines that answered."
            : children}
    </p>
  );
}

function Needs({
  rows,
  coverage,
}: {
  rows: readonly InboxRow[];
  coverage: ReturnType<typeof useInboxReader>["coverage"];
}) {
  const home = useHome();
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<NeedKind | null>(null);
  const kinds = NEED_KINDS.map((kind) => ({
    kind,
    count: rows.filter((row) => needsKind(row, kind)).length,
  })).filter(({ count }) => count > 0);
  const kind = kinds.some((item) => item.kind === chosen) ? chosen : null;
  const needs = rows
    .filter((row) => kind === null || needsKind(row, kind))
    .map((row) => {
      const need =
        row.kind === "thread"
          ? row.needs?.find((n) => kind === null || n.kinds.includes(kind))
          : undefined;
      return { row, need };
    })
    .sort((a, b) => quickness(a.need) - quickness(b.need));
  function go(row?: InboxRow) {
    requestInboxCards(kind, row);
    void navigate({ to: "/home/inbox" });
  }
  return (
    <Panel
      title="Needs you"
      count={rows.length}
      to="/home/inbox"
      action={
        rows.length > 0 && (
          <Button size="compact" onClick={() => go()}>
            Go through them
          </Button>
        )
      }
    >
      {kinds.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b px-3 py-2">
          {kinds.map((item) => (
            <Toggle
              key={item.kind}
              size="segmented"
              variant="outline"
              pressed={kind === item.kind}
              onPressedChange={(pressed) => setChosen(pressed ? item.kind : null)}
            >
              {NEED_NAMES[item.kind]} {item.count}
            </Toggle>
          ))}
        </div>
      )}
      {needs.length === 0 ? (
        <EmptyStart coverage={home.threadCoverage}>
          {coverage === "loading"
            ? "Loading…"
            : coverage === "missing"
              ? "Some requests may be missing."
              : "Nothing needs you."}
        </EmptyStart>
      ) : (
        <ShortList key={kind ?? "all"} limit={6}>
          {needs.map(({ row, need }) => (
            <NeedRow
              key={row.id}
              row={need && row.kind === "thread" ? { ...row, needs: [need] } : row}
              onOpen={() => go(row)}
            />
          ))}
        </ShortList>
      )}
    </Panel>
  );
}

function NeedRow({ row, onOpen }: { row: InboxRow; onOpen: () => void }) {
  const status = useInboxStatus(row, null);
  const metaOf = useInboxMeta();
  const need = row.kind === "thread" ? row.needs?.[0] : null;
  const time = need?.time ?? metaOf(row, true);
  const stale = row.kind === "app" && row.reader.dimmed;
  const activity = row.group === "working" || row.group === "stopped";
  return (
    <li className={stale ? "text-muted-foreground" : undefined}>
      <button
        type="button"
        className={activity ? `${rowClass} py-1` : `${rowClass} py-2`}
        onClick={onOpen}
      >
        <InboxMark status={status} />
        <span
          className={
            activity
              ? "flex min-w-0 flex-1 items-center gap-2"
              : "flex min-w-0 flex-1 flex-col gap-x-3 @lg:flex-row @lg:items-center"
          }
        >
          <span className="min-w-0 flex-1 truncate font-medium" dir={textDirection(row.title)}>
            {row.title}
          </span>
          <span className="text-xs text-muted-foreground wrap-anywhere">
            {stale && "Saved · "}
            {row.kind === "thread" && row.running ? (
              <>
                <span className="sr-only">Working for </span>
                {time}
              </>
            ) : (
              [status.label, time, need?.noRush ? "no rush" : null].filter(Boolean).join(" · ")
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

function ReadyToMerge() {
  const home = useHome();
  const { show, accounts, moved } = usePullRequestFilter();
  const sides = { accounts: new Set(accounts), moved };
  const open = useOpenHomePullRequest();
  const ready = readyToMerge(home.pullRequestGroups);
  const shown = ready.filter((item) => showsPullRequest(item.key, show, sides));
  return (
    <Panel last title="Ready to merge" count={shown.length} to="/home/pull-requests">
      {ready.length > 0 && (
        <div className="px-3 pt-2">
          <PullRequestFilterBar
            keys={ready.map((item) => item.key)}
            organizations={pullRequestOrganizations(ready)}
            show={show}
            sides={sides}
            environmentIds={home.liveEnvironmentIds}
            hidden={ready.length - shown.length}
            hiddenNeeds={0}
          />
        </div>
      )}
      {home.unsyncedPullRequests > 0 && (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          Waiting for status on {home.unsyncedPullRequests} linked{" "}
          {home.unsyncedPullRequests === 1 ? "pull request" : "pull requests"}.
        </p>
      )}
      {shown.length === 0 && home.unsyncedPullRequests === 0 && (
        <EmptyStart coverage={home.threadCoverage}>
          {ready.length ? "None match the filter." : "Nothing is ready to merge."}
        </EmptyStart>
      )}
      {shown.length > 0 && (
        <ShortList limit={6}>
          {shown.map((item) => (
            <li key={item.key}>
              <a
                href={item.url}
                onClick={(event) => open(event, item)}
                onAuxClick={(event) => open(event, item)}
                className={`${rowClass} py-2`}
              >
                <PullRequestGlyph.pullRequest
                  aria-hidden
                  className="size-4 shrink-0 text-success-foreground"
                />
                <span className="min-w-0 flex-1 truncate" dir={textDirection(item.title)}>
                  {item.title}
                </span>
                <span className="max-w-[45%] truncate text-xs text-muted-foreground" dir="ltr">
                  {item.repository} #{item.number}
                </span>
              </a>
            </li>
          ))}
        </ShortList>
      )}
    </Panel>
  );
}

function NowAndNext({ live }: { live: LiveInbox }) {
  const home = useHome();
  const messages = useMessages();
  const format = useClientSettings((settings) => settings.timestampFormat);
  const tasks = home.automationHosts.flatMap(({ environmentId, tasks, timeZone }) =>
    tasks.map((task) => ({ environmentId, task, timeZone })),
  );
  const next = tasks
    .filter(({ task }) => task.enabled && !task.blockedByPolicy && task.nextRunAt)
    .sort((a, b) => Date.parse(a.task.nextRunAt!) - Date.parse(b.task.nextRunAt!))
    .slice(0, 3);
  const failed = tasks.filter(({ task }) => hasProblem(task));
  const stopped = live.work.filter((row) => row.kind === "thread" && row.group === "stopped");
  const working = live.sides.working;
  const automationRow = (
    { environmentId, task, timeZone }: (typeof tasks)[number],
    problem: boolean,
  ) => (
    <li key={`${environmentId}:${task.id}`}>
      <Link
        className={`${rowClass} py-1`}
        to="/home/automations"
        search={{ environmentId, taskId: task.id }}
      >
        {problem ? (
          <CircleAlertIcon aria-hidden className="size-4 shrink-0 text-destructive" />
        ) : (
          <CalendarClockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="flex-1 truncate" dir={textDirection(task.title)}>
          {task.title}
        </span>
        <span className="text-xs text-muted-foreground">
          {problem
            ? task.blockedByPolicy
              ? "Blocked by policy"
              : "Couldn’t start"
            : formatUpcomingTimestamp(task.nextRunAt!, format, home.nowMs, timeZone, messages)}
        </span>
      </Link>
    </li>
  );
  const threadRow = (row: InboxRow) =>
    row.kind === "thread" && (
      <NeedRow
        key={row.id}
        row={row}
        onOpen={() => home.openThread(row.environmentId, row.threadId)}
      />
    );
  return (
    <Panel
      title="Now and next"
      to="/home/automations"
      action={
        <Link to="/home/inbox" className="text-xs text-muted-foreground hover:underline">
          Inbox
        </Link>
      }
    >
      {working.length > 0 && (
        <Activity title="Working" count={working.length}>
          {working.map(threadRow)}
        </Activity>
      )}
      {next.length > 0 && (
        <Activity title="Next automations">
          {next.map((item) => automationRow(item, false))}
        </Activity>
      )}
      {stopped.length + failed.length > 0 && (
        <Activity title="Stopped or failed" count={stopped.length + failed.length}>
          {stopped.map(threadRow)}
          {failed.map((item) => automationRow(item, true))}
        </Activity>
      )}
      {home.taskCoverage.kind === "unavailable" || home.taskCoverage.kind === "loading" ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {home.taskCoverage.kind === "loading"
            ? "Loading automations…"
            : "Automations unavailable."}
        </p>
      ) : (
        working.length + next.length + failed.length + stopped.length === 0 && (
          <EmptyStart coverage={home.threadCoverage}>Nothing running or coming up.</EmptyStart>
        )
      )}
    </Panel>
  );
}

function Activity({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <div className="py-1">
      <h3 className="px-3 pt-1 text-xs font-medium text-muted-foreground">
        {title} {count}
      </h3>
      <ShortList limit={4} compact>
        {children}
      </ShortList>
    </div>
  );
}

function ShortList({
  children,
  limit,
  compact = false,
}: {
  children: ReactNode;
  limit: number;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const rows = Children.toArray(children);
  return (
    <>
      <ul className={compact ? "" : "divide-y"}>{expanded ? rows : rows.slice(0, limit)}</ul>
      {rows.length > limit && (
        <div className="px-3 py-2 text-xs">
          <InlineButton aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show fewer" : `Show all ${rows.length}`}
          </InlineButton>
        </div>
      )}
    </>
  );
}
