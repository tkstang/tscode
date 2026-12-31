/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/captains-list): the sidebar's list of captains, each with its latest reply and
// the threads that reply links to, or its team (tkstang/captain-team). See the maintainer page
// captains-list.md.
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useCaptainTeams } from "~/needsYou/captainTeams";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { useUiStateStore } from "~/uiStateStore";
import { RelativeTime } from "../../RelativeTime";
import { EnvironmentMachineIcon } from "../../EnvironmentMachineIcon";
import { useLatestThreadReply } from "../../home/latestThreadReply";
import { reportThreads } from "@tscode/shared/mobile-spaces/captainReport";
import {
  type CaptainTeam,
  groupCaptainAutomations,
  teamSections,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import {
  NEEDS_INPUT_INDIGO,
  resolveThreadLastVisitedAt,
  UNREAD_TITLE_CLASS_NAME,
} from "../../Sidebar.logic";
import { InlineButton } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { resolveSidebarRowWait } from "../answer/sidebarAnswer.logic";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { type CompactRowContext, CompactThreadRow } from "../CompactThreadRow";
import { useSidebarAnswerOpen } from "../answer/sidebarAnswerStore";
import { readWatermark, resolveReadToggle } from "../calm/rowRead";
import { SidebarRowMark } from "../calm/SidebarRowMark";
import { resolveSidebarThreadStatus, TopStatusIcon } from "../SidebarThreadRow";
import { resolveSpaceMemberships } from "../spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { NEUTRAL_SPACE_COLOR } from "../spaces/spaceDots.logic";
import { captainName, replyPreview } from "./captains.logic";
// custom: thread icon overrides (tkstang/thread-icons)
import { ThreadIcon } from "../../threadIcons/ThreadIcon";
import { HatIcon } from "./CaptainsHat";
import {
  automationLine,
  CaptainAutomations,
  setCaptainSectionsOpen,
  type Schedules,
  useCaptainAutomations,
} from "./CaptainAutomations";
import { TeamThreads, useFindingFolds } from "./TeamThreads";
import type { useSidebarTeams } from "./useSidebarTeams";

interface SharedProps {
  /** Every loaded thread, for the links in a reply. */
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  /** Those that wait on the user in any Space, as in Needs you. */
  readonly waitingThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly context: CompactRowContext;
  /** Custom (tkstang/captain-team): the teams Switchboard keeps, and every thread that waits or works. */
  readonly teams: Pick<ReturnType<typeof useSidebarTeams>, "teams" | "places">;
  readonly teamThreads: Pick<Parameters<typeof teamSections>[0], "waiting" | "working">;
}

const keyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function SidebarCaptains({
  captains,
  scopeGroups,
  ...shared
}: SharedProps & {
  readonly captains: ReadonlyArray<EnvironmentThreadShell>;
  readonly scopeGroups: ReadonlyArray<SidebarProjectSnapshot>;
}) {
  // The first captain when the view opened, so a new order never folds what is being read.
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(captains.slice(0, 1).map((captain) => [keyOf(captain), true])),
  );
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  // A temporary Space only shows threads that stay in their own, so it never colors a hat.
  const ownSpaces = spaces.filter((space) => !space.temporary);
  const memberships = resolveSpaceMemberships(spaces, scopeGroups);
  const staleSince = useCaptainTeams((state) => state.staleSince);
  const available = useCaptainTeams((state) => state.available);

  const automations = useCaptainAutomations(captains.map(keyOf), shared.teams.teams);

  if (captains.length === 0) {
    return (
      <p role="status" className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground">
        {available
          ? "No captains. Right-click a thread and choose Organize, Promote to captain."
          : "No captains. Start a title with [Capt] or [Captain] to list it here."}
      </p>
    );
  }
  const threadByKey = new Map(shared.threads.map((thread) => [keyOf(thread), thread]));
  const list = (
    <ul
      aria-label="Captains"
      data-custom="sidebar-captains"
      className="flex flex-col divide-y divide-sidebar-border"
    >
      {captains.map((captain) => {
        const key = keyOf(captain);
        const space = ownSpaces[memberships.findIndex((includes) => includes(captain))];
        const expanded = toggled.get(key) === true;
        const team = shared.teams.teams.find((candidate) => candidate.captain === key);
        const tasks = automations.byCaptain.get(key) ?? [];
        const props = {
          ...shared,
          thread: captain,
          threadByKey,
          schedules: {
            captain: key,
            now: automations.now,
            ...groupCaptainAutomations(tasks, threadByKey, automations.unavailable),
          },
          color: space?.color ?? NEUTRAL_SPACE_COLOR,
          expanded,
          onToggle: (all: boolean) => {
            if (all) setCaptainSectionsOpen(key, !expanded);
            setToggled((current) => new Map(current).set(key, !expanded));
          },
        };
        return team && (team.mates.length || team.rest) ? (
          <TeamCaptain key={key} {...props} team={team} />
        ) : (
          <ReportingCaptain key={key} {...props} />
        );
      })}
    </ul>
  );
  if (staleSince === null && automations.unavailable.size === 0) return list;
  return (
    <>
      {automations.unavailable.size > 0 && (
        <p role="status" className="px-2 pt-1.5 text-xs text-sidebar-muted-foreground">
          Couldn’t load automations from{" "}
          {[...automations.unavailable]
            .map((id) => shared.context.environmentLabelById.get(id) ?? "a machine")
            .join(", ")}
          .
        </p>
      )}
      {staleSince !== null && (
        <p role="status" className="px-2 pt-1.5 text-xs text-sidebar-muted-foreground">
          Switchboard isn’t answering. Crews from{" "}
          <ReportTime
            at={new Date(staleSince).toISOString()}
            format={shared.context.actions.timestampFormat}
          />
        </p>
      )}
      {list}
    </>
  );
}

interface CaptainProps extends SharedProps {
  readonly schedules: Schedules;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly thread: EnvironmentThreadShell;
  readonly color: string;
  readonly expanded: boolean;
  readonly onToggle: (all: boolean) => void;
}

/** Without a team: its latest reply, and the threads that links to. */
function ReportingCaptain(props: CaptainProps) {
  const { thread } = props;
  const { query, reply } = useLatestThreadReply(scopeThreadRef(thread.environmentId, thread.id));
  const linked =
    props.expanded && reply
      ? reportThreads(
          reply.text,
          thread.environmentId,
          keyOf(thread),
          props.threads.map((item) => scopeThreadRef(item.environmentId, item.id)),
          new Set(props.waitingThreads.map(keyOf)),
        )
      : [];
  const preview = reply
    ? replyPreview(reply.text)
    : query.error
      ? "Couldn’t load the latest reply."
      : query.isPending
        ? "Loading…"
        : "No finished reply yet.";
  return (
    <Captain {...props} summary={preview} summaryLabel="Threads in the latest report of">
      {reply ? (
        <>
          <p className="ps-9 pt-1 text-xs text-sidebar-muted-foreground">
            Latest report:{" "}
            <ReportTime at={reply.at} format={props.context.actions.timestampFormat} />
          </p>
          <LinkedThreads {...props} linked={linked} />
        </>
      ) : query.error ? (
        <div className="ps-9 pt-1 text-xs">
          <InlineButton onClick={query.refresh}>Retry</InlineButton>
        </div>
      ) : null}
      <div className="ms-4 mt-1 border-s border-sidebar-border ps-1 empty:hidden">
        <CaptainAutomations
          {...props}
          listed={new Set(linked.map((item) => scopedThreadKey(item.ref)))}
        />
      </div>
    </Captain>
  );
}

function TeamCaptain({
  team,
  ...props
}: CaptainProps & {
  readonly team: CaptainTeam;
}) {
  const items = team.report?.items ?? [];
  const findings = useFindingFolds(items);
  const sections = teamSections({
    now: props.context.now,
    ...props.teamThreads,
    team,
    threadByKey: props.threadByKey,
    places: props.teams.places,
  });
  const mates = team.mates.length === 1 ? "1 mate" : `${team.mates.length} mates`;
  const others = sections.others === 1 ? "1 other" : `${sections.others} others`;
  return (
    <Captain
      {...props}
      onToggle={(all) => {
        if (all) findings.setOpen(items, !props.expanded);
        props.onToggle(all);
      }}
      summary={
        <>
          {team.rest ? `${mates} and ${others}` : mates}
          {team.report && (
            <span className="mt-0.5 -me-5 block @max-[14rem]:text-2xs">
              First mate <span className="sr-only">reported </span>
              <RelativeTime timestamp={team.report.at} /> ·{" "}
              <span className="whitespace-nowrap">{sections.newCount} new</span>
            </span>
          )}
        </>
      }
      summaryLabel="The crew of"
      waitingCount={sections.waitingCount}
    >
      <TeamThreads
        findings={findings}
        schedules={props.schedules}
        sections={sections}
        threadByKey={props.threadByKey}
        context={props.context}
      />
    </Captain>
  );
}

function Captain({
  schedules,
  thread,
  color,
  expanded,
  onToggle,
  context,
  summary,
  summaryLabel,
  waitingCount,
  children,
}: CaptainProps & {
  readonly summary: ReactNode;
  /** What unfolds, before the captain's name. */
  readonly summaryLabel: string;
  /** How many threads of its team wait on the user. */
  readonly waitingCount?: number;
  /** What unfolding shows. */
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const { actions, revealRef } = context;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const threadKey = scopedThreadKey(threadRef);
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[threadKey]);
  const pendingSync = useAtomValue(
    threadEnvironment.pendingSyncAtom(thread.environmentId),
    (threads) => threads.has(thread.id),
  );
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const answerOpen = useSidebarAnswerOpen(threadKey);
  const { status, topStatus } = resolveSidebarThreadStatus(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
    threadWokeAt(thread, { now: context.now }),
    gt,
  );
  const mark = pendingSync
    ? { label: "Pending", icon: "connection" as const, className: "text-muted-foreground" }
    : topStatus;
  const canUseMark = canOperate && !pendingSync;
  const readToggle = canUseMark ? resolveReadToggle(thread, mark?.icon ?? null) : null;
  const name = captainName(thread.title);
  const isActive = context.routeRowThreadKey === threadKey;
  const machineLabel = context.environmentLabelById.get(thread.environmentId);

  return (
    <li className="@container py-1.5">
      <div
        onContextMenu={(event) => {
          event.preventDefault();
          actions.onContextMenu(
            threadRef,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        data-sidebar-row={threadKey}
        // The open thread's row scrolls into view, or counts as seen when it was just clicked.
        ref={isActive ? (row) => (row ? revealRef?.(row, threadKey) : undefined) : undefined}
        className={cn(
          "flex items-start gap-2 rounded-md px-2 py-1",
          isActive && "bg-sidebar-row-active",
        )}
      >
        <ThreadIcon threadKey={threadKey} className="size-5 shrink-0">
          <HatIcon className="size-5 shrink-0" style={{ color }} />
        </ThreadIcon>
        <div className="min-w-0 flex-1">
          <div className="flex h-5 items-center gap-1.5">
            <button
              type="button"
              aria-current={isActive ? "page" : undefined}
              onKeyDown={openContextMenuFromKeyboard}
              onClick={() => actions.onThreadActivate(threadRef)}
              dir={textDirection(name)}
              className={cn(
                "min-w-0 flex-1 cursor-pointer truncate rounded-sm text-start text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                topStatus?.icon === "done"
                  ? UNREAD_TITLE_CLASS_NAME
                  : "font-medium text-sidebar-foreground",
              )}
            >
              {name}
            </button>
            {waitingCount ? (
              <span className={cn("shrink-0 text-xs whitespace-nowrap", NEEDS_INPUT_INDIGO.text)}>
                {waitingCount}
                {/* The narrowest sidebar keeps the room for the name. */}
                <span className="@max-[14rem]:sr-only">
                  {waitingCount === 1 ? " needs you" : " need you"}
                </span>
              </span>
            ) : null}
            {machineLabel === undefined ? null : (
              <SharedTooltipTrigger
                render={
                  <span role="img" aria-label={machineLabel} className="inline-flex shrink-0" />
                }
                side="top"
                label={machineLabel}
              >
                <EnvironmentMachineIcon
                  aria-hidden
                  kind={context.environmentMachineById.get(thread.environmentId) ?? "server"}
                  className="size-3.5 text-icon-muted"
                />
              </SharedTooltipTrigger>
            )}
            <SidebarRowMark
              status={mark}
              onToggleRead={
                readToggle === null
                  ? null
                  : () =>
                      readToggle === "read"
                        ? actions.onAcknowledgeWoke(threadRef, readWatermark(thread))
                        : actions.onMarkUnread?.(threadRef)
              }
              wait={canUseMark ? resolveSidebarRowWait(thread, status) : null}
              threadRef={threadRef}
              answerOpen={answerOpen}
              onOpenThread={actions.onThreadActivate}
            >
              {mark ? <TopStatusIcon icon={mark.icon} /> : null}
            </SidebarRowMark>
          </div>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={(event) => onToggle(event.shiftKey)}
            className="mt-0.5 flex w-full cursor-pointer items-start gap-1.5 rounded-sm text-start text-xs text-sidebar-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="sr-only">{`${summaryLabel} ${name}.`}</span>
            <span
              className={cn("min-w-0 flex-1", waitingCount === undefined && "line-clamp-2")}
              dir="auto"
            >
              {summary}
            </span>
            <ChevronDownIcon
              aria-hidden
              className={cn("mt-px size-3.5 shrink-0", !expanded && "-rotate-90")}
            />
          </button>
          {expanded && automationLine(schedules, threadKey)}
        </div>
      </div>
      {expanded ? children : null}
    </li>
  );
}

/** By the clock, not the list's: an idle list would call yesterday's report today's. */
function ReportTime(props: {
  readonly at: string;
  readonly format: CompactRowContext["actions"]["timestampFormat"];
}) {
  const now = Date.parse(`${useNowMinute()}:00Z`);
  return <time dateTime={props.at}>{formatDayAwareTimestamp(props.at, props.format, now)}</time>;
}

function LinkedThreads({
  linked,
  context,
  threadByKey,
  schedules,
}: CaptainProps & { readonly linked: ReturnType<typeof reportThreads> }) {
  const { actions } = context;
  if (linked.length === 0) {
    return (
      <p className="ps-9 pt-1 text-xs text-sidebar-muted-foreground">
        No threads in the latest report
      </p>
    );
  }
  return (
    <ul
      aria-label="Threads in the latest report"
      className="ms-4 mt-1 flex flex-col gap-px border-s border-sidebar-border ps-1"
    >
      {linked.map(({ ref, label }) => {
        const threadKey = scopedThreadKey(ref);
        const thread = threadByKey.get(threadKey);
        if (thread === undefined || thread.archivedAt !== null) {
          return (
            <li key={threadKey} className="list-none">
              <button
                type="button"
                data-sidebar-row={threadKey}
                onClick={() => actions.onThreadActivate(ref)}
                dir={textDirection(label)}
                className="flex h-9 w-full cursor-pointer items-center rounded-md px-2 text-start text-sm text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="min-w-0 truncate">{label || thread?.title || "Thread"}</span>
              </button>
            </li>
          );
        }
        return (
          <CompactThreadRow
            key={threadKey}
            thread={thread}
            context={context}
            threadLine={automationLine(schedules, threadKey)}
          />
        );
      })}
    </ul>
  );
}
