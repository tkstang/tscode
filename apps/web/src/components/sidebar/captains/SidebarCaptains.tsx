/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/captains-list): the sidebar's list of captains, each with its latest reply and
// the threads that reply links to. See fork/features/captains-list.md.
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { applySidebarCalm } from "@t3tools/client-runtime/thread-row-calm";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { isEditableFocused } from "~/lib/editableFocus";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { useUiStateStore } from "~/uiStateStore";
import { EnvironmentMachineIcon } from "../../EnvironmentMachineIcon";
import { homeKeysAllowed } from "../../home/homeKeys";
import { useLatestThreadReply } from "../../home/latestThreadReply";
import { threadsMentioned } from "../../home/overviewSend.logic";
import { resolveThreadLastVisitedAt, UNREAD_TITLE_CLASS_NAME } from "../../Sidebar.logic";
import { InlineButton } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { resolveSidebarRowWait } from "../answer/sidebarAnswer.logic";
import { useSidebarAnswerOpen } from "../answer/sidebarAnswerStore";
import { readWatermark, resolveReadToggle } from "../calm/rowRead";
import { SidebarRowMark } from "../calm/SidebarRowMark";
import { useSidebarCalmStore } from "../calm/sidebarCalmStore";
import { resolveSidebarRowLayout } from "../sidebarRowLayout";
import { resolveSidebarThreadStatus, SidebarThreadRow, TopStatusIcon } from "../SidebarThreadRow";
import { resolveSpaceMemberships } from "../spaces/sidebarSpaces.logic";
import { registerCommands } from "~/shortcuts/dispatcher";
import { useSuperpins } from "../superpin/superpinStore";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { NEUTRAL_SPACE_COLOR } from "../spaces/spaceDots.logic";
import { captainName, replyPreview } from "./captains.logic";
import { closeCaptains } from "./captainsStore";
import { HatIcon } from "./CaptainsHat";

type RowProps = ComponentProps<typeof SidebarThreadRow>;

const EMPTY_PROVIDER_ENTRIES: RowProps["providerEntryByInstanceId"] = new Map();
const noop = () => {};

interface SharedProps {
  /** Every loaded thread, for the links in a reply. */
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  /** Those that wait on the user in any Space, as in Needs you. */
  readonly waitingThreads: ReadonlyArray<EnvironmentThreadShell>;
  /** The list's clock for snoozes and wakes. */
  readonly now: string;
  readonly routeRowThreadKey: string | null;
  readonly routeThreadKey: string | null;
  readonly revealRef: RowProps["revealRef"];
  readonly serverConfigs: ReadonlySet<EnvironmentId>;
  readonly projectByKey: ReadonlyMap<string, NonNullable<RowProps["project"]>>;
  readonly projectIconFallbacksByKey: ReadonlyMap<
    string,
    NonNullable<RowProps["projectIconFallbacks"]>
  >;
  readonly projectDisplayNameByKey: ReadonlyMap<string, string>;
  readonly environmentLabelById: ReadonlyMap<string, string>;
  readonly environmentMachineById: ReadonlyMap<string, RowProps["environmentMachine"]>;
  readonly providerEntriesByEnvironment: ReadonlyMap<string, RowProps["providerEntryByInstanceId"]>;
  /** The list's own row handlers. */
  readonly actions: Pick<
    RowProps,
    | "readOpensPullRequestsInRightPanel"
    | "timestampFormat"
    | "onThreadActivate"
    | "onContextMenu"
    | "onSettle"
    | "onUnsettle"
    | "onSnooze"
    | "onUnsnooze"
    | "onUnpin"
    | "onAcknowledgeWoke"
    | "onMarkUnread"
    | "onFileDropThreads"
  >;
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

  // Through the dispatcher, which hears a key before the open chat does: there Escape stops the run.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape leaves the view from anywhere in the sidebar, or with nothing focused after a click on empty space
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return false;
      const { target } = event;
      const inSidebar =
        target === document.body ||
        (target instanceof Element && target.closest("[data-app-sidebar]") !== null);
      if (!inSidebar || isEditableFocused(target)) return false;
      event.preventDefault();
      closeCaptains();
      return true;
    };
    return registerCommands({}, { when: homeKeysAllowed, onKeyDown });
  }, []);

  if (captains.length === 0) {
    return (
      <p role="status" className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground">
        No captains. A thread whose title starts with [Capt] lists here.
      </p>
    );
  }
  return (
    <ul
      aria-label="Captains"
      data-custom="sidebar-captains"
      className="flex flex-col divide-y divide-sidebar-border"
    >
      {captains.map((captain) => {
        const key = keyOf(captain);
        const space = ownSpaces[memberships.findIndex((includes) => includes(captain))];
        const expanded = toggled.get(key) === true;
        return (
          <Captain
            key={key}
            {...shared}
            thread={captain}
            color={space?.color ?? NEUTRAL_SPACE_COLOR}
            expanded={expanded}
            onToggle={() => setToggled((current) => new Map(current).set(key, !expanded))}
          />
        );
      })}
    </ul>
  );
}

function Captain({
  thread,
  color,
  expanded,
  onToggle,
  ...shared
}: SharedProps & {
  readonly thread: EnvironmentThreadShell;
  readonly color: string;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const { actions, revealRef } = shared;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const threadKey = scopedThreadKey(threadRef);
  const { query, reply } = useLatestThreadReply(threadRef);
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
    threadWokeAt(thread, { now: shared.now }),
    gt,
  );
  const mark = pendingSync
    ? { label: "Pending", icon: "connection" as const, className: "text-muted-foreground" }
    : topStatus;
  const canUseMark = canOperate && !pendingSync;
  const readToggle = canUseMark ? resolveReadToggle(thread, mark?.icon ?? null) : null;
  const name = captainName(thread.title);
  const isActive = shared.routeRowThreadKey === threadKey;
  const machineLabel = shared.environmentLabelById.get(thread.environmentId);
  const preview = reply
    ? replyPreview(reply.text)
    : query.error
      ? "Couldn’t load the latest reply."
      : query.isPending
        ? "Loading…"
        : "No finished reply yet.";

  return (
    <li className="py-1.5">
      <div
        data-sidebar-row={threadKey}
        // The open thread's row scrolls into view, or counts as seen when it was just clicked.
        ref={isActive ? (row) => (row ? revealRef?.(row, threadKey) : undefined) : undefined}
        className={cn(
          "flex items-start gap-2 rounded-md px-2 py-1",
          isActive && "bg-sidebar-row-active",
        )}
      >
        <HatIcon className="size-5 shrink-0" style={{ color }} />
        <div className="min-w-0 flex-1">
          <div className="flex h-5 items-center gap-1.5">
            <button
              type="button"
              aria-current={isActive ? "page" : undefined}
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
                  kind={shared.environmentMachineById.get(thread.environmentId) ?? "server"}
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
            onClick={onToggle}
            className="mt-0.5 flex w-full cursor-pointer items-start gap-1.5 rounded-sm text-start text-xs text-sidebar-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="sr-only">{`Threads in the latest report of ${name}.`}</span>
            <span className="line-clamp-2 min-w-0 flex-1" dir="auto">
              {preview}
            </span>
            <ChevronDownIcon
              aria-hidden
              className={cn("mt-px size-3.5 shrink-0", !expanded && "-rotate-90")}
            />
          </button>
        </div>
      </div>
      {!expanded ? null : reply ? (
        <>
          <p className="ps-9 pt-1 text-xs text-sidebar-muted-foreground">
            Latest report: <ReportTime at={reply.at} format={actions.timestampFormat} />
          </p>
          <LinkedThreads
            {...shared}
            captainKey={threadKey}
            environmentId={thread.environmentId}
            report={reply.text}
          />
        </>
      ) : query.error ? (
        <div className="ps-9 pt-1 text-xs">
          <InlineButton onClick={query.refresh}>Retry</InlineButton>
        </div>
      ) : null}
    </li>
  );
}

/** By the clock, not the list's: an idle list would call yesterday's report today's. */
function ReportTime(props: { readonly at: string; readonly format: RowProps["timestampFormat"] }) {
  const now = Date.parse(`${useNowMinute()}:00Z`);
  return <time dateTime={props.at}>{formatDayAwareTimestamp(props.at, props.format, now)}</time>;
}

/**
 * The threads a report links to: those that wait on the user first, then in its order. Nothing else
 * ties a thread to its captain.
 */
function LinkedThreads({
  captainKey,
  environmentId,
  report,
  ...shared
}: SharedProps & {
  readonly captainKey: string;
  readonly environmentId: EnvironmentId;
  readonly report: string;
}) {
  const { threads, actions } = shared;
  const superpins = useSuperpins((state) => state.keys);
  const storedLayout = useClientSettings((settings) => settings.sidebarRowLayout);
  const calm = useSidebarCalmStore();
  // One line each, whatever the list shows.
  const mode = calm.mode === "zen" ? "zen" : "calm";
  const layout = applySidebarCalm(resolveSidebarRowLayout(storedLayout), { ...calm, mode });
  const threadByKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const waitingKeys = new Set(shared.waitingThreads.map(keyOf));
  const waits = (ref: ScopedThreadRef) => Number(waitingKeys.has(scopedThreadKey(ref)));
  const linked = threadsMentioned(
    report,
    environmentId,
    threads.map((thread) => scopeThreadRef(thread.environmentId, thread.id)),
  )
    .filter(({ ref }) => scopedThreadKey(ref) !== captainKey)
    .toSorted((a, b) => waits(b.ref) - waits(a.ref));
  if (linked.length === 0) {
    return (
      <p className="ps-9 pt-1 text-xs text-sidebar-muted-foreground">
        No threads in the latest report
      </p>
    );
  }
  const openRow = (_event: unknown, threadRef: ScopedThreadRef) =>
    actions.onThreadActivate(threadRef);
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
        const project = `${thread.environmentId}:${thread.projectId}`;
        const configLoaded = shared.serverConfigs.has(thread.environmentId);
        const settled = thread.settledOverride === "settled";
        const snoozed = !settled && effectiveSnoozed(thread, { now: shared.now });
        const isActive = shared.routeRowThreadKey === threadKey;
        return (
          <SidebarThreadRow
            key={threadKey}
            {...actions}
            thread={thread}
            variant={settled || snoozed ? "slim" : "card"}
            variantAction={settled ? "unsettle" : snoozed ? "unsnooze" : "settle"}
            layout={layout}
            calmMode={mode}
            settlementSupported={configLoaded}
            snoozeSupported={configLoaded}
            pinningSupported={configLoaded}
            multiplePullRequestsSupported={configLoaded}
            isPinned={thread.pinnedAt != null || superpins.includes(threadKey)}
            superpinned={superpins.includes(threadKey)}
            snoozedUntil={snoozed ? (thread.snoozedUntil ?? null) : null}
            wokeAt={threadWokeAt(thread, { now: shared.now })}
            isActive={isActive}
            revealRef={isActive ? shared.revealRef : undefined}
            isRouteThread={shared.routeThreadKey === threadKey}
            environmentLabel={shared.environmentLabelById.get(thread.environmentId) ?? null}
            environmentMachine={shared.environmentMachineById.get(thread.environmentId) ?? "server"}
            project={shared.projectByKey.get(project) ?? null}
            projectIconFallbacks={shared.projectIconFallbacksByKey.get(project)}
            projectDisplayName={shared.projectDisplayNameByKey.get(project) ?? null}
            providerEntryByInstanceId={
              shared.providerEntriesByEnvironment.get(thread.environmentId) ??
              EMPTY_PROVIDER_ENTRIES
            }
            onThreadClick={openRow}
            // No drag, sweep, rename or jump keys here, as in search results.
            dropVerb={null}
            dragOverPinned={false}
            sweepAction={null}
            jumpLabel={null}
            isRenaming={false}
            renamingTitle=""
            onStartRename={noop}
            onRenameTitleChange={noop}
            onCommitRename={noop}
            onCancelRename={noop}
            onActionSweepStart={noop}
          />
        );
      })}
    </ul>
  );
}
