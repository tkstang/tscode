// Custom (tkstang/captains-list, tkstang/metas-view): the list's thread row on one line, for the
// views that list threads outside the usual sections.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { applySidebarCalm } from "@t3tools/client-runtime/thread-row-calm";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ComponentProps } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useSidebarCalmStore } from "./calm/sidebarCalmStore";
import { resolveSidebarRowLayout } from "./sidebarRowLayout";
import { SidebarThreadRow } from "./SidebarThreadRow";
import { useSuperpins } from "./superpin/superpinStore";

export type RowProps = ComponentProps<typeof SidebarThreadRow>;

const EMPTY_PROVIDER_ENTRIES: RowProps["providerEntryByInstanceId"] = new Map();
const noop = () => {};

/** What the sidebar hands to a view that lists rows of its own. */
export interface CompactRowContext {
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

export function CompactThreadRow({
  thread,
  context,
  ...extra
}: {
  readonly thread: EnvironmentThreadShell;
  readonly context: CompactRowContext;
} & Pick<RowProps, "leading" | "titleNote" | "threadLine" | "nestedRows">) {
  const { actions } = context;
  const superpins = useSuperpins((state) => state.keys);
  const storedLayout = useClientSettings((settings) => settings.sidebarRowLayout);
  const calm = useSidebarCalmStore();
  // One line each, whatever the list shows.
  const mode = calm.mode === "zen" ? "zen" : "calm";
  const layout = applySidebarCalm(resolveSidebarRowLayout(storedLayout), { ...calm, mode });
  const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const project = `${thread.environmentId}:${thread.projectId}`;
  const configLoaded = context.serverConfigs.has(thread.environmentId);
  const settled = thread.settledOverride === "settled";
  const snoozed = !settled && effectiveSnoozed(thread, { now: context.now });
  const isActive = context.routeRowThreadKey === threadKey;
  return (
    <SidebarThreadRow
      {...actions}
      {...extra}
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
      wokeAt={threadWokeAt(thread, { now: context.now })}
      isActive={isActive}
      revealRef={isActive ? context.revealRef : undefined}
      isRouteThread={context.routeThreadKey === threadKey}
      environmentLabel={context.environmentLabelById.get(thread.environmentId) ?? null}
      environmentMachine={context.environmentMachineById.get(thread.environmentId) ?? "server"}
      project={context.projectByKey.get(project) ?? null}
      projectIconFallbacks={context.projectIconFallbacksByKey.get(project)}
      projectDisplayName={context.projectDisplayNameByKey.get(project) ?? null}
      providerEntryByInstanceId={
        context.providerEntriesByEnvironment.get(thread.environmentId) ?? EMPTY_PROVIDER_ENTRIES
      }
      onThreadClick={(_event: unknown, threadRef: ScopedThreadRef) =>
        actions.onThreadActivate(threadRef)
      }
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
}
