import { useAtomValue } from "@effect/atom-react";
import { connectionStatusTitle } from "@t3tools/client-runtime/connection";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { Link, Outlet, useNavigate, useRouter } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

import { useOpenLink } from "../../browser/useOpenLink";
import { isElectron } from "../../env";
import { useClientSettings } from "../../hooks/useSettings";
import { pullRequestLinkPanelTarget } from "../../lib/openPullRequestLink";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useThreadsWithReplyAsks } from "../../replyAsks/replyAsksStore";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { environmentShell } from "../../state/shell";
import { useHomeThreadFilter } from "../sidebar/spaces/useSidebarInboxThreads";
import { isEditableFocused } from "../../lib/editableFocus";
import { registerCommands } from "../../shortcuts/dispatcher";
import { Badge } from "../ui/badge";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  type AutomationRunBadge,
  type AutomationRunItem,
  countUnsyncedPullRequests,
  deriveOpenPullRequests,
  deriveRecentAutomationRuns,
  deriveWaitingForYou,
  type FeedCoverage,
  formatAgo,
  type OpenPullRequestItem,
  openPullRequestsSummary,
  type PullRequestAttention,
  shellFeedState,
  summarizeFeedCoverage,
  taskFeedState,
  listedBySidebarFilters,
  type WaitingReason,
} from "./homePage.logic";
import { cn } from "~/lib/utils";
import { interruptedThreads } from "./homeInbox.logic";
import { homeKeysAllowed } from "./homeKeys";
import { HomeOptionsMenu } from "./HomeOptionsMenu";
import { useHomeReader, useHomeReaderPolling, useHomeReaderSettings } from "./homeReader";
import { deriveReaderRows } from "./homeReader.logic";
import { needsYouBadge } from "./homeStatusColors";

const scheduledTasksByEnvironmentAtom = environmentAtomList(
  "home-scheduled-tasks",
  (environmentId) => serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
);
const shellStatusByEnvironmentAtom = environmentAtomList(
  "home-shell-status",
  environmentShell.statusAtom,
);
const shellHasSnapshotByEnvironmentAtom = environmentAtomList(
  "home-shell-has-snapshot",
  environmentShell.hasSnapshotAtom,
);

/** Re-render once a minute so relative times and snooze ends stay current. */
function useMinuteClock(): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a wall clock for relative labels
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

// Same strings (and contexts) as the sidebar row status, so they reuse its translations.
export const WAITING_LABEL: Record<WaitingReason, string | Msg> = {
  approval: msg({ context: "thread status: needs approval" })`Approval`,
  input: msg({ context: "thread status: needs user input" })`Input`,
  blocked: "Blocked",
  request: msg({ context: "thread status: guest request" })`Request`,
  failed: msg({ context: "thread status" })`Failed`,
  limited: msg({ context: "thread status: usage limited" })`Limited`,
  finished: msg({ context: "thread status" })`Done`,
};

// Reuses the pull request page's strings where one says the same thing.
const PR_LABEL: Record<PullRequestAttention, string | Msg> = {
  failing: msg("Checks failing"),
  "changes-requested": msg("Changes requested"),
  conflicting: msg("Has conflicts"),
  rebase: msg("Needs rebase"),
  pending: msg("Checks running"),
  "review-required": msg("Review required"),
  ready: msg("Checks passing"),
  approved: msg({ context: "review decision" })`Approved`,
  unknown: msg("Not synced"),
};

const PR_VARIANT: Record<PullRequestAttention, "error" | "warning" | "success" | "secondary"> = {
  failing: "error",
  "changes-requested": "warning",
  conflicting: "warning",
  rebase: "warning",
  pending: "secondary",
  "review-required": "secondary",
  ready: "success",
  approved: "success",
  unknown: "secondary",
};

/** Dispatch status, never the agent's outcome: "Dispatched" means the run started. */
const RUN_LABEL: Record<AutomationRunBadge, string | Msg> = {
  blocked: msg("Blocked by policy"),
  failed: msg("Dispatch failed"),
  running: msg({ context: "scheduled task run status" })`Running`,
  dispatched: msg("Dispatched"),
};

const RUN_VARIANT: Record<AutomationRunBadge, "error" | "warning" | "info" | "secondary"> = {
  blocked: "warning",
  failed: "error",
  running: "info",
  dispatched: "secondary",
};

export interface CoverageNotes {
  readonly loading: (environments: string) => string | Msg;
  readonly stale: (environments: string) => string | Msg;
  readonly unavailable: (environments: string) => string | Msg;
}

export const THREAD_COVERAGE_NOTES: CoverageNotes = {
  loading: (environments) => msg`Loading threads on ${{ environments }}`,
  stale: (environments) => msg`Not live, showing saved threads: ${{ environments }}`,
  unavailable: (environments) => msg`Could not load threads: ${{ environments }}`,
};

// The Scheduled tasks settings page's own summaries.
const TASK_COVERAGE_NOTES: CoverageNotes = {
  loading: (environments) => msg`Loading scheduled tasks on ${{ environments }}`,
  stale: (environments) => msg`Not connected: ${{ environments }}`,
  unavailable: (environments) => msg`Could not load scheduled tasks: ${{ environments }}`,
};

/** Everything Home's pages read, computed once by the layout so switching pages keeps it. */
function useHomeData() {
  const messages = useMessages();
  const navigate = useNavigate();
  const now = useMinuteClock();
  const nowMs = Date.parse(now);
  // Home lists what the sidebar's Filters list, across every Space (Thomas, 2026-12-14).
  // The keys come from quiet shells, as in the sidebar; the panels read live ones.
  const { filteredKeys: sidebarFilteredKeys } = useHomeThreadFilter();
  const threads = listedBySidebarFilters(
    useThreadsWithReplyAsks(useVisibleThreadShells()),
    sidebarFilteredKeys,
  );
  const projects = useProjects();
  const { environments } = useEnvironments();

  const enabled = environments.filter((environment) => environment.entry.enabled);
  const enabledIds = enabled.map((environment) => environment.environmentId);
  const shellStatuses = useAtomValue(shellStatusByEnvironmentAtom(environmentIdsKey(enabledIds)));
  const shellSnapshots = useAtomValue(
    shellHasSnapshotByEnvironmentAtom(environmentIdsKey(enabledIds)),
  );
  const connectedIds = enabled.flatMap((environment) =>
    environment.connection.phase === "connected" && environment.serverConfig !== null
      ? [environment.environmentId]
      : [],
  );
  const taskQueries = useAtomValue(
    scheduledTasksByEnvironmentAtom(environmentIdsKey(connectedIds)),
  );
  const tasksByEnvironment = connectedIds.flatMap((environmentId, index) => {
    const query = taskQueries[index];
    const data = query === undefined ? null : AsyncResult.getOrElse(query, () => null);
    return data === null ? [] : [{ environmentId, tasks: data.tasks }];
  });

  // Missing data never reads as all clear: each panel knows which environments it has heard from.
  const threadCoverage = summarizeFeedCoverage(
    enabled.map((environment, index) => ({
      label: environment.label,
      state: shellFeedState({
        phase: environment.connection.phase,
        shellStatus: shellStatuses[index] ?? "empty",
        hasSnapshot: shellSnapshots[index] ?? false,
      }),
    })),
  );
  const taskCoverage = summarizeFeedCoverage(
    enabled.map((environment) => {
      const index = connectedIds.indexOf(environment.environmentId);
      const query = index < 0 ? undefined : taskQueries[index];
      const state = taskFeedState({
        phase: environment.connection.phase,
        result:
          query === undefined
            ? index < 0
              ? null
              : "initial"
            : query._tag === "Success"
              ? "success"
              : query._tag === "Failure"
                ? "failure"
                : "initial",
      });
      const reason =
        query?._tag === "Failure"
          ? formatEnvironmentQueryError(query.cause, messages)
          : index < 0 && state === "unavailable"
            ? connectionStatusTitle(environment.connection, messages)
            : null;
      return { label: reason ? `${environment.label} (${reason})` : environment.label, state };
    }),
  );

  const waiting = deriveWaitingForYou(threads, { now });
  const pullRequests = deriveOpenPullRequests(threads);
  const unsyncedPullRequests = countUnsyncedPullRequests(threads);
  const runs = deriveRecentAutomationRuns(tasksByEnvironment, { limit: 12 });

  const projectTitle = (environmentId: EnvironmentId, projectId: string) =>
    projects.find((p) => p.environmentId === environmentId && p.id === projectId)?.title ?? null;
  const environmentLabel = (environmentId: EnvironmentId) =>
    environments.length > 1
      ? (environments.find((e) => e.environmentId === environmentId)?.label ?? null)
      : null;
  const openThread = (environmentId: EnvironmentId, threadId: ThreadId) =>
    void navigate({ to: "/$environmentId/$threadId", params: { environmentId, threadId } });

  return {
    now,
    nowMs,
    threads,
    // custom: the Inbox lists a machine's work once it first answers (tkstang/inbox-list)
    liveEnvironmentIds: enabledIds.filter((_, index) => shellStatuses[index] === "live"),
    tasksByEnvironment,
    threadCoverage,
    taskCoverage,
    waiting,
    pullRequests,
    unsyncedPullRequests,
    runs,
    projectTitle,
    environmentLabel,
    openThread,
  };
}

export type HomeData = ReturnType<typeof useHomeData>;

const HomeDataContext = createContext<HomeData | null>(null);

export function useHome(): HomeData {
  const data = useContext(HomeDataContext);
  if (data === null) throw new Error("useHome must be used inside Home");
  return data;
}

const ATTENTION_PULL_REQUESTS: ReadonlySet<PullRequestAttention> = new Set([
  "failing",
  "changes-requested",
  "conflicting",
  "rebase",
]);

/** Home's pages, in tab order; [ and ] step through them. */
const HOME_PAGES = ["/home", "/home/inbox", "/home/pull-requests", "/home/automations"] as const;

function homePageIndex(pathname: string): number {
  const index = HOME_PAGES.findIndex((path) => pathname.replace(/\/$/, "") === path);
  return index < 0 ? 0 : index;
}

export function HomePage() {
  const gt = useGT();
  const router = useRouter();
  const home = useHomeData();
  // custom: Orca and super.engineering sessions count unless hidden (tkstang/home-reader)
  useHomeReaderPolling();
  const readerAnswer = useHomeReader((state) => state.answer);
  const readerHidden = useHomeReader((state) => state.hidden);
  const { placement } = useHomeReaderSettings();
  const waiting = home.waiting.filter((item) => item.reason !== "finished");
  const waitingSessions = deriveReaderRows(readerAnswer, {
    placement,
    hidden: readerHidden,
    unreachable: false,
  }).filter((row) => row.needsYou);
  // custom: runs cut off by a crash or restart count as stopped (tkstang/inbox-list)
  const interrupted = interruptedThreads(home.threads, { now: home.now });
  const needsCount = waiting.length + waitingSessions.length + interrupted.length;
  const asksQuestion =
    waiting.some((item) => item.reason === "input" || item.reason === "blocked") ||
    waitingSessions.some((row) => row.session.kind !== "approval");
  const pullRequestCount = home.pullRequests.filter((item) =>
    ATTENTION_PULL_REQUESTS.has(item.attention),
  ).length;
  const automationCount = home.runs.filter(
    (item) => item.badge === "failed" || item.badge === "blocked",
  ).length;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the [ and ] page keys with the dispatcher while Home is mounted
  useEffect(
    () =>
      registerCommands(
        {},
        {
          when: homeKeysAllowed,
          onKeyDown: (event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return false;
            if (event.key !== "[" && event.key !== "]") return false;
            if (isEditableFocused(event.target)) return false;
            event.preventDefault();
            const index = homePageIndex(router.state.location.pathname);
            const next =
              HOME_PAGES[
                (index + (event.key === "]" ? 1 : HOME_PAGES.length - 1)) % HOME_PAGES.length
              ]!;
            void router.navigate({ to: next });
          },
        },
      ),
    [router],
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt({ context: "the home screen" })`Home`)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="shrink-0 text-sm font-medium">{gt({ context: "the home screen" })`Home`}</h1>
        <nav
          aria-label={gt`Home pages`}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          data-custom="home-tabs"
        >
          <HomeTab to="/home" exact label={gt`Overview`} />
          <HomeTab
            to="/home/inbox"
            count={needsCount}
            countClassName={needsYouBadge(asksQuestion)}
            label={gt`Inbox`}
          />
          <HomeTab to="/home/pull-requests" count={pullRequestCount} label={gt`Pull requests`} />
          <HomeTab to="/home/automations" count={automationCount} label={gt`Automations`} />
        </nav>
        {/* custom: the options button (tkstang/home-reader) */}
        <HomeOptionsMenu />
      </WorkspacePageHeader>
      <HomeDataContext.Provider value={home}>
        <Outlet />
      </HomeDataContext.Provider>
    </SidebarInset>
  );
}

function HomeTab(props: {
  readonly to: (typeof HOME_PAGES)[number];
  readonly exact?: boolean;
  readonly count?: number;
  readonly countClassName?: string;
  readonly label: string;
}) {
  return (
    <Link
      to={props.to}
      activeOptions={{ exact: props.exact ?? false, includeSearch: false }}
      className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent/50 hover:text-foreground data-[status=active]:bg-accent data-[status=active]:text-foreground"
    >
      {props.label}
      {props.count ? (
        <span
          className={cn(
            "rounded-full px-1.5 text-2xs font-semibold tabular-nums",
            props.countClassName ?? "bg-warning/20 text-warning-foreground",
          )}
        >
          {props.count}
        </span>
      ) : null}
    </Link>
  );
}

/** A page body: scrolls on its own under the header. */
function HomePageBody(props: { readonly children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4">{props.children}</div>
    </div>
  );
}

export function HomePullRequestsPage() {
  const gt = useGT();
  const home = useHome();
  const openPullRequest = useOpenHomePullRequest();
  const summary = openPullRequestsSummary({
    openCount: home.pullRequests.length,
    unsyncedCount: home.unsyncedPullRequests,
  });
  return (
    <HomePageBody>
      <HomePanel
        title={gt`Open pull requests`}
        count={home.pullRequests.length}
        coverage={home.threadCoverage}
        notes={THREAD_COVERAGE_NOTES}
        empty={
          summary.empty === "unconfirmed"
            ? gt`No confirmed open pull requests. Linked pull requests not synced yet, state unknown: ${home.unsyncedPullRequests}`
            : gt`No open pull requests are linked to a thread.`
        }
        footer={
          summary.footer
            ? gt`Linked pull requests not synced yet, state unknown: ${home.unsyncedPullRequests}`
            : null
        }
      >
        {home.pullRequests.map((item) => (
          <PullRequestRow
            key={item.key}
            item={item}
            onOpenThread={home.openThread}
            onOpenPullRequest={(event) => openPullRequest(event, item)}
          />
        ))}
      </HomePanel>
    </HomePageBody>
  );
}

export function HomeAutomationsPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const home = useHome();
  return (
    <HomePageBody>
      <HomePanel
        title={gt`Latest run of each scheduled task`}
        subtitle={gt`Dispatch status: whether each task's latest run started, not how the agent did.`}
        count={home.runs.length}
        coverage={home.taskCoverage}
        notes={TASK_COVERAGE_NOTES}
        empty={gt`No scheduled task has run yet.`}
      >
        {home.runs.map((item) => (
          <AutomationRow
            key={`${item.environmentId}:${item.taskId}`}
            item={item}
            environment={home.environmentLabel(item.environmentId)}
            nowMs={home.nowMs}
            onOpenThread={
              item.threadId === null
                ? null
                : () => home.openThread(item.environmentId, item.threadId as ThreadId)
            }
            onOpenTask={() =>
              void navigate({
                to: "/settings/scheduled-tasks",
                search: { environmentId: item.environmentId, taskId: item.taskId },
              })
            }
          />
        ))}
      </HomePanel>
    </HomePageBody>
  );
}

function HomePanel(props: {
  readonly title: string;
  readonly subtitle?: string;
  readonly count: number;
  readonly coverage: FeedCoverage;
  readonly notes: CoverageNotes;
  readonly empty: string;
  readonly footer?: string | null;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { coverage } = props;
  // Only a panel that heard from every environment may say there is nothing.
  const emptyText =
    coverage.kind === "complete"
      ? props.empty
      : coverage.kind === "loading"
        ? gt`Loading`
        : coverage.kind === "unavailable"
          ? gt`Not available: no environment has sent this yet.`
          : gt`Nothing here from the environments that answered.`;
  const notes = coverageNotes(coverage, props.notes);
  return (
    <section
      className={`rounded-lg border bg-card ${props.className ?? ""}`}
      aria-busy={coverage.kind === "loading"}
    >
      <header className="border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">{props.title}</h2>
          <span className="text-xs text-muted-foreground">
            {coverage.kind === "complete" || props.count > 0 ? props.count : "–"}
          </span>
        </div>
        {props.subtitle ? <p className="text-xs text-muted-foreground">{props.subtitle}</p> : null}
      </header>
      {notes.length > 0 ? (
        <div role="status" className="border-b px-3 py-1.5 text-xs text-warning-foreground">
          {notes.map((note) => (
            <p key={note.kind}>{messages(note.text)}</p>
          ))}
        </div>
      ) : null}
      {props.count === 0 ? (
        <p className="px-3 py-4 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="divide-y">{props.children}</ul>
      )}
      {props.footer ? (
        <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">{props.footer}</p>
      ) : null}
    </section>
  );
}

/** What a partial feed is missing, one line per kind of gap. */
export function coverageNotes(coverage: FeedCoverage, notes: CoverageNotes) {
  return coverage.kind === "partial"
    ? (["loading", "stale", "unavailable"] as const).flatMap((kind) =>
        coverage[kind].length > 0 ? [{ kind, text: notes[kind](coverage[kind].join(", ")) }] : [],
      )
    : [];
}

/**
 * Opens a pull request the way a PR link in a thread does (`pullRequestLinkPanelTarget`, the
 * opener's own resolver), scoped to the linked thread's environment and project so the pull
 * requests page selects it. Modified clicks, or the in-app setting off, open it in the browser.
 */
function useOpenHomePullRequest() {
  const navigate = useNavigate();
  const messages = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const openInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const openLink = useOpenLink(undefined);
  return (event: MouseEvent<HTMLElement>, item: OpenPullRequestItem) => {
    if (event.button > 1) return;
    event.preventDefault();
    const external =
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1;
    if (openInApp && !external) {
      const thread = item.threads[0];
      const resolve = (scoped: boolean) =>
        pullRequestLinkPanelTarget({
          url: item.url,
          environmentId: scoped ? thread?.environmentId : undefined,
          projectId: scoped ? thread?.projectId : undefined,
          primaryEnvironmentId,
          lendHostProject: false,
        });
      // The linked thread's project first; then any environment with a matching project.
      const target = (thread ? resolve(true) : null) ?? resolve(false);
      if (target !== null) {
        void navigate({
          to: "/pull-requests",
          search: {
            involvement: "all",
            state: "all",
            repository: target.repository,
            number: target.number,
            ...(target.host === undefined ? {} : { selectedHost: target.host }),
            selectedProjectId: target.project.id,
            selectedEnvironmentId: target.project.environmentId,
          },
        });
        return;
      }
    }
    void openLink(item.url, { event }).catch((error: unknown) => {
      console.error(error);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: messages(msg("Unable to open pull request link")),
        }),
      );
    });
  };
}

function PullRequestRow(props: {
  readonly item: OpenPullRequestItem;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
  readonly onOpenPullRequest: (event: MouseEvent<HTMLElement>) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { item } = props;
  const firstThread = item.threads[0];
  return (
    <li className="flex items-center gap-2 px-3 py-2 text-sm">
      <Badge variant={PR_VARIANT[item.attention]} size="sm">
        {messages(PR_LABEL[item.attention])}
      </Badge>
      {/* A real link, so middle and modified clicks reach the opener (auxclick) like a PR link. */}
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className="min-w-0 flex-1 cursor-pointer truncate text-left hover:underline"
        onClick={props.onOpenPullRequest}
        onAuxClick={props.onOpenPullRequest}
      >
        {item.isDraft ? `${gt({ context: "pull request filter" })`Draft`} · ` : ""}
        {item.title}
      </a>
      <span className="shrink-0 text-xs text-muted-foreground">
        {item.repository.split("/").pop()}#{item.number}
      </span>
      {firstThread ? (
        <button
          type="button"
          className="shrink-0 cursor-pointer text-xs text-muted-foreground hover:text-foreground"
          onClick={() => props.onOpenThread(firstThread.environmentId, firstThread.threadId)}
        >
          <T>Thread</T>
          {item.threads.length > 1 ? ` +${item.threads.length - 1}` : ""}
        </button>
      ) : null}
    </li>
  );
}

function AutomationRow(props: {
  readonly item: AutomationRunItem;
  readonly environment: string | null;
  readonly nowMs: number;
  readonly onOpenThread: (() => void) | null;
  readonly onOpenTask: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { item } = props;
  const detail = item.blockedReason ?? item.error;
  return (
    <li className="flex items-center gap-2 px-3 py-2 text-sm">
      <Badge variant={RUN_VARIANT[item.badge]} size="sm">
        {messages(RUN_LABEL[item.badge])}
      </Badge>
      <button
        type="button"
        className="min-w-0 flex-1 cursor-pointer truncate text-left hover:underline"
        onClick={props.onOpenThread ?? props.onOpenTask}
      >
        {item.title}
        {item.enabled ? "" : ` (${gt`Paused`})`}
      </button>
      {detail ? (
        <SharedTooltipTrigger
          render={
            <span
              className={`max-w-48 shrink truncate text-xs ${item.blockedReason ? "text-warning-foreground" : "text-destructive"}`}
            />
          }
          label={detail}
        >
          {detail}
        </SharedTooltipTrigger>
      ) : null}
      {props.environment ? (
        <span className="shrink-0 text-xs text-muted-foreground">{props.environment}</span>
      ) : null}
      <button
        type="button"
        className="w-16 shrink-0 cursor-pointer text-right text-xs text-muted-foreground hover:text-foreground"
        onClick={props.onOpenTask}
      >
        {formatAgo(item.lastRunAt, props.nowMs)}
      </button>
    </li>
  );
}
