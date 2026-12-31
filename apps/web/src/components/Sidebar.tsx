/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { type M, msg, T, useGT, useMessages, plural, part } from "gt-react";
import { useSearchQueryHistoryStore } from "../searchQueryHistoryStore";
import { attachSidebarTree } from "../lib/sidebarTree";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag as moveThreadContextDragGhost,
} from "./chat/threadContextDrag";
import { discardComposerDraft } from "../lib/discardComposerDraft";
// custom: thread icon overrides (tkstang/thread-icons)
import { openThreadIcon } from "./threadIcons/dialog";
// custom: bulk snooze actions (tkstang/snooze-all)
import { bulkSnoozeMenu, threadSnoozeMenu } from "~/components/sidebar/bulk/BulkSnoozeItems";
import { requestCustomSnooze } from "./customSnoozeDialogStore";
import { customSnoozeNeedsSeparator, isLastCustomSnooze } from "./lastCustomSnooze";
import { useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import {
  DndContext,
  useSensor,
  useSensors,
  type AutoScrollOptions,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { restrictToFirstScrollableAncestor, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  canSnooze,
  effectiveSnoozed,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  asLaunchingThread,
  createInboxReturnTracker,
  inboxActiveOrder,
  isThreadWorking,
} from "@t3tools/client-runtime/state/thread-inbox";
import {
  createMemoizedSettledThreadSorter,
  deriveThreadListShelves,
  filterVisibleThreadListThreads,
  isThreadAwaitingUser,
  partitionThreadList,
  PROJECT_FOLDER_PREVIEW_COUNT,
  resolveOlderSettledScopes,
  canLeadThreadList,
  searchThreadList,
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
} from "@t3tools/client-runtime/state/thread-list";
import { activeSortKeys, sortSettledThreads } from "@t3tools/client-runtime/state/thread-sort";
import {
  adjacentGroupMembers,
  pinnedThreadsByGroup,
  threadGroupDestinations,
  threadGroupPinTargets,
} from "@t3tools/client-runtime/state/thread-groups";
import {
  filterSearchableThreads,
  groupProjectIdsByEnvironment,
  leadFor,
  nextShownOrder,
  threadSearchMatchKey,
  threadSearchSubject,
  type ShownOrder,
} from "@t3tools/client-runtime/state/thread-search";
import { foldSearchQuery, rankMessageMatches } from "@t3tools/shared/paletteSearch";
import { findForMessageMatch, openThreadFindOnQuery } from "./chat/threadFindStore";
import {
  threadRuntimeCanArchive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  parseScopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import { resolveListedAncestorThreadRef } from "@t3tools/client-runtime/state/threads";

import { ChevronDownIcon, ListFilterIcon, PlusIcon, XIcon } from "lucide-react";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import { type AnyRouter, type HistoryState, useMatches, useRouter } from "@tanstack/react-router";

import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { isElectron } from "../env";
import { groupIconColor } from "../projectIconColors";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  threadJumpCommandForIndex,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "../keybindings";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { isMacPlatform } from "~/lib/utils";
import { readLocalApi } from "../localApi";
import { configuredHostedAppUrl } from "../hostedPairing";
import { useSidebarPendingFileDropStore } from "../sidebarPendingFileDropStore";
import { SidebarFolderDrop } from "./sidebar/SidebarFolderDrop";
import {
  pickableProjectGroups,
  projectDisplayNamesByKey,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  buildSidebarProjectPickerEntries,
  projectGroupsSpanEnvironments,
  resolveSidebarProjectScope,
  filterSidebarProjectScopeKeysByEnvironment,
  resolveSidebarProjectScopeKey,
  getSidebarProjectSettingsKey,
  type SidebarProjectSnapshot,
} from "../sidebarProjectGrouping";
import { resolveProjectExpanded, useUiStateStore } from "../uiStateStore";
import {
  getThreadKeysToDeselectAfterDelete,
  useThreadSelectionStore,
} from "../threadSelectionStore";
import {
  canTurnThreadIntoProject,
  useMarkThreadVisited,
  useThreadActions,
} from "../hooks/useThreadActions";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useProjectPin } from "../hooks/useProjectGroupUpdate";
import { sidebarProjectNamesOf, useSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { registerAdvanceToNextThread } from "../advanceToNextThread";
import { registerSettleAndAdvance, registerSnoozeAndAdvance } from "../settleAndAdvance";
import { resolveThreadActionProjectRef, startNewThreadFromContext } from "../lib/chatThreadActions";
import { readNewThreadProjectRef } from "../lib/newThreadProject";
import { useClientSettings } from "../hooks/useSettings";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  useEnvironmentIdentities,
  useConnectedEnvironmentIds,
  useEnvironmentMachines,
  usePrimaryEnvironmentId,
} from "../state/environments";
import {
  readThreadShell,
  useAllEnvironmentProjectSnapshotsReady,
  useDelegatedUnderParent,
  useProjects,
  useServerConfigEnvironmentIds,
  useQuietThreadShells,
  readEnvironmentThreadGroupsEnabled,
} from "../state/entities";
import { usePagePanelRef } from "../state/pagePanel";
import { environmentPresentations } from "../state/presentation";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentProjects, projectIconFallbacksByKeyAtom } from "../state/projects";
import { threadEnvironment } from "../state/threads";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../state/olderSettledShelf";
import { useThreadSearch } from "../state/queries";
import { threadTriagePermitted, useOrchestrationCommand } from "../state/use-orchestration-command";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
} from "../state/session";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { canShareWithGuestAtom } from "./chat/guestShareAvailability";
import { openGuestShareDialog } from "./chat/guestShareDialogState";
import { threadCanStartHandoff } from "@t3tools/client-runtime/state/peerLinks";
import { canMoveThreadWorkspace, openThreadWorkspaceDialog } from "../state/threadWorkspace";
import { openThreadHandoffDialog, readCanMoveThreads } from "../state/threadHandoff";
import {
  buildThreadRouteParams,
  resolveActiveThreadRouteRef,
  resolveThreadRouteTarget,
} from "../threadRoutes";
import type { SidebarThreadSummary } from "../types";
import { resolveSidebarRowLayout } from "./sidebar/sidebarRowLayout";
import { applySidebarCalm } from "@t3tools/client-runtime/thread-row-calm";
import { useSidebarCalmStore } from "./sidebar/calm/sidebarCalmStore";
import { cn } from "~/lib/utils";
import {
  buildDraftActionMenuItems,
  buildGroupMenuItems,
  buildSidebarThreadMenuItems,
  canMarkLatestRunUnread,
  joinMenuGroups,
  submenuOrSingle,
  isThreadTriageAction,
  threadActionRequiresOperate,
} from "./threadActionMenu.logic";
import { closeThreadPopout, isThreadPoppedOut, threadPopoutsSupported } from "../threadPopoutStore";
import { popOutThread } from "../threadPopoutActions";
import {
  applySidebarThreadDrop,
  groupSidebarThreadsByProject,
  sidebarFolderExpansionKeys,
  buildBulkTitleRegenerationContextMenuItem,
  buildBulkUnpinContextMenuItem,
  deleteSelectedThreadEntries,
  isSidebarNestedLinkClick,
  isTrailingDoubleClick,
  orderItemsByPreferredIds,
  planSidebarGroupMove,
  standInGroupLeadKeys,
  planSidebarThreadDrop,
  resolveAdjacentThreadId,
  resolveSidebarSweepKeys,
  resolveSidebarDropTarget,
  resolveSidebarDropVerb,
  resolveSidebarReorderableThreadKeys,
  shouldCreateNewThreadInCurrentProject,
  resolveScopedNewThreadProjectRef,
  shouldNavigateAfterThreadPark,
  sidebarListItemId,
  sidebarThreadKeyAtY,
  useSnoozeWakeClock,
  threadShortcutContext,
  useThreadJumpHintsVisible,
  type SidebarListItem,
  type SidebarSection,
} from "./Sidebar.logic";
import {
  createSidebarCollisionDetection,
  createSidebarSortingStrategy,
  restrictBelowSidebarLabel,
  restrictCarriedRowsToScrollContent,
} from "./Sidebar.drag";
import { SidebarPointerSensor } from "./Sidebar.pointer";
import { createSidebarListMotion } from "./Sidebar.motion";
import { createSidebarShiftGuard } from "./Sidebar.shiftGuard";
import { pickSnoozePreset, resolveSnoozePresets, type SnoozePreset } from "./Sidebar.snooze";
import { deriveProviderEntriesByEnvironment } from "../providerInstances";
import { useStableCallback } from "../hooks/useStableCallback";
import {
  resolveSidebarRouteReveal,
  type SidebarRouteReveal,
  useActiveRowReveal,
} from "./sidebar/routeReveal";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { titleRegenerationToast } from "./threadTitleRegenerationToast";
import { copyThreadReference } from "../lib/copyThreadReference";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import { blockConfirmationShortcut, isInsideKeybindingCapture } from "../shortcuts/dispatcher";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarContent, SidebarGroup, useSidebarMobile } from "./ui/sidebar";
import {
  joinableGroups,
  openThreadGroupDialog,
  ungrouped,
  useSetThreadGroups,
} from "./ThreadGroupDialog";
import {
  outlineGroupId,
  outlineSection,
  SidebarThreadGroup,
  useSidebarOutlines,
} from "./sidebar/SidebarThreadGroup";
import { SidebarChromeFooter, SidebarChromeHeader } from "./sidebar/SidebarChrome";
import { isSidebarUtilityPage } from "./sidebar/mainAppLocation";
import { onNavigationBlocked } from "../lib/navigationBlockers";
import { restoreFocusOnThreadReenter } from "../lib/terminalFocus";
import { SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";
// custom: Spaces + automation filter (tkstang/spaces-poc)
import { projectSpaceActions, threadSpaceActions } from "./sidebar/spaces/SpaceMembershipMenu";
// custom: select groups, message and mark several threads (tkstang/bulk-send)
import { clearSidebarSelection, useGroupSelectionStore } from "../groupSelectionStore";
import { bulkThreadActions } from "./sidebar/bulk/bulkThreadActions";
import { markThreads } from "./sidebar/bulk/bulkRead";
import type { BulkGroupActions } from "./sidebar/bulk/BulkGroupItems";
import { openAsSplit, sectionSplitMenu } from "./sidebar/bulk/openAsSplit";
import { SPLIT_COPY } from "../splitPanes/copy";
// custom: the thread menu chooses a report on Start (tkstang/home-start)
import { threadOverviewActions } from "./home/HomeOverviewMenu";
import { projectHideActions, threadHideActions } from "./sidebar/spaces/hideMenuActions";
import {
  openNeedsYouMenu,
  readReplyAsks,
  replyAskActions,
  useSidebarThreadsWithReplyAsks,
} from "../replyAsks/replyAsksStore";
import { useHeldNeeds } from "./sidebar/spaces/heldNeeds";
import { SpaceSnoozeLine } from "./sidebar/spaces/SpaceSnooze";
import { SidebarSpaceBar } from "./sidebar/spaces/SidebarSpaceBar";
import { SidebarStatusStrip } from "./sidebar/SidebarStatusStrip";
import { hideSidebarInboxRows } from "./sidebar/spaces/automationThreads.logic";
import {
  useSidebarInboxThreads,
  type SidebarInboxHiding,
} from "./sidebar/spaces/useSidebarInboxThreads";
import { useSpaceRouteReveal } from "./sidebar/spaces/useSpaceRouteReveal";
// custom: the split header dropdown narrows a held Space (tkstang/space-dropdown)
import { SpaceProjectScopeMenu } from "./sidebar/spaces/SpaceProjectScopeMenu";
import {
  useListedScopeKeys,
  useNarrowedSpace,
  useSpaceGroupChoices,
} from "./sidebar/spaces/useSpaceNarrowing";
import {
  appendEverySpaceRows,
  resolveEnvironmentNickname,
  resolveActiveSpaceId,
  resolveHeldSelection,
  resolveSpaceMemberships,
  resolveSpaceVisitor,
  type SpaceRow,
} from "./sidebar/spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "./sidebar/spaces/sidebarSpacesStore";
// custom: a second sidebar for one Space in its own window (tkstang/space-window)
import { type SidebarHost, useSidebarHost, useSidebarSpaceScope } from "./sidebar/sidebarHost";
import { useOwnerWindow } from "../lib/ownerWindow";
import { SpaceWindowTitle } from "./sidebar/SpaceWindowTitle";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
  usePromotingDraftThreadKeys,
} from "../composerDraftStore";
import { useComposerHandleContext } from "../composerHandleContext";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import {
  activeSearchResultIndex,
  createSearchHighlight,
  SidebarRecentSearches,
  SidebarThreadSearchResults,
} from "./sidebar/SidebarSearchResults";
import { SidebarAnswerPopover } from "./sidebar/answer/SidebarAnswerPopover";
// custom: the hat lists captains in place of the threads (tkstang/captains-list)
import { attentionIcon } from "./sidebar/attentionIcon";
import { HatIcon } from "./sidebar/captains/CaptainsHat";
import { MetasIcon } from "./metas/MetasIcon";
// custom: one fixed section above Pinned in the ordinary list (tkstang/captains-section)
import { CaptainsSection } from "./sidebar/captains/CaptainsSection";
import {
  captainAttention,
  captainSection,
  captainTiles,
  resolveCaptains,
} from "./sidebar/captains/captains.logic";
// custom: threads on a captain's team (tkstang/captain-team)
import {
  putOnTeam,
  refusesTeam,
  takesMates,
  teamActions,
  teamDropLabel,
} from "./sidebar/captains/teamActions";
import { useCaptainsEverywhere, useSidebarTeams } from "./sidebar/captains/useSidebarTeams";
import { returnToThreads, showPickedSpace, useSidebarViewStore } from "./sidebar/sidebarViewStore";
// custom: other orders for the main list (tkstang/sidebar-sort)
import {
  isOwnOrder,
  sortSidebarThreads,
  withoutGroup,
} from "@tscode/shared/mobile-spaces/listOrder";
import { useSidebarSortStore } from "./sidebar/sort/sidebarSortStore";
// custom: threads another thread started list under it (tkstang/thread-nesting)
import {
  detachThread,
  moveThreadToGroup,
  nestThreadsUnder,
  nestUnderLabel,
  NEW_SUBGROUP_LABEL,
  threadNestActions,
} from "./sidebar/nesting/nestMenuActions";
import { type NestDropTarget, type RefusedNest, useNestDrop } from "./sidebar/nesting/nestDrop";
import {
  type NestPlace,
  type NestRefusal,
  offerUnpinAndNest,
  refusalLabel,
  resolveNest,
} from "./sidebar/nesting/nestRefusal";
import { openNestDialog } from "./sidebar/nesting/NestDialogs";
import { useNoDragHint } from "./sidebar/nesting/NoDragHint";
import {
  keysInsideGroup,
  dragKeysWithHeir,
  resolveNestedHeir,
  withHeirKey,
  withHeirListed,
  withRowsLeftBehind,
} from "./sidebar/nesting/nestedDrop.logic";
import { NestedRows } from "./sidebar/nesting/NestedRows";
// custom: the ordinary list for superpins and their children (tkstang/superpin)
import { onlyViewThreads, useThreadOrigins } from "./sidebar/viewThreads";
import { refuseFollowedEdit } from "./sidebar/spaces/spaceFollow";
import { useSuperpinsView } from "./sidebar/superpin/useSuperpinsView";
import { SuperpinsEmpty, SuperpinIcon } from "./sidebar/superpin/SuperpinsView";
import { SuperpinRows } from "./sidebar/superpin/SuperpinRows";
import {
  awayRowId,
  isAwayRow,
  renameRowOf,
  selectionOrder,
  superpinRows,
  sweepRows,
  threadKeyOfRow,
} from "./sidebar/superpin/superpinRows.logic";
import { isSuperpinned, moveSuperpin, useSuperpins } from "./sidebar/superpin/superpinStore";
import { withoutServerPins } from "@tscode/shared/mobile-spaces/superpins";
import { useShownThreads, useThreadNesting } from "./sidebar/nesting/useThreadNesting";
// custom: groups inside groups (tkstang/group-nesting)
import {
  canPutInside,
  liveGroupLinks,
  withKeysInPlace,
  withSiblingsReordered,
} from "./sidebar/nesting/groupNesting.logic";
import { placeGroup } from "./sidebar/nesting/groupMenuActions";
import { useGroupNestingStore } from "./sidebar/nesting/groupNestingStore";
import { useGroupNesting } from "./sidebar/nesting/useGroupNesting";
import { SidebarCaptains } from "./sidebar/captains/SidebarCaptains";
import type { CompactRowContext } from "./sidebar/CompactThreadRow";
// custom: Metas in the sidebar (tkstang/metas-view)
import {
  MetaKindLabel,
  MetasGroupsEmpty,
  MetasViewBar,
  SidebarMetas,
} from "./sidebar/metas/SidebarMetas";
import { type MetasAsGroups, useMetasList, useMetasView } from "./sidebar/metas/useMetasView";
import type { MetaKind } from "@tscode/shared/metas-view";
import { readMetasStandIn, useMetasViewStore } from "./sidebar/metas/metasViewStore";
import { useSidebarView } from "./sidebar/useSidebarView";
import {
  inboxIcon,
  InboxNeedLine,
  SidebarInbox,
  undoInboxDismissal,
} from "./sidebar/inbox/SidebarInbox";
import { InboxFilters } from "./sidebar/inbox/InboxFilters";
import { useSectionFolds } from "./sidebar/useSectionFolds";
import { useInbox } from "./sidebar/inbox/useInbox";
import { countInboxRequests, quickestNeedsFirst } from "@tscode/shared/mobile-spaces/inboxSections";
import {
  SortableThreadRow,
  type SidebarProviderEntry,
  type SidebarSweepAction,
} from "./sidebar/SidebarThreadRow";
import {
  draftTerminalLabel,
  SidebarDraftBlock,
  useDraftTerminalLabels,
  useSidebarDrafts,
} from "./sidebar/SidebarDraftBlock";
import {
  SidebarProjectFolderHeader,
  sidebarFolderRowId,
} from "./sidebar/SidebarProjectFolderHeader";
import {
  SidebarDragBoundary,
  SidebarSectionHeader,
  SidebarSectionPlaceholder,
  SidebarSpaceVisitorMarker,
} from "./sidebar/SidebarListMarkers";

declare module "@tanstack/react-router" {
  interface HistoryState {
    sidebarFileDropId?: string;
  }
}

let nextFileDropNavigationId = 0;

function sameSidebarProviderEntries(
  left: ReadonlyMap<string, SidebarProviderEntry>,
  right: ReadonlyMap<string, SidebarProviderEntry>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [instanceId, entry] of right) {
    const other = left.get(instanceId);
    if (
      other === undefined ||
      other.driverKind !== entry.driverKind ||
      other.enabled !== entry.enabled ||
      other.displayName !== entry.displayName ||
      other.accentColor !== entry.accentColor ||
      other.acpRegistryAgentId !== entry.acpRegistryAgentId ||
      other.acpRegistryIconUrl !== entry.acpRegistryIconUrl ||
      other.models !== entry.models
    ) {
      return false;
    }
  }
  return true;
}

// Resolve providers per environment because default instance ids collide across environments.
export const sidebarProviderEntriesAtom = Atom.make((get) => {
  const providersByEnvironment = get(environmentPresentations.providersByEnvironmentAtom);
  const derived = deriveProviderEntriesByEnvironment(
    [...get(environmentPresentations.serverConfigsAtom)].map(
      ([environmentId, config]) =>
        [environmentId, providersByEnvironment.get(environmentId) ?? [], config.settings] as const,
    ),
  );
  const previous = Option.getOrNull(
    get.self<ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>>(),
  );
  const next = new Map<string, ReadonlyMap<string, SidebarProviderEntry>>();
  let changed = previous === null || previous.size !== derived.size;
  for (const [environmentId, entries] of derived) {
    const prior = previous?.get(environmentId);
    if (prior !== undefined && sameSidebarProviderEntries(prior, entries)) {
      next.set(environmentId, prior);
    } else {
      next.set(environmentId, entries);
      changed = true;
    }
  }
  return !changed && previous !== null ? previous : next;
}).pipe(Atom.withLabel("sidebar-provider-entries"));

// Most sidebar renders, such as each environment's reconnect, leave a row's props unchanged.
const MemoSortableThreadRow = memo(SortableThreadRow);

// Rows call the strategy only while dragging, so between drags one fixed strategy keeps them still.
const IDLE_SORTING_STRATEGY = () => null;

// A new strategy changes SortableContext's value, which re-renders every row. React Compiler can't
// memoize one built in the sidebar body from the derived drag order, but it memoizes one built here.
function SidebarSortableContext({
  children,
  items,
  dragging,
  enabled,
  settledOrder,
  settledExpanded,
  settledVisibleCount,
  routeThreadKey,
  snoozedThreadCount,
}: Required<
  Omit<Parameters<typeof createSidebarSortingStrategy>[0], "cardHeight" | "slimHeight">
> & {
  dragging: boolean;
  children: ReactNode;
}) {
  const strategy = dragging
    ? createSidebarSortingStrategy({
        items,
        enabled,
        settledOrder,
        settledExpanded,
        settledVisibleCount,
        routeThreadKey,
        snoozedThreadCount,
      })
    : IDLE_SORTING_STRATEGY;
  return (
    <SortableContext items={items.map(sidebarListItemId)} strategy={strategy}>
      {children}
    </SortableContext>
  );
}

const EMPTY_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();
const EMPTY_THREADS: readonly EnvironmentThreadShell[] = [];
const EMPTY_KEYS: ReadonlySet<string> = new Set();

/** Custom (tkstang/every-space): which sections list rows from every Space, and how. */
interface EverySpaceRows {
  readonly needsInput: boolean;
  readonly blocked: boolean;
  readonly working: boolean;
  /** Rows the filters leave out, which stay out in every Space. */
  readonly filteredKeys: ReadonlySet<string>;
  /** Each Space's membership, in Space order, to group the rows from other Spaces. */
  readonly memberships: ReadonlyArray<(row: SpaceRow) => boolean>;
}
const EMPTY_DRAFT_IDS: readonly DraftId[] = [];

const REVEAL_ROW_CLASS_NAME =
  "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground aria-disabled:cursor-default";
const SETTLED_SHELF_EXPANDED_KEY = "t3code:sidebar:settled-expanded";
const SNOOZED_SHELF_EXPANDED_KEY = "t3code:sidebar:snoozed-expanded";
const WORKING_SHELF_EXPANDED_KEY = "t3code:sidebar:working-expanded";
const NEEDS_INPUT_EXPANDED_KEY = "t3code:sidebar:needs-input-expanded";
// Threads waiting on the user list in a Needs Input section above Pinned, keeping their place.
const NEEDS_INPUT_SECTION_ENABLED = true;

// Fork: every working thread waits in Working, pinned and grouped ones too, then returns to the
// place it left in Pinned or its group.
const WORKING_INCLUDES_PINNED_AND_GROUPED = true;

const inboxReturns = createInboxReturnTracker({
  pinnedThreadsWork: WORKING_INCLUDES_PINNED_AND_GROUPED,
});
const sortSettled = createMemoizedSettledThreadSorter<EnvironmentThreadShell>();

type SidebarOptimisticDrop = {
  readonly key: string;
  readonly sourceSection: SidebarSection;
  readonly section: "pinned" | "active" | "settled";
  readonly occurredAt: string;
  readonly clearsSnooze: boolean;
  readonly order: readonly string[] | null;
  readonly keysAtDrop: ReadonlyMap<string, string | null>;
  readonly assignedKeys: ReadonlyMap<string, string>;
  /** Set when the drop moves the thread to another group (`to`), or out of its group. */
  readonly group?: { readonly from: string | null; readonly to: ThreadGroup | null };
};

interface SidebarThreadPartitionInput {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  /** Tasks linked environments run for a listed thread; they show under it. */
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly serverConfigs: ReadonlySet<EnvironmentId>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly optimisticDrop: SidebarOptimisticDrop | null;
  readonly workingShelfEnabled: boolean;
  readonly needsInputEnabled: boolean;
  readonly isCaptain: ReturnType<typeof captainSection>["includes"] | undefined;
  /** Boring mode: folders list active threads by the user's latest message. */
  readonly sortActiveBySend: boolean;
  // Snooze wakes and the Working shelf's exit grace depend on the clock, so the
  // precise snooze-wake tick and the inbox tracker's expiry version are inputs:
  // a new key repartitions without waking the root on every wall-clock minute.
  readonly clockKey: string;
}

const EMPTY_ORDER_KEYS: ReadonlyMap<string, string | null> = new Map();
const EMPTY_REORDERABLE_KEYS: ReadonlySet<string> = new Set();
const NO_FILTERED_KEYS: ReadonlySet<string> = new Set();

function deriveSidebarReorderKeys(input: {
  readonly enabled: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly pinnedPlaces: readonly EnvironmentThreadShell[];
  readonly activePlaces: readonly EnvironmentThreadShell[];
  readonly visibleThreads: readonly EnvironmentThreadShell[];
  readonly workingShelfEnabled: boolean;
  readonly inboxReturnAt: (thread: EnvironmentThreadShell) => number | undefined;
  readonly draggableThreadKeys: ReadonlySet<string>;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly listedThreadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly operableEnvironments: ReadonlySet<EnvironmentId>;
}) {
  if (!input.enabled) {
    return {
      pinnedKeysById: EMPTY_ORDER_KEYS,
      pinnedStoredKeysById: EMPTY_ORDER_KEYS,
      activeKeysById: EMPTY_ORDER_KEYS,
      activeBaseKeysById: EMPTY_ORDER_KEYS,
      reorderableKeys: EMPTY_REORDERABLE_KEYS,
    };
  }
  const pinnedStoredKeysById = new Map(
    input.threads.map((thread) => [threadShellKey(thread), thread.pinOrderKey ?? null] as const),
  );
  // Sorted with the working threads that keep a place in Active, so their keys hold it.
  const activeBaseKeysById = new Map<string, string | null>(
    input.threads.map((thread) => [threadShellKey(thread), thread.activeOrderKey ?? null] as const),
  );
  for (const [thread, key] of activeSortKeys(
    input.activePlaces,
    input.workingShelfEnabled ? inboxActiveOrder(input.inboxReturnAt) : undefined,
    input.visibleThreads,
  )) {
    activeBaseKeysById.set(threadShellKey(thread), key);
  }
  // Drop planning keys: own keys, with stand-ins for groups whose first member is away.
  const pinnedKeysById = new Map([
    ...pinnedStoredKeysById,
    ...standInGroupLeadKeys({
      places: input.pinnedPlaces,
      listed: new Set(input.pinnedThreads),
      keyOf: (thread) => thread.pinOrderKey,
      idOf: threadShellKey,
    }),
  ]);
  const activeKeysById = new Map([
    ...activeBaseKeysById,
    ...standInGroupLeadKeys({
      places: input.activePlaces,
      listed: new Set(input.activeThreads),
      keyOf: (thread) => activeBaseKeysById.get(threadShellKey(thread)),
      idOf: threadShellKey,
    }),
  ]);
  const reorderableKeys = new Set<string>();
  for (const key of input.draggableThreadKeys) {
    // Members inside a closed shelf have no rendered row but still move with their group.
    const thread = input.threadByKey.get(key) ?? input.listedThreadByKey.get(key);
    if (thread && input.operableEnvironments.has(thread.environmentId)) {
      reorderableKeys.add(key);
    }
  }
  return {
    pinnedKeysById,
    pinnedStoredKeysById,
    activeKeysById,
    activeBaseKeysById,
    reorderableKeys,
  };
}

function scrollSidebarToTop(content: HTMLElement | null) {
  content?.closest("[data-slot=scroll-area-viewport]")?.scrollTo({ top: 0 });
}

function threadShellKey(thread: Pick<SidebarThreadSummary, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

const NO_DRAGGED_ORDER: readonly string[] = [];
function resolveDraggedSettledOrder(
  drag: { readonly activeKey: string; readonly occurredAt: string },
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>,
  settledThreads: readonly EnvironmentThreadShell[],
) {
  const thread = threadByKey.get(drag.activeKey);
  if (thread === undefined) return NO_DRAGGED_ORDER;
  return sortSettledThreads([
    ...settledThreads.filter((candidate) => threadShellKey(candidate) !== drag.activeKey),
    applySidebarThreadDrop(thread, "settled", drag.occurredAt),
  ]).map(threadShellKey);
}

function routeThreadOnly(
  threads: readonly EnvironmentThreadShell[],
  routeThreadKey: string | null,
): readonly EnvironmentThreadShell[] {
  if (routeThreadKey === null) return EMPTY_THREADS;
  const routeThread = threads.find((thread) => threadShellKey(thread) === routeThreadKey);
  return routeThread === undefined ? EMPTY_THREADS : [routeThread];
}

/** Custom (tkstang/thread-nesting): `listed` with the threads away from it at their places. */
function withAwayRows(
  listed: readonly EnvironmentThreadShell[],
  places: readonly EnvironmentThreadShell[],
  away: readonly EnvironmentThreadShell[],
): readonly EnvironmentThreadShell[] {
  if (away.length === 0) return listed;
  const kept = new Set([...listed, ...away]);
  return places.filter((thread) => kept.has(thread));
}

const awayRowIds = (threads: readonly EnvironmentThreadShell[], keptKeys: ReadonlySet<string>) =>
  threads.map((thread) => {
    const key = threadShellKey(thread);
    return keptKeys.has(key) ? awayRowId(key) : key;
  });

// Separate hooks cache maps independently of later Sidebar hooks and preserve dnd-kit inputs.
function useSidebarThreads(input: {
  readonly snoozeWakeClock: number;
  readonly projectScopeKey: string | null;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly serverConfigs: ReadonlySet<EnvironmentId>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly optimisticDrop: SidebarOptimisticDrop | null;
  readonly threads: readonly EnvironmentThreadShell[];
  // custom: rows the Spaces automation filter leaves out of the sections (tkstang/spaces-poc)
  readonly inboxHiding: SidebarInboxHiding | null;
  /** Custom (tkstang/captain-team): mates whose captain counts for them in every Space. */
  readonly hiddenMates: ReadonlySet<string>;
  readonly showSuperpins: boolean;
  readonly captains: ReturnType<typeof captainSection> | null;
  readonly captainFilteredKeys: ReadonlySet<string>;
  /** Custom (tkstang/metas-view): Metas in place of thread groups. */
  readonly metaGroups: MetasAsGroups | null;
  /** Custom (tkstang/list-order): one plain list, as if no thread had a group. */
  readonly hideGroups: boolean;
  /** Custom (tkstang/thread-nesting): rows the filters leave out. One lists only while it is open. */
  readonly filteredKeys: ReadonlySet<string>;
  readonly filtersGroups: boolean;
  /** Custom (tkstang/space-visitor): the open thread the held Space leaves out, listed alone. */
  readonly spaceVisitorThread: EnvironmentThreadShell | undefined;
  /** Custom (tkstang/every-space): sections that also list rows from other Spaces. */
  readonly everySpaceRows: EverySpaceRows | null;
  readonly acrossProjects: boolean;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly routeRowThreadKey: string | null;
  readonly departingThreadKey: string | null;
  // Set in boring mode: the project groups to fold active threads into, in order.
  readonly folderGroups: readonly SidebarProjectSnapshot[] | null;
  // Keeps folders with no active threads, so a project the user filtered to or pinned can start one.
  readonly keepEmptyFolders: (group: SidebarProjectSnapshot) => boolean;
}) {
  const {
    projectScopeKey,
    snoozeWakeClock,
    scopedProjectKeys,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    delegatedUnderParent,
    routeRowThreadKey,
    departingThreadKey,
    captains,
    folderGroups,
    keepEmptyFolders: keepEmpty,
  } = input;
  // custom: the main list's order (tkstang/sidebar-sort)
  const sort = useSidebarSortStore();
  const shelfRouteThreadKey = routeRowThreadKey === departingThreadKey ? null : routeRowThreadKey;
  // Folders already separate the work, so boring mode has no Working shelf.
  const workingShelfEnabled =
    useClientSettings((s) => s.sidebarWorkingShelfEnabled) && folderGroups === null;
  const needsInputEnabled = NEEDS_INPUT_SECTION_ENABLED && folderGroups === null;
  const inboxReturnsVersion = useSyncExternalStore(
    inboxReturns.subscribe,
    inboxReturns.getSnapshot,
  );

  const [settledShelfExpanded, setSettledShelfExpanded] = useLocalStorage(
    SETTLED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [snoozedShelfExpanded, setSnoozedShelfExpanded] = useLocalStorage(
    SNOOZED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [workingShelfExpanded, setWorkingShelfExpanded] = useLocalStorage(
    WORKING_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [needsInputExpanded, setNeedsInputExpanded] = useLocalStorage(
    NEEDS_INPUT_EXPANDED_KEY,
    true,
    Schema.Boolean,
  );
  // Shared with the old per-project sidebar, so folders keep their open state.
  const projectExpandedById = useUiStateStore((store) => store.projectExpandedById);
  const setProjectExpanded = useUiStateStore((store) => store.setProjectExpanded);
  const [showAllFolderKeys, setShowAllFolderKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [settledTail, setSettledTail] = useState({
    scopeKey: projectScopeKey,
    count: THREAD_LIST_SETTLED_INITIAL_COUNT,
  });
  if (projectScopeKey !== null && settledTail.scopeKey !== projectScopeKey) {
    setSettledTail({ scopeKey: projectScopeKey, count: THREAD_LIST_SETTLED_INITIAL_COUNT });
  }
  const settledVisibleCount =
    settledTail.scopeKey === projectScopeKey
      ? settledTail.count
      : THREAD_LIST_SETTLED_INITIAL_COUNT;

  // custom: the local superpin takes precedence over a second client's pin (tkstang/superpinned-section)
  const superpinKeys = useSuperpins((state) => state.keys);
  const saved = new Set(superpinKeys);
  if (optimisticDrop?.section === "pinned") saved.delete(optimisticDrop.key);
  const threads = withoutServerPins(input.threads, saved);
  // custom: hidden rows leave after partitioning, so observation and counts see them (tkstang/spaces-poc)
  const partitioned = hideSidebarInboxRows(
    partitionSidebarThreads({
      // custom: only the sections see the stand-in groups (tkstang/metas-view)
      threads: input.metaGroups
        ? threads.map(input.metaGroups.threadOf)
        : input.hideGroups
          ? threads.map(withoutGroup)
          : threads,
      scopedProjectKeys,
      delegatedUnderParent,
      serverConfigs,
      connectedEnvironmentIds,
      optimisticDrop,
      workingShelfEnabled,
      needsInputEnabled,
      isCaptain: captains?.includes,
      sortActiveBySend: folderGroups !== null,
      clockKey: `${snoozeWakeClock}:${inboxReturnsVersion}`,
    }),
    input.inboxHiding,
    threadShellKey,
  );
  // custom: Needs you can list the quickest first, as the Inbox does (tkstang/needs-you-panel)
  const inNeedsOrder = (rows: readonly EnvironmentThreadShell[]) =>
    sort.needs === "quickest" ? quickestNeedsFirst(rows) : rows;
  const localRows = {
    ...partitioned,
    needsInputThreads: inNeedsOrder(partitioned.needsInputThreads),
  };
  // custom: the Space badges and status strip count every Space (tkstang/sidebar-attention).
  const everySpace = partitionEverySpace({
    threads,
    delegatedUnderParent,
    clockKey: `${snoozeWakeClock}:${inboxReturnsVersion}`,
    hiddenMates: input.hiddenMates,
  });
  // custom: rows waiting or working in other Spaces list after the held Space's (tkstang/every-space)
  const across = input.everySpaceRows;
  const visitorThread = input.spaceVisitorThread;
  const shownKeys =
    across === null ? null : new Set(localRows.searchableThreads.map(threadShellKey));
  if (shownKeys && visitorThread) {
    // A widened captain keeps its tile when opened, in place of a visitor row.
    const key = threadShellKey(visitorThread);
    if (visitorThread.settledOverride === "settled" || !captains?.includes(visitorThread, key))
      shownKeys.add(key);
  }
  const widen = (
    enabled: boolean,
    listed: readonly EnvironmentThreadShell[],
    every: readonly EnvironmentThreadShell[],
  ) =>
    across === null || shownKeys === null || !enabled
      ? { rows: listed, elsewhereKeys: EMPTY_KEYS }
      : appendEverySpaceRows({
          listed,
          everySpace: every,
          shownKeys,
          filteredKeys: across.filteredKeys,
          keyOf: threadShellKey,
          memberships: across.memberships,
        });
  const needsInputAcross = widen(
    needsInputEnabled && (across?.needsInput === true || across?.blocked === true),
    localRows.needsInputThreads,
    // custom: requests and blocked threads each have their own switch (tkstang/reply-asks)
    inNeedsOrder(everySpace.needsInputThreads).filter((thread) =>
      // An open question is a request too (tkstang/needs-you-panel).
      thread.replyAsks && !thread.openQuestions
        ? across?.blocked === true
        : across?.needsInput === true,
    ),
  );
  const workingAcross = widen(
    workingShelfEnabled && across?.working === true,
    localRows.workingThreads,
    everySpace.workingThreads,
  );
  // custom: borrow tiles without changing the Space's membership or counts (tkstang/captains-in-spaces)
  const grid = captains?.grid({
    local: localRows.captainThreads,
    open: everySpace.openThreads,
    filteredKeys: input.captainFilteredKeys,
    waiting: needsInputAcross.elsewhereKeys,
    working: workingAcross.elsewhereKeys,
    now: localRows.snoozeNow,
  });
  const captainThreads = grid?.tiles ?? EMPTY_THREADS;
  const guestCaptainKeys = grid?.guests ?? EMPTY_KEYS;
  const visitor =
    visitorThread && !guestCaptainKeys.has(threadShellKey(visitorThread))
      ? visitorThread
      : undefined;
  // custom: a Space window has no footer hat to carry requests for an absent captain.
  const fixedSpace = useSidebarHost()?.fixedSpace;
  const firstMates =
    captains?.hiddenFirstMates(
      fixedSpace ? captainThreads : (grid?.available ?? EMPTY_THREADS),
      everySpace.searchableThreads,
      routeRowThreadKey,
    ) ?? EMPTY_KEYS;
  const scopedPartition = firstMates.size
    ? hideSidebarInboxRows(
        localRows,
        { hiddenKeys: firstMates, automationKeys: EMPTY_KEYS },
        threadShellKey,
      )
    : localRows;
  const withoutTilesAndMates = (rows: readonly EnvironmentThreadShell[]) =>
    firstMates.size || guestCaptainKeys.size
      ? rows.filter(
          (thread) =>
            !firstMates.has(threadShellKey(thread)) &&
            !guestCaptainKeys.has(threadShellKey(thread)),
        )
      : rows;
  const elsewhereKeys = new Set([
    ...needsInputAcross.elsewhereKeys,
    ...workingAcross.elsewhereKeys,
    ...guestCaptainKeys,
  ]);
  // custom: started threads right after the one they list under (tkstang/thread-nesting)
  const awayThreads = [...scopedPartition.needsInputThreads, ...scopedPartition.workingThreads];
  const awayWithPlaces = folderGroups === null ? awayThreads : EMPTY_THREADS;
  // custom: the pins this list shows, whose number gives a group its heading (tkstang/pinned-only)
  const shownPins = [
    ...scopedPartition.pinnedThreads,
    ...awayThreads.filter(({ pinnedAt }) => pinnedAt != null),
  ];
  const [superpinsExpanded, setSuperpinsExpanded] = useLocalStorage(
    "t3code:sidebar:superpinned-expanded",
    true,
    Schema.Boolean,
  );
  const fixedRows =
    input.showSuperpins && saved.size
      ? superpinRows(saved, scopedPartition.searchableThreads)
      : EMPTY_THREADS;
  const superpins = {
    saved,
    count: fixedRows.length,
    expanded: superpinsExpanded,
    toggle: () => setSuperpinsExpanded((value) => !value),
    rows: superpinsExpanded ? fixedRows : EMPTY_THREADS,
  };
  const pinned = withAwayRows(
    scopedPartition.pinnedThreads,
    scopedPartition.pinnedInOrder,
    awayWithPlaces,
  );
  const active = withAwayRows(
    scopedPartition.activeThreads,
    scopedPartition.activeInOrder,
    awayWithPlaces,
  );
  const sorted = sortSidebarThreads(active, sort, {
    places: scopedPartition.activePlaces,
    flat: folderGroups !== null,
  });
  const nesting = useThreadNesting({
    threads,
    enabled: folderGroups === null,
    filteredKeys: input.filteredKeys,
    pinned,
    familyOf: input.metaGroups?.familyOf,
    active: input.metaGroups ? input.metaGroups.inKindOrder(sorted) : sorted,
    away: awayThreads,
    hosts: [
      needsInputExpanded ? scopedPartition.needsInputThreads : EMPTY_THREADS,
      workingShelfExpanded ? scopedPartition.workingThreads : EMPTY_THREADS,
    ],
    connectedEnvironmentIds,
  });
  const [threadNestedPinned = EMPTY_THREADS, threadNestedActive = EMPTY_THREADS] = nesting.sections;
  // custom: the threads of an inner group list inside its outer one (tkstang/group-nesting)
  const groupNesting = useGroupNesting({
    enabled: folderGroups === null,
    pinned: threadNestedPinned,
    active: threadNestedActive,
    away: awayThreads,
    shownPins,
    pinnedPlaces: scopedPartition.pinnedInOrder,
    loaded: threads,
    standIns: input.metaGroups,
  });
  const { pinned: nestedPinned, active: nestedActive } = groupNesting;
  const standingRows = new Set([...groupNesting.standing.values()].flat());
  const isTopRow = (thread: EnvironmentThreadShell) =>
    !nesting.parentKeys.has(threadShellKey(thread)) &&
    (!groupNesting.innerKeys.has(threadShellKey(thread)) || standingRows.has(thread));
  const partition = {
    ...scopedPartition,
    pinnedThreads: nestedPinned,
    activeThreads: nestedActive,
    captainThreads,
    needsInputThreads: withoutTilesAndMates(needsInputAcross.rows),
    workingThreads: withoutTilesAndMates(workingAcross.rows),
    // A row from another Space never takes a place or a pin in this one.
    draggableThreadKeys:
      elsewhereKeys.size === 0
        ? scopedPartition.draggableThreadKeys
        : new Set(
            [...scopedPartition.draggableThreadKeys].filter((key) => !elsewhereKeys.has(key)),
          ),
  };

  const {
    needsInputThreads,
    pinnedThreads,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
  } = partition;
  // custom: a closed section needs no row for an open thread that has one in its place (tkstang/thread-nesting)
  const awayRouteThreadKey =
    routeRowThreadKey !== null && nesting.keptKeys.has(routeRowThreadKey)
      ? null
      : routeRowThreadKey;
  const visibleNeedsInputThreads = needsInputExpanded
    ? needsInputThreads
    : routeThreadOnly(needsInputThreads, awayRouteThreadKey);
  // Older settled threads load in pages; the shelf lists them only as far as they are loaded.
  const olderSettledShelf = useOlderSettledShelf({
    scopes: resolveOlderSettledScopes({
      environmentIds: [...serverConfigs.keys()],
      // A group may have older members in projects absent from this snapshot.
      scopedProjectKeys: input.acrossProjects ? null : scopedProjectKeys,
    }),
    expanded: settledShelfExpanded,
    visibleCount: input.filtersGroups ? 0 : settledVisibleCount,
  });
  const shelves = deriveThreadListShelves({
    workingThreads,
    snoozedThreads,
    settledThreads,
    workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded,
    workingRouteThreadKey: awayRouteThreadKey,
    parkedRouteThreadKey: shelfRouteThreadKey,
    settledLimit: settledVisibleCount,
    isListedSettled: olderSettledShelf.isListed,
    unloadedSettledCount: input.filtersGroups
      ? 0
      : olderSettledShelf.unloadedCount(partition.visibleThreads),
  });
  const olderSettledFailed = useOlderSettledShelfGrowth(
    olderSettledShelf,
    shelves.listedSettledThreads,
  );
  const {
    settledCount,
    hiddenSettledCount,
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
  } = shelves;
  const projectFolders =
    folderGroups === null
      ? null
      : groupSidebarThreadsByProject(folderGroups, activeThreads, keepEmpty).map((folder) => {
          const collapsed = !resolveProjectExpanded(
            projectExpandedById,
            sidebarFolderExpansionKeys(folder.group),
          );
          const showAll = !collapsed && showAllFolderKeys.has(folder.group.projectKey);
          // A closed folder previews nothing; either way the open thread stays listed.
          const previewCount = collapsed ? 0 : PROJECT_FOLDER_PREVIEW_COUNT;
          const tail = folder.threads.slice(previewCount);
          const hidden = tail.filter((thread) => threadShellKey(thread) !== routeRowThreadKey);
          const listsAll = showAll || hidden.length === 0;
          return {
            group: folder.group,
            collapsed,
            threads: listsAll
              ? folder.threads
              : [
                  ...folder.threads.slice(0, previewCount),
                  ...routeThreadOnly(tail, routeRowThreadKey),
                ],
            hiddenThreads: listsAll ? EMPTY_THREADS : hidden,
            canShowLess: showAll && hidden.length > 0,
          };
        });
  // custom: with the rows a thread carries from another section (tkstang/thread-nesting)
  const { withBusy, withCarried } = nesting;
  // custom: what is pinned shows at rest too, and where that ends (tkstang/pinned-only)
  const pinnedCount = pinnedThreads.length;
  const labelsAtRest = {
    pinned: pinnedCount > 0,
    // The Metas view labels its main list by kind.
    active: pinnedCount > 0 && !input.metaGroups && activeThreads.length > 0,
  };
  // Keep all members for counts, moves and Shift-open. Only physical rows in open sections
  // participate in jumps, so a fixed or working copy can still be the first visible one.
  const folds = useSectionFolds("threads");
  const pinnedOpen = !labelsAtRest.pinned || folds.isOpen("pinned");
  const activeOpen = !labelsAtRest.active || folds.isOpen("active");
  const kindCounts = new Map<MetaKind, number>();
  if (input.metaGroups) {
    for (const thread of activeThreads) {
      const kind = input.metaGroups.kindOf(thread);
      if (kind) kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
    }
  }
  const kindOpen = (kind: MetaKind | undefined) =>
    kind === undefined || folds.isOpen(`meta-${kind}`);
  const here = (
    rows: readonly EnvironmentThreadShell[],
    keys: ReadonlySet<string>,
    marker: string,
  ) => (folds.isOpen(marker) ? rows : rows.filter((thread) => !keys.has(threadShellKey(thread))));
  const shownNeedsInput = withBusy(
    here(visibleNeedsInputThreads, needsInputAcross.elsewhereKeys, "needs-input-elsewhere"),
  );
  const shownWorking = withBusy(
    here(visibleWorkingThreads, workingAcross.elsewhereKeys, "working-elsewhere"),
  );
  // custom: shortcuts use the first visible copy, ranges follow physical rows (tkstang/superpinned-section)
  const afterNeeds = [
    ...(visitor ? [visitor] : []),
    ...(pinnedOpen ? withCarried(pinnedThreads) : []),
    ...(!activeOpen
      ? []
      : projectFolders === null
        ? input.metaGroups
          ? activeThreads.filter((thread) => kindOpen(input.metaGroups?.kindOf(thread)))
          : activeThreads
        : projectFolders.flatMap((folder) => folder.threads)),
  ];
  const listedAside = [...visibleSnoozedThreads, ...renderedSettledThreads];
  const orderedThreads = [
    ...captainThreads,
    ...superpins.rows,
    ...shownNeedsInput,
    ...afterNeeds,
    ...shownWorking,
    ...listedAside,
  ];
  const sectionByThreadKey = new Map<string, SidebarSection>();
  for (const [list, section] of [
    [withCarried(pinnedThreads), "pinned"],
    [activeThreads, "active"],
    // After those: a thread with a row in both counts as away.
    [captainThreads, "captains"],
    [needsInputThreads, "needsInput"],
    [workingThreads, "working"],
    [snoozedThreads, "snoozed"],
    [settledThreads, "settled"],
  ] as const) {
    for (const thread of list) sectionByThreadKey.set(threadShellKey(thread), section);
  }
  return {
    ...partition,
    folds,
    pinnedCount,
    labelsAtRest,
    pinnedOpen,
    activeOpen,
    kindOpen,
    kindCounts,
    elsewhereKeys,
    guestCaptainKeys,
    spaceVisitorKey: visitor ? threadShellKey(visitor) : null,
    superpins,
    nesting,
    groupNesting,
    // What a drag sees: nested rows move with their parent and hold no place of their own.
    pinnedRows: nestedPinned.filter(isTopRow),
    activeRows: nestedActive.filter(isTopRow),
    workingShelfEnabled,
    everySpace,
    firstMates,
    threads,
    searchableThreads:
      optimisticDrop === null
        ? partition.searchableThreads
        : [
            ...new Set([
              ...needsInputThreads,
              ...captainThreads,
              ...withCarried(pinnedThreads),
              ...activeThreads,
              ...workingThreads,
              ...snoozedThreads,
              ...settledThreads,
            ]),
          ],
    settledVisibleCount,
    settledCount,
    olderSettledShelf,
    olderSettledFailed,
    hiddenSettledCount,
    showMoreSettled: () =>
      setSettledTail((current) => ({
        scopeKey: current.scopeKey,
        count: current.count + THREAD_LIST_SETTLED_PAGE_COUNT,
      })),
    settledShelfExpanded,
    toggleSettledShelf: () => setSettledShelfExpanded((value) => !value),
    snoozedShelfExpanded,
    toggleSnoozedShelf: () => setSnoozedShelfExpanded((value) => !value),
    workingShelfExpanded,
    toggleWorkingShelf: () => setWorkingShelfExpanded((value) => !value),
    needsInputExpanded,
    toggleNeedsInput: () => setNeedsInputExpanded((value) => !value),
    visibleNeedsInputThreads,
    needsInputElsewhereKeys: needsInputAcross.elsewhereKeys,
    workingElsewhereKeys: workingAcross.elsewhereKeys,
    projectFolders,
    expandProjectFolders: (open: boolean) => {
      if (!projectFolders) return;
      setProjectExpanded(
        projectFolders.flatMap(({ group }) => sidebarFolderExpansionKeys(group)),
        open,
      );
      setShowAllFolderKeys((current) => {
        const next = new Set(current);
        for (const { group } of projectFolders) {
          if (open) next.add(group.projectKey);
          else next.delete(group.projectKey);
        }
        return next;
      });
    },
    toggleProjectFolder: (group: SidebarProjectSnapshot, all: boolean) => {
      const keys = sidebarFolderExpansionKeys(group);
      const expand = !resolveProjectExpanded(projectExpandedById, keys);
      if (all)
        setShowAllFolderKeys((current) => {
          const next = new Set(current);
          if (expand) next.add(group.projectKey);
          else next.delete(group.projectKey);
          return next;
        });
      setProjectExpanded(keys, expand);
    },
    toggleProjectFolderShowAll: (projectKey: string) =>
      setShowAllFolderKeys((current) => {
        const next = new Set(current);
        if (!next.delete(projectKey)) next.add(projectKey);
        return next;
      }),
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    /** Each thread once, though it can have two rows. */
    orderedThreadKeys: [...new Set(orderedThreads.map(threadShellKey))],
    orderedRowIds: [
      ...captainThreads.map(threadShellKey),
      ...superpins.rows.map((thread) => `:superpin:${threadShellKey(thread)}`),
      ...awayRowIds(shownNeedsInput, nesting.keptKeys),
      ...afterNeeds.map(threadShellKey),
      ...awayRowIds(shownWorking, nesting.keptKeys),
      ...listedAside.map(threadShellKey),
    ],
    threadByKey: new Map(orderedThreads.map((thread) => [threadShellKey(thread), thread] as const)),
    // Every listed thread, also those a collapsed shelf does not render. A group move writes keys
    // to members away in Working, which have no row while the shelf is closed.
    listedThreadByKey: new Map(
      partition.visibleThreads.map((thread) => [threadShellKey(thread), thread] as const),
    ),
    settledThreadKeys: new Set(settledThreads.map(threadShellKey)),
    snoozedThreadKeys: new Set(snoozedThreads.map(threadShellKey)),
    sectionByThreadKey,
    pinnedKeys: pinnedThreads.map(threadShellKey),
    activeKeys: activeThreads.map(threadShellKey),
  };
}

function partitionSidebarThreads(input: SidebarThreadPartitionInput) {
  const {
    threads,
    scopedProjectKeys,
    delegatedUnderParent,
    serverConfigs,
    optimisticDrop,
    workingShelfEnabled,
    needsInputEnabled,
    sortActiveBySend,
  } = input;
  const preciseNow = new Date().toISOString();
  const inboxObservation = inboxReturns.observe(workingShelfEnabled ? threads : null);
  // Availability gates dragging only; sorting stays consistent across clients.
  const partition = partitionThreadList({
    threads,
    now: preciseNow,
    scopedProjectKeys,
    delegatedUnderParent,
    workingShelfEnabled,
    workingIncludesPinnedAndGrouped: WORKING_INCLUDES_PINNED_AND_GROUPED,
    // custom: (tkstang/pinned-only)
    pinnedThreadsOnly: true,
    needsInputEnabled,
    isCaptain: input.isCaptain,
    sortActiveBySend,
    isWorking: inboxObservation.isWorking,
    inboxReturnAt: inboxObservation.returnedAt,
    sortSettled,
    overrideThread:
      optimisticDrop === null
        ? undefined
        : (thread, threadKey) => {
            if (optimisticDrop.key !== threadKey) {
              // A drop can pin a member of the thread's group. Hold it in Pinned until that lands.
              const orderKey = optimisticDrop.assignedKeys.get(threadKey);
              return optimisticDrop.section === "pinned" &&
                orderKey !== undefined &&
                thread.pinnedAt == null
                ? {
                    section: "pinned",
                    thread: {
                      ...thread,
                      pinnedAt: optimisticDrop.occurredAt,
                      pinOrderKey: orderKey,
                    },
                  }
                : null;
            }
            const projected = applySidebarThreadDrop(
              thread,
              optimisticDrop.section,
              optimisticDrop.occurredAt,
              optimisticDrop.assignedKeys.get(threadKey),
            );
            const grouped = optimisticDrop.group
              ? { ...projected, group: optimisticDrop.group.to }
              : projected;
            const section: SidebarSection =
              optimisticDrop.section === "settled"
                ? "settled"
                : needsInputEnabled && isThreadAwaitingUser(projected)
                  ? "needsInput"
                  : WORKING_INCLUDES_PINNED_AND_GROUPED
                    ? workingShelfEnabled && isThreadWorking(projected)
                      ? "working"
                      : optimisticDrop.section
                    : optimisticDrop.section === "pinned"
                      ? "pinned"
                      : workingShelfEnabled && !grouped.group && isThreadWorking(projected)
                        ? "working"
                        : "active";
            return {
              section,
              thread: optimisticDrop.clearsSnooze
                ? grouped
                : { ...grouped, snoozedAt: thread.snoozedAt, snoozedUntil: thread.snoozedUntil },
            };
          },
  });
  const draggableThreadKeys = resolveSidebarReorderableThreadKeys({
    threads: partition.visibleThreads,
    serverConfigs,
    connectedEnvironmentIds: input.connectedEnvironmentIds,
  });
  const heldInOrder = (
    items: readonly EnvironmentThreadShell[],
    section: SidebarOptimisticDrop["section"],
  ) =>
    optimisticDrop?.section !== section || optimisticDrop.order === null
      ? items
      : orderItemsByPreferredIds({
          items,
          preferredIds: optimisticDrop.order,
          getId: threadShellKey,
        });
  return {
    // custom: a held pin can stand apart from others of its group (tkstang/pinned-only)
    pinnedThreads: adjacentGroupMembers(heldInOrder(partition.pinnedThreads, "pinned")),
    draggableThreadKeys,
    activeThreads: heldInOrder(partition.activeThreads, "active"),
    // custom: with the threads away in Needs you or Working (tkstang/thread-nesting)
    pinnedInOrder: adjacentGroupMembers(heldInOrder(partition.pinnedPlaces, "pinned")),
    activeInOrder: heldInOrder(partition.activePlaces, "active"),
    captainThreads: partition.captainThreads,
    needsInputThreads: partition.needsInputThreads,
    workingThreads: partition.workingThreads,
    snoozedThreads: partition.snoozedThreads,
    settledThreads: partition.settledThreads,
    visibleThreads: partition.visibleThreads,
    searchableThreads: partition.searchableThreads,
    pinnedPlaces: partition.pinnedPlaces,
    activePlaces: partition.activePlaces,
    snoozeNow: preciseNow,
    inboxReturnAt: inboxObservation.returnedAt,
  };
}

/**
 * Custom (tkstang/sidebar-attention): Needs Input and Working across every Space, without the
 * project scope, for the Space badges and the status strip. Sections follow the list's own rules
 * whether or not the list shows them. The clock key repartitions it like the list.
 */
function partitionEverySpace(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly clockKey: string;
  readonly hiddenMates: ReadonlySet<string>;
}) {
  const partition = partitionThreadList({
    threads: input.threads,
    now: new Date().toISOString(),
    delegatedUnderParent: input.delegatedUnderParent,
    workingShelfEnabled: true,
    workingIncludesPinnedAndGrouped: true,
    needsInputEnabled: true,
    isWorking: inboxReturns.isWorking,
    // Settled is never read, so it is left unsorted.
    sortSettled: (settled) => settled,
  });
  // custom: (tkstang/captain-team)
  const listed = (threads: readonly EnvironmentThreadShell[]) =>
    input.hiddenMates.size === 0
      ? threads
      : threads.filter((thread) => !input.hiddenMates.has(threadShellKey(thread)));
  return {
    needsInputThreads: listed(partition.needsInputThreads),
    workingThreads: listed(partition.workingThreads),
    // custom: open threads at rest that need nothing (tkstang/list-order)
    idleThreads: listed([...partition.pinnedThreads, ...partition.activeThreads]),
    /** Hidden mates too, for the Captains view. */
    withMates: { waiting: partition.needsInputThreads, working: partition.workingThreads },
    searchableThreads: partition.visibleThreads,
    // custom: what captains are picked from (tkstang/captains-list)
    openThreads: partition.visibleThreads.filter((thread) => thread.settledOverride !== "settled"),
  };
}

/** Custom (tkstang/metas-view): a heading's threads, with those of the groups inside it. */
const groupThreads = (
  outline: Parameters<typeof SidebarThreadGroup>[0]["outline"] | undefined,
): readonly EnvironmentThreadShell[] => [
  ...(outline?.members ?? []),
  ...(outline?.innerMembers ?? []),
];

function isOptimisticDropReleased(input: {
  readonly optimisticDrop: SidebarOptimisticDrop;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly pinnedKeys: readonly string[];
  readonly activeKeys: readonly string[];
  readonly now: string;
}): boolean {
  const { optimisticDrop, threads, pinnedKeys, activeKeys, now } = input;
  const canonicalByKey = new Map(
    threads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const thread = canonicalByKey.get(optimisticDrop.key);
  if (thread === undefined || thread.archivedAt !== null) {
    return true;
  }
  const canonicalSection = effectiveSnoozed(thread, { now })
    ? "snoozed"
    : thread.settledOverride === "settled"
      ? "settled"
      : thread.pinnedAt != null
        ? "pinned"
        : "active";
  if (
    canonicalSection !== optimisticDrop.sourceSection &&
    canonicalSection !== optimisticDrop.section
  ) {
    return true;
  }
  // The group write goes last, so the drop holds its place until that write lands.
  // With thread groups off the shells list no group, so the write could never show here.
  if (
    optimisticDrop.group &&
    (thread.group?.id ?? null) === optimisticDrop.group.from &&
    readEnvironmentThreadGroupsEnabled(thread.environmentId)
  )
    return false;
  if (optimisticDrop.order === null) {
    // Settle emits unpin/unsnooze too; hold projected fields and sort times until the whole move completes.
    if (
      canonicalSection === optimisticDrop.section &&
      thread.pinnedAt == null &&
      (!optimisticDrop.clearsSnooze || thread.snoozedUntil == null)
    ) {
      return true;
    }
    return false;
  }
  if (canonicalSection !== optimisticDrop.section) return false;
  if (optimisticDrop.clearsSnooze && thread.snoozedUntil != null) return false;
  const destinationKeys = optimisticDrop.section === "pinned" ? pinnedKeys : activeKeys;
  const canonicalDestination = destinationKeys.flatMap((key) => {
    const canonical = canonicalByKey.get(key);
    return canonical === undefined ? [] : [canonical];
  });
  const keyByThread = new Map(
    canonicalDestination.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      (optimisticDrop.section === "pinned" ? thread.pinOrderKey : thread.activeOrderKey) ?? null,
    ]),
  );
  const heldOrder = optimisticDrop.order;
  const heldKeys = new Set(heldOrder);
  const membershipChanged =
    destinationKeys.length !== heldOrder.length ||
    destinationKeys.some((key) => !heldKeys.has(key));
  const foreignKeyLanded = destinationKeys.some((threadKey) => {
    const currentKey = keyByThread.get(threadKey) ?? null;
    if (currentKey === (optimisticDrop.keysAtDrop.get(threadKey) ?? null)) return false;
    return currentKey !== optimisticDrop.assignedKeys.get(threadKey);
  });
  // A group move also writes members away in Working, which the destination does not list.
  const storedKeyOf = (threadKey: string) => {
    const canonical = canonicalByKey.get(threadKey);
    return canonical === undefined
      ? undefined
      : ((optimisticDrop.section === "pinned" ? canonical.pinOrderKey : canonical.activeOrderKey) ??
          null);
  };
  const allAssignmentsLanded = [...optimisticDrop.assignedKeys].every(
    ([threadKey, orderKey]) =>
      (keyByThread.has(threadKey) ? keyByThread.get(threadKey) : storedKeyOf(threadKey)) ===
      orderKey,
  );
  return membershipChanged || foreignKeyLanded || allAssignmentsLanded;
}

// Build maps in a hook so the compiler can prove they are frozen and cache them.
function useSidebarLookups(excludedEnvironmentIds: ReadonlySet<EnvironmentId>) {
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const allServerConfigs = useServerConfigEnvironmentIds();
  const serverConfigs =
    excludedEnvironmentIds.size === 0
      ? allServerConfigs
      : new Set([...allServerConfigs].filter((id) => !excludedEnvironmentIds.has(id)));
  const providerEntriesByEnvironment = useAtomValue(sidebarProviderEntriesAtom);
  // custom: the sidebar names environments by their sidebar-only nicknames (tkstang/sidebar-attention)
  const projectGroups = useSidebarProjectGroups({
    environmentNicknames: true,
    excludedEnvironmentIds,
  });
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const projectIconFallbacksByKey = useAtomValue(projectIconFallbacksByKeyAtom(groupingSettings));
  const environmentNicknames = useSidebarSpacesStore((state) => state.environmentNicknames);
  const environmentLabelById = new Map(
    environments.map(
      (environment) =>
        [
          environment.environmentId,
          resolveEnvironmentNickname(
            environmentNicknames,
            environment.environmentId,
            environment.label,
          ),
        ] as const,
    ),
  );
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const projectDisplayNameByKey = projectDisplayNamesByKey(
    projects,
    projectGroups.map((group) => ({
      key: group.projectKey,
      label: group.displayName,
      memberProjectRefs: group.memberProjectRefs,
    })),
  );
  return {
    // custom: the environment filter shows the sidebar's nicknames too (tkstang/sidebar-attention)
    environments: environments.map((environment) => ({
      ...environment,
      label: environmentLabelById.get(environment.environmentId) ?? environment.label,
    })),
    projects,
    serverConfigs,
    projectGroups,
    environmentLabelById,
    providerEntriesByEnvironment,
    projectByKey,
    projectDisplayNameByKey,
    projectIconFallbacksByKey,
  };
}

function canOperateThreads(
  threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
  triage = false,
): boolean {
  return threads.every((thread) =>
    triage
      ? threadTriagePermitted(thread.environmentId)
      : readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope),
  );
}

function checkThreadOperations(
  threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
  triage = false,
  m: M,
): boolean {
  if (canOperateThreads(threads, triage)) return true;
  toastManager.add({
    type: "error",
    title: m(msg("Thread action unavailable")),
    description: m(msg("This connection cannot change one or more selected threads.")),
  });
  return false;
}

const SIDEBAR_DRAG_DISTANCE = 6;

// dnd-kit's 20% edge zone at full speed runs the list away while the pointer rests near the bottom.
const SIDEBAR_AUTO_SCROLL: AutoScrollOptions = { threshold: { x: 0, y: 0.05 }, acceleration: 3 };
// custom: pickup grows labels below the tiles. Compensating the scroll would move
// the drop targets out from under the pointer (tkstang/captains-section).
const GRID_AUTO_SCROLL: AutoScrollOptions = {
  ...SIDEBAR_AUTO_SCROLL,
  layoutShiftCompensation: false,
};

const SIDEBAR_DRAG_LABEL_HEIGHT = 24;
// custom: a Space window's sidebar does not drag (tkstang/space-window)
const NO_DND_SENSORS: ReturnType<typeof useSensors> = [];

// Continuations that outlive a render read the open thread from the router.
// custom: a Space window's sidebar reads its own open thread (tkstang/space-window)
function readRouteThreadKey(router: AnyRouter, host: SidebarHost | null): string | null {
  if (host !== null) {
    const ref = host.readOpenThreadRef();
    return ref === null ? null : scopedThreadKey(ref);
  }
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const draft =
    target?.kind === "draft"
      ? useComposerDraftStore.getState().getDraftSession(target.draftId)
      : null;
  const ref = resolveActiveThreadRouteRef(target, draft);
  return ref === null ? null : scopedThreadKey(ref);
}

export default function Sidebar({ routeReveal }: { routeReveal: SidebarRouteReveal }) {
  const gt = useGT();
  const messages = useMessages();
  const sidebarHost = useSidebarHost();
  const view = useSidebarViewStore((s) => (sidebarHost?.fixedSpace ? "threads" : s.view));
  const inboxOpen = view === "inbox";
  const inboxExcluded = useSidebarViewStore((s) => s.inboxExcluded);
  const savedExcluded = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const excludedIds = inboxOpen ? inboxExcluded : savedExcluded;
  const excludedEnvironmentIds = new Set(excludedIds);
  const {
    environments,
    projects,
    serverConfigs,
    projectGroups,
    environmentLabelById,
    providerEntriesByEnvironment,
    projectByKey,
    projectDisplayNameByKey,
    projectIconFallbacksByKey,
  } = useSidebarLookups(inboxOpen ? new Set() : excludedEnvironmentIds);
  const delegatedUnderParent = useDelegatedUnderParent();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const composerRef = useComposerHandleContext();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const confirmThreadDelete = useClientSettings((s) => s.confirmThreadDelete);
  const confirmThreadArchive = useClientSettings((s) => s.confirmThreadArchive);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  const threadPopoutWindowsEnabled = useClientSettings((s) => s.threadPopoutWindowsEnabled);
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const {
    settleThread,
    unsettleThread,
    snoozeThread,
    unsnoozeThread,
    pinThread,
    superpinThread,
    unpinThread,
    confirmAndUnpinThread,
    requestThreadGroupUnpinConfirmation,
    requestThreadsUnpinConfirmation,
    turnThreadIntoProject,
    reorderPinnedThread,
    reorderActiveThread,
    markThreadUnread,
    archiveThread,
    deleteThread,
  } = useThreadActions();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const regenerateThreadTitle = useOrchestrationCommand(threadEnvironment.regenerateTitle, {
    reportFailure: false,
  });
  const setThreadGroup = useOrchestrationCommand(threadEnvironment.setGroup, {
    reportFailure: false,
  });
  const { copyToClipboard: copyPathToClipboard } = useCopyToClipboard<{ path: string }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy path`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    },
  });
  const { copyToClipboard: copyBranchToClipboard } = useCopyToClipboard<{ branch: string }>({
    target: {
      target: "branch name",
      unavailableMessage: msg("Clipboard API is unavailable while copying branch name."),
      failureMessage: msg("Failed to copy branch name to the clipboard."),
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy branch`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    },
  });
  const { copyToClipboard: copyThreadIdToClipboard } = useCopyToClipboard<{ threadId: ThreadId }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy thread ID`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    },
  });
  const boringSidebarEnabled = useClientSettings((settings) => settings.boringSidebarEnabled);
  const manualProjectOrder = useClientSettings(
    (settings) => settings.sidebarProjectSortOrder === "manual",
  );
  const folderRowsMultiline = useClientSettings((settings) => settings.boringSidebarMultilineRows);
  const groupTintEnabled = useClientSettings((settings) => settings.sidebarThreadGroupTint);
  const storedRowLayout = useClientSettings((settings) => settings.sidebarRowLayout);
  const calm = useSidebarCalmStore();
  const inOwnOrder = useSidebarSortStore(isOwnOrder);
  const newThreadContext = useHandleNewThread();
  // Row callbacks capture only the handler; the rest of the context changes with the route.
  const { handleNewThread } = newThreadContext;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  // custom: selected groups too (tkstang/bulk-send)
  const clearSelection = clearSidebarSelection;
  const toggleThreadSelection = useThreadSelectionStore((s) => s.toggleThread);
  const rangeSelectTo = useThreadSelectionStore((s) => s.rangeSelectTo);
  const acknowledgeWoke = useMarkThreadVisited();
  // A Settings or Usage modal keeps the thread behind it current.
  const shownRouteTarget = useShownThreadRouteTarget().shownTarget;
  // custom: a Space window's sidebar follows its own open thread, not the route (tkstang/space-window)
  const ownerWindow = useOwnerWindow();
  const routeTarget = sidebarHost ? sidebarHost.openTarget : shownRouteTarget;
  // Read matches, not location, so this agrees with the params routeTarget reads.
  const routeUtilityPathname = useMatches({
    select: (matches) =>
      sidebarHost
        ? null
        : (matches.find((match) => isSidebarUtilityPage(match.pathname))?.pathname ?? null),
  });
  const routeDraftThread = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getDraftSession(routeTarget.draftId) : null,
  );
  const routeDraftRedirect = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getPromotedDraftRedirect(routeTarget.draftId) : null,
  );
  const environmentMachineById = useEnvironmentMachines();
  const projectGroupsRef = useRef(projectGroups);
  // custom: a Space window's sidebar lists its fixed Space (tkstang/space-window)
  const { persistedScopeKeys: persistedProjectScopeKeys } = useSidebarSpaceScope();
  const setPersistedProjectScopeKeys = useUiStateStore((store) => store.setSidebarProjectScopeKeys);
  const allProjectSnapshotsReady = useAllEnvironmentProjectSnapshotsReady();
  const allProjectConfigsReady = useAtomValue(environmentProjects.projectConfigsReadyAtom);
  // Hold dropped rows until server placement is confirmed; block another pickup from replacing the hold.
  const [optimisticDrop, setOptimisticDrop] = useState<SidebarOptimisticDrop | null>(null);
  const threadSearchInputRef = useRef<HTMLInputElement>(null);
  const clearSearchHistoryRef = useRef<HTMLButtonElement>(null);
  const projectScopeTriggerRef = useRef<HTMLButtonElement>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState("");
  const recentSearches = useSearchQueryHistoryStore((state) => state.queries);
  const [searchHighlight] = useState(createSearchHighlight);
  const isSearchHighlightMoved = useStore(searchHighlight, ({ key }) => key !== null);
  const [lostSearchHighlightKey, setLostSearchHighlightKey] = useState<string | null>(null);
  const clearSearchHighlight = () => searchHighlight.setState({ key: null, scrollIntoView: true });
  const connectedEnvironmentIds = useConnectedEnvironmentIds().filter(
    (id) => !excludedEnvironmentIds.has(id),
  );
  const queuePendingFileDrop = useSidebarPendingFileDropStore((s) => s.queuePendingFileDrop);
  const clearPendingFileDrop = useSidebarPendingFileDropStore((s) => s.clearPendingFileDrop);
  const [renamingThreadRef, setRenamingThreadRef] = useState<ScopedThreadRef | null>(null);
  const canOperateRenamingThread = useEnvironmentScope(
    renamingThreadRef?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  // Losing operate access cancels the rename without committing the title, so
  // the editor does not return and take focus when access comes back.
  if (renamingThreadRef !== null && !canOperateRenamingThread) setRenamingThreadRef(null);
  const renamingThreadKey =
    renamingThreadRef !== null && canOperateRenamingThread
      ? scopedThreadKey(renamingThreadRef)
      : null;
  const [renamingRow, setRenamingRow] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState("");
  const renamingOriginalTitleRef = useRef("");
  const settlingThreadKeysRef = useRef(new Set<string>());
  const threadListRef = useRef<HTMLUListElement | null>(null);
  const searchResultsListRef = useRef<HTMLUListElement | null>(null);
  const sidebarContentRef = useRef<HTMLDivElement | null>(null);
  // custom: where the Space bar draws its dots, above the footer (tkstang/space-dots)
  const [spaceDotsSlot, setSpaceDotsSlot] = useState<HTMLElement | null>(null);
  const dragLabelOffsetRef = useRef(0);
  const dragCarriedRef = useRef<{ height: number; contentHeight: number } | null>(null);
  const listMotionRef = useRef<ReturnType<typeof createSidebarListMotion> | null>(null);
  const shiftGuardRef = useRef<ReturnType<typeof createSidebarShiftGuard> | null>(null);
  const [dragState, setDragState] = useState<{
    readonly activeKey: string;
    readonly activeSection: SidebarSection;
    readonly occurredAt: string;
    readonly activationY: number | null;
    readonly keepTop: boolean;
    readonly targetSection: SidebarSection | null;
    /** The group the dragged thread would join or stay in. */
    readonly targetGroup: string | null;
    readonly contextDrag: boolean;
    /** custom: a release joins the lit group, whatever the sorting shows (tkstang/group-nesting) */
    readonly joinsGroup: boolean;
    /** How far drop hints and a row turning into a card can reach past the list end. */
    readonly reach: number;
  } | null>(null);
  const dragSensorRef = useRef<SidebarPointerSensor | null>(null);
  /** Custom (tkstang/thread-nesting): the dragged row does not move with the pointer. */
  const dragStaysRef = useRef(false);
  const contextDragKeyRef = useRef<string | null>(null);
  const folderMoveRowRef = useRef<HTMLElement | null>(null);
  const dragScrollRef = useRef<{
    readonly viewport: Element;
    // custom: a held drag moves it (tkstang/thread-nesting)
    top: number;
    readonly labelHeight: number;
    outside: boolean;
  } | null>(null);
  const [actionSweep, setActionSweep] = useState<{
    action: SidebarSweepAction;
    keys: ReadonlySet<string>;
  } | null>(null);
  const snoozingThreadKeysRef = useRef(new Set<string>());
  const removeFromSelection = useThreadSelectionStore((s) => s.removeFromSelection);
  const openAddProjectCommandPalette = useStableCallback(() => {
    if (isMobile) setOpenMobile(false);
    openCommandPalette({ open: "add-project" });
  });
  const routeThreadRef = resolveActiveThreadRouteRef(
    routeTarget,
    routeDraftThread,
    routeDraftRedirect,
  );
  const routeThreadKey = routeThreadRef ? scopedThreadKey(routeThreadRef) : null;
  const pagePanelRef = usePagePanelRef();
  const shortcutPanelRef = routeThreadRef ?? pagePanelRef;

  // A selection made under one scope can hold threads the next scope hides.
  // The viewport outlives the scope and does not anchor, so a new list starts at the top.
  const setProjectScopeKeys = useStableCallback((keys: readonly string[]) => {
    // custom: a Space window's Space is fixed; the stored filter is the main window's (tkstang/space-window)
    if (sidebarHost?.fixedSpace) return;
    clearSelection();
    showPickedSpace();
    setPersistedProjectScopeKeys(keys);
    scrollSidebarToTop(sidebarContentRef.current);
  });
  // A scope whose project is gone reads as all projects once every snapshot has
  // loaded. The stored keys are left alone, so the scope returns with its project.
  // An archived project's scope reads as all projects, matching the menu.
  const scopeGroups = pickableProjectGroups(projectGroups);
  // custom: a held Space names the filter in the Space bar (tkstang/spaces-poc)
  const spaceHeld = useSidebarSpacesStore(
    (state) => resolveHeldSelection(state, persistedProjectScopeKeys) !== null,
  );
  // custom: a Space narrowed from the header dropdown lists its narrowed members (tkstang/space-dropdown)
  const listedProjectScopeKeys = useListedScopeKeys(persistedProjectScopeKeys);
  const narrowedSpace = useNarrowedSpace(persistedProjectScopeKeys);
  const resolveProjectScope = (keys: readonly string[]) =>
    resolveSidebarProjectScope({
      groups: projectGroups,
      keys,
      settings: projectGroupingSettings,
      canClearMissingScope: allProjectSnapshotsReady && allProjectConfigsReady,
    });
  const chosenProjectScope = resolveProjectScope(listedProjectScopeKeys);
  const isSearchingThreads = threadSearchQuery.trim().length > 0;
  const showRecentSearches = searchFocused && !isSearchingThreads && recentSearches.length > 0;
  const searching = isSearchingThreads || showRecentSearches;
  const sidebarView = useSidebarView({
    contentRef: sidebarContentRef,
    view,
    enabled: !sidebarHost?.fixedSpace,
    isSearching: searching,
    onEndSearch: () => {
      changeThreadSearch("");
      setSearchFocused(false);
    },
  });
  const showCaptains = view === "captains" && !searching;
  // custom: Metas by their groups are the thread list itself, narrowed (tkstang/metas-view)
  const metasOpen = view === "metas";
  const metasGroups = useMetasViewStore((state) => state.arrangement !== "metas") && metasOpen;
  const showMetas = metasOpen && !metasGroups && !searching;
  // custom: these views share the list and its Space, without visitors or drafts (tkstang/superpin)
  const superpinsOpen = view === "superpins";
  const filteredList = metasGroups || superpinsOpen;
  const showThreadList = (view === "threads" || filteredList) && !searching;
  const showInbox = inboxOpen && !searching;
  // Inbox and the hat use independent machine filters on the same partition.
  const shells = useQuietThreadShells(isSearchingThreads);
  // custom: only the local Space sees through its snooze (tkstang/snooze-needs)
  const activeSpaceId = useSidebarSpacesStore((state) =>
    resolveActiveSpaceId(state, persistedProjectScopeKeys),
  );
  const inside = sidebarHost?.fixedSpace?.selection.spaceId ?? activeSpaceId ?? undefined;
  const allThreads = useSidebarThreadsWithReplyAsks(shells, useHeldNeeds(inside));
  const threads =
    inboxOpen || excludedEnvironmentIds.size === 0
      ? allThreads
      : allThreads.filter((thread) => !excludedEnvironmentIds.has(thread.environmentId));
  // custom: thread groups the split header dropdown lists (tkstang/space-dropdown)
  const spaceGroupChoices = useSpaceGroupChoices(threads);
  const promotingDraftThreadKeys = usePromotingDraftThreadKeys();
  const listedThreads =
    promotingDraftThreadKeys.length === 0
      ? threads
      : threads.map((thread) =>
          promotingDraftThreadKeys.includes(threadShellKey(thread))
            ? asLaunchingThread(thread)
            : thread,
        );
  // custom: opening a guest tile must not widen a project filter (tkstang/captains-in-spaces)
  const origins = useThreadOrigins(allThreads);
  const sidebarTeams = useSidebarTeams({ origins, connectedEnvironmentIds });
  const [everywhere] = useCaptainsEverywhere();
  const snoozeWakeClock = useSnoozeWakeClock(allThreads);
  const captainList =
    view === "threads" && !searching
      ? captainSection(sidebarTeams.teams, sidebarTeams.places, everywhere)
      : null;
  const routeRowThreadKey =
    routeThreadRef === null
      ? null
      : scopedThreadKey(resolveListedAncestorThreadRef(routeThreadRef, threads));
  const openGlobalTile =
    routeRowThreadKey &&
    captainList?.globalTile(origins.threadByKey.get(routeRowThreadKey), snoozeWakeClock);
  // The open draft's first send names its thread in place; a finalized draft reached by
  // navigation resolves through its redirect instead, and still reveals.
  const routeKeyInPlace = routeDraftThread?.promotedTo != null;
  // An unsent draft or a utility page such as Pull Requests lists no row but is
  // still a route, so returning to the previous thread counts as a new route;
  // null is left for Settings' gap.
  const routeRevealKey =
    routeRowThreadKey ??
    (routeTarget?.kind === "draft"
      ? `draft:${routeTarget.draftId}`
      : routeUtilityPathname === null
        ? null
        : `page:${routeUtilityPathname}`);

  // History, the palette and links can open a thread the scope hides or the list
  // scrolled away; a remount starts at the top, so each mount scrolls to the open
  // thread once. Render decides the widening, so the first frame of the new route
  // already lists the row; the active row's ref callback scrolls to it.
  const { hiddenThread: revealHiddenThread } = resolveSidebarRouteReveal({
    reveal: routeReveal,
    routeKey: routeRevealKey,
    routeKeyInPlace,
    isSearching: !showThreadList,
    scopedProjectKeys: chosenProjectScope.scopedProjectKeys,
    delegatedUnderParent,
    // An unsent draft's key names no thread, so it never scans the list.
    findThread: (key) =>
      key === routeRowThreadKey
        ? threads.find((candidate) => threadShellKey(candidate) === key)
        : undefined,
  });
  // custom: a selected Space lists the open thread in place instead of widening (tkstang/spaces-poc)
  const spaceReveal = useSpaceRouteReveal({
    threads,
    scopedProjectKeys: chosenProjectScope.scopedProjectKeys,
    spaceProjectGroups: chosenProjectScope.projectGroups,
    allProjectGroups: projectGroups,
  });
  // custom: an open thread the held Space leaves out lists on its own (tkstang/space-visitor)
  const spaceVisitorThread = resolveSpaceVisitor({
    // custom: a filtered view has no visitor row (tkstang/superpin)
    includes: filteredList || openGlobalTile ? null : spaceReveal.includes,
    revealOpenThread: spaceReveal.revealOpenThread,
    isSearching: isSearchingThreads,
    // Only a thread the list could show: not archived, and not one listed under its parent.
    routeThread: filterVisibleThreadListThreads(
      listedThreads.filter((candidate) => threadShellKey(candidate) === routeRowThreadKey),
      { delegatedUnderParent },
    )[0],
  });

  const revealProjectGroup =
    revealHiddenThread === null
      ? undefined
      : scopeGroups.find((group) =>
          group.memberProjectRefs.some(
            (ref) =>
              ref.environmentId === revealHiddenThread.environmentId &&
              ref.projectId === revealHiddenThread.projectId,
          ),
        );
  // A thread of an archived or missing project has no scope to add, so all projects show.
  // custom: a held Space lists the open thread on its own instead of adding its project (tkstang/spaces-poc)
  const widenedProjectScopeKeys =
    revealHiddenThread === null || spaceReveal.held || openGlobalTile
      ? null
      : revealProjectGroup === undefined
        ? []
        : [...persistedProjectScopeKeys, revealProjectGroup.projectKey];
  const {
    projectScopeKeys,
    projectGroups: scopedProjectGroups,
    scopedProjectKeys: chosenOrWidenedProjectKeys,
  } = widenedProjectScopeKeys === null
    ? chosenProjectScope
    : resolveProjectScope(widenedProjectScopeKeys);
  const scopedProjectKeys = spaceReveal.held
    ? spaceReveal.scopedProjectKeys
    : chosenOrWidenedProjectKeys;
  // Inbox resolves all machines. Its temporary project keys must not reset Show more in Settled.
  const projectScopeKey = inboxOpen ? null : JSON.stringify([projectScopeKeys, savedExcluded]);
  const changeEnvironmentFilter = useStableCallback((next: ReadonlySet<EnvironmentId>) => {
    // custom: a held Space keeps its keys, or the Space would drop; hidden environments
    // leave its listing through the thread filter alone (tkstang/spaces-poc)
    const keys =
      resolveHeldSelection(useSidebarSpacesStore.getState(), persistedProjectScopeKeys) !== null
        ? persistedProjectScopeKeys
        : filterSidebarProjectScopeKeysByEnvironment({
            groups: projectGroups,
            environmentIds: environments.map((environment) => environment.environmentId),
            keys: persistedProjectScopeKeys,
            settings: projectGroupingSettings,
            excludedEnvironmentIds: next,
          });
    clearSelection();
    clearSearchHighlight();
    scrollSidebarToTop(sidebarContentRef.current);
    useUiStateStore.setState({
      sidebarExcludedEnvironmentIds: [...next],
      sidebarProjectScopeKeys: [...keys],
    });
  });
  const toggleProjectScopeKey = useStableCallback((key: string) =>
    setProjectScopeKeys(
      projectScopeKeys.includes(key)
        ? persistedProjectScopeKeys.filter(
            (candidate) =>
              resolveSidebarProjectScopeKey({
                groups: projectGroups,
                key: candidate,
                settings: projectGroupingSettings,
              }) !== key,
          )
        : [...persistedProjectScopeKeys, key],
    ),
  );
  // The widened scope outlives the reveal, so it is written back to the persisted
  // scope. Route changes arrive from history, links and the palette, and only this
  // component holds the project groups that decide a widening, so no single
  // navigation handler can make the write.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes a route reveal's widened project scope back to the persisted sidebar scope and clears selection
  useEffect(() => {
    if (widenedProjectScopeKeys === null) return;
    clearSelection();
    setPersistedProjectScopeKeys(widenedProjectScopeKeys);
  }, [widenedProjectScopeKeys, setPersistedProjectScopeKeys]);
  const revealActiveRow = useActiveRowReveal(routeReveal, routeRevealKey, routeKeyInPlace);
  const [departingThreadKey, setDepartingThreadKey] = useState<string | null>(null);
  if (departingThreadKey !== null && departingThreadKey !== routeThreadKey) {
    setDepartingThreadKey(null);
  }
  const departRouteThread = (threadKey: string) => setDepartingThreadKey(threadKey);
  const stayOnRouteThread = (threadKey: string) =>
    setDepartingThreadKey((current) => (current === threadKey ? null : current));
  const showProjectEnvironments = projectGroupsSpanEnvironments(projectGroups);
  // custom: Calm and Zen override what is drawn, never what is stored (tkstang/sidebar-calm)
  const rowLayout = applySidebarCalm(resolveSidebarRowLayout(storedRowLayout), calm);
  const scopedProjectRefs = (spaceReveal.folderGroups ?? scopedProjectGroups).flatMap(
    (project) => project.memberProjectRefs,
  );
  const searchEnvironmentLabels =
    environmentLabelById.size > 1
      ? Object.fromEntries(
          connectedEnvironmentIds.flatMap((environmentId) => {
            const label = environmentLabelById.get(environmentId);
            return label === undefined ? [] : [[environmentId, label]];
          }),
        )
      : undefined;
  const threadSearch = useThreadSearch(connectedEnvironmentIds, threadSearchQuery, {
    ...(inboxOpen || spaceReveal.acrossProjects || scopedProjectRefs.length === 0
      ? {}
      : { projectIdsByEnvironment: groupProjectIdsByEnvironment(scopedProjectRefs) }),
    ...(searchEnvironmentLabels === undefined
      ? {}
      : { environmentLabels: searchEnvironmentLabels }),
  });
  const routeDraftIdForRows = routeTarget?.kind === "draft" ? routeTarget.draftId : null;
  const draftTerminalLabels = useDraftTerminalLabels();

  const openProjectSettings = useStableCallback(
    (projectGroup: SidebarProjectSnapshot, projectRef?: ScopedProjectRef) => {
      if (isMobile) {
        setOpenMobile(false);
      }
      void router.navigate({
        to: "/projects/$projectKey",
        params: {
          projectKey: getSidebarProjectSettingsKey(
            projectGroup,
            projectGroupingSettings,
            projects,
            projectRef,
          ),
        },
      });
    },
  );
  const { canPinProjectGroup: canPinProject, setProjectGroupPinned } = useProjectPin();
  const [draggedProjectKey, setDraggedProjectKey] = useState<string | null>(null);
  const draggedProject =
    draggedProjectKey === null
      ? undefined
      : projectGroups.find((group) => group.projectKey === draggedProjectKey);
  const dropProject = useStableCallback((target: SidebarProjectSnapshot) => {
    if (!draggedProject) return;
    useUiStateStore
      .getState()
      .reorderProjects(
        projectGroups,
        projectGroups.indexOf(draggedProject),
        projectGroups.indexOf(target),
      );
    setDraggedProjectKey(null);
  });
  const startThreadInProjectFolder = useStableCallback((group: SidebarProjectSnapshot) => {
    if (isMobile) setOpenMobile(false);
    // custom: Superpins lists no drafts, so show where the new thread goes (tkstang/superpin)
    if (superpinsOpen) returnToThreads();
    const [entry] = buildSidebarProjectPickerEntries({
      groups: [group],
      preferredProjectRef: resolveThreadActionProjectRef({
        ...newThreadContext,
        activeThread: newThreadContext.activeThread ?? undefined,
      }),
    });
    const target = entry?.targetProject ?? group;
    void handleNewThread(readNewThreadProjectRef(scopeProjectRef(target.environmentId, target.id)));
  });
  const handleProjectFolderContextMenu = useStableCallback(
    (
      group: SidebarProjectSnapshot,
      position: { x: number; y: number },
      source: ContextMenuSource,
    ) => {
      const api = readLocalApi();
      if (!api) return;
      const spaceActions = projectSpaceActions(group);
      const snoozes = bulkSnoozeMenu([{ kind: "project", id: group.projectKey }]);
      // custom: hide the project, or a rule for projects like it (tkstang/sidebar-attention)
      const hideActions = projectHideActions(group, () => {
        if (isMobile) setOpenMobile(false);
        void router.navigate({ to: "/settings/sidebar", hash: "hidden-threads" });
      });
      void (async () => {
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            joinMenuGroups<string>([
              [{ id: "new-thread", label: gt`New thread` }],
              [
                ...(canPinProject(group)
                  ? [
                      group.pinned
                        ? { id: "unpin", label: gt`Unpin project`, icon: "pin-off" }
                        : { id: "pin", label: gt`Pin project`, icon: "pin" },
                    ]
                  : []),
                ...(!group.archived ? [...snoozes.items, spaceActions.item] : []),
              ],
              [
                { id: "copy-path", label: gt`Copy path` },
                { id: "project-settings", label: gt`Project settings`, icon: "settings" },
              ],
              hideActions.items,
            ]),
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        if (snoozes.handle(clicked.value) || spaceActions.handle(clicked.value)) return;
        if (hideActions.handle(clicked.value)) return;
        switch (clicked.value) {
          case "new-thread":
            startThreadInProjectFolder(group);
            return;
          case "copy-path":
            copyPathToClipboard(group.workspaceRoot, { path: group.workspaceRoot });
            return;
          case "pin":
          case "unpin":
            setProjectGroupPinned(group, clicked.value === "pin");
            return;
          case "project-settings":
            openProjectSettings(group);
            return;
        }
      })();
    },
  );

  // custom: loaded pages can't predict which older threads belong to a view (tkstang/superpin)
  const filtersGroups = spaceReveal.filtersGroups || filteredList;
  const superpinsView = useSuperpinsView({ open: superpinsOpen, origins, connectedEnvironmentIds });
  // custom: the threads that belong to a Meta (tkstang/metas-view)
  const metasView = useMetasView({
    open: metasOpen,
    // Every machine: who started a thread does not depend on the machine filter.
    origins,
    connectedEnvironmentIds,
  });
  // Search ranks by the real pins, and finds threads of no Meta.
  const metaGroups = isSearchingThreads ? null : metasView.asGroups;
  // custom: a list without its groups, unless they are the view (tkstang/list-order)
  const groupsHidden = useSidebarSortStore((state) => state.hideGroups) && !metasView.groups;
  const groupedThreads = groupsHidden
    ? new Map(listedThreads.map((thread) => [threadShellKey(thread), thread]))
    : null;
  /** A row's thread as it is on the server, with its own group and pin. */
  const realThread = (thread: EnvironmentThreadShell) =>
    metaGroups?.realThread(thread) ?? groupedThreads?.get(threadShellKey(thread)) ?? thread;
  // custom: Spaces, hidden rules and the Filters toggles (tkstang/spaces-poc, tkstang/sidebar-attention)
  const sidebarFilters = useSidebarInboxThreads({
    threads: listedThreads,
    isSearching: isSearchingThreads,
    // custom: opening a guest in Automations must not make it a member (tkstang/captains-in-spaces)
    routeThreadKey: openGlobalTile ? null : routeRowThreadKey,
    // custom: search looks beyond either view (tkstang/superpin)
    spaceReveal: onlyViewThreads(
      spaceReveal,
      isSearchingThreads ? null : (superpinsView.includes ?? metasView.includes),
    ),
    // custom: one project naming for the sidebar and Home's filters (tkstang/home-hidden)
    projectNamesOf: sidebarProjectNamesOf(projectGroups, projects),
    // custom: a Space window has no captains to count on (tkstang/captain-team)
    matesToHide: (filteredKeys) =>
      sidebarHost?.fixedSpace
        ? NO_FILTERED_KEYS
        : sidebarTeams.hidden(
            filterVisibleThreadListThreads(listedThreads, { delegatedUnderParent }),
            {
              filteredKeys,
              // Inbox and the hat beside it have machine filters of their own.
              excludedEnvironmentIds: new Set([...excludedEnvironmentIds, ...savedExcluded]),
              openKey: routeRowThreadKey,
            },
          ),
  });
  const { hiddenMates } = sidebarFilters;
  const countedThreads = sidebarTeams.onCaptains(listedThreads, hiddenMates);
  const inboxHiding = sidebarFilters.hiding;
  const needsInputEverySpace = useSidebarSpacesStore((state) => state.needsInputEverySpace);
  const blockedEverySpace = useSidebarSpacesStore((state) => state.blockedEverySpace);
  const workingEverySpace = useSidebarSpacesStore((state) => state.workingEverySpace);
  const sidebarSpaces = useSidebarSpacesStore((state) => state.spaces);
  const everySpaceRows: EverySpaceRows | null =
    (needsInputEverySpace || blockedEverySpace || workingEverySpace) &&
    // A filtered list stays in the held Space.
    !(isSearchingThreads || filteredList)
      ? {
          needsInput: needsInputEverySpace,
          blocked: blockedEverySpace,
          working: workingEverySpace,
          filteredKeys: sidebarFilters.filteredInSpace,
          memberships: resolveSpaceMemberships(sidebarSpaces, scopeGroups),
        }
      : null;
  const {
    needsInputThreads,
    visibleNeedsInputThreads,
    captainThreads,
    elsewhereKeys,
    guestCaptainKeys,
    spaceVisitorKey,
    needsInputElsewhereKeys,
    workingElsewhereKeys,
    needsInputExpanded,
    toggleNeedsInput,
    pinnedThreads,
    draggableThreadKeys,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    visibleThreads,
    inboxReturnAt,
    workingShelfEnabled,
    snoozeNow,
    searchableThreads,
    settledVisibleCount,
    settledCount,
    olderSettledShelf,
    olderSettledFailed,
    hiddenSettledCount,
    showMoreSettled,
    settledShelfExpanded,
    toggleSettledShelf,
    snoozedShelfExpanded,
    toggleSnoozedShelf,
    workingShelfExpanded,
    toggleWorkingShelf,
    projectFolders,
    expandProjectFolders,
    folds,
    pinnedCount,
    labelsAtRest,
    pinnedOpen,
    activeOpen,
    kindOpen,
    kindCounts,
    toggleProjectFolder,
    toggleProjectFolderShowAll,
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    superpins,
    orderedThreadKeys: allOrderedThreadKeys,
    orderedRowIds,
    threadByKey: normalThreadByKey,
    listedThreadByKey,
    settledThreadKeys,
    snoozedThreadKeys,
    sectionByThreadKey,
    pinnedKeys,
    activeKeys,
    pinnedPlaces,
    activePlaces,
    everySpace,
    firstMates,
    nesting,
    groupNesting,
    pinnedRows,
    activeRows,
  } = useSidebarThreads({
    snoozeWakeClock,
    projectScopeKey,
    scopedProjectKeys,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    threads: countedThreads,
    showSuperpins: !superpinsOpen && !searching,
    captains: captainList,
    captainFilteredKeys: sidebarFilters.filteredKeys,
    hiddenMates,
    inboxHiding,
    metaGroups,
    hideGroups: groupsHidden,
    // The Automations Space lists what the filters leave out.
    filteredKeys: sidebarFilters.automationsOnly ? NO_FILTERED_KEYS : sidebarFilters.filteredKeys,
    filtersGroups,
    acrossProjects: spaceReveal.acrossProjects,
    spaceVisitorThread,
    everySpaceRows,
    delegatedUnderParent,
    routeRowThreadKey,
    departingThreadKey,
    // custom: a held Space supplies its own folders, with a revealed thread's (tkstang/spaces-poc)
    // custom: Metas take the place of project folders too (tkstang/metas-view)
    folderGroups:
      boringSidebarEnabled && !metaGroups
        ? (
            spaceReveal.folderGroups ??
            (scopedProjectGroups.length === 0
              ? // An archived project keeps a folder for its active threads, below the rest.
                [...scopeGroups, ...projectGroups.filter((project) => project.archived)]
              : scopedProjectGroups)
          ).filter(sidebarFilters.keepsProjectFolder)
        : null,
    keepEmptyFolders: (group) =>
      !superpinsOpen &&
      group.projectKey !== spaceReveal.revealFolderKey &&
      (scopedProjectGroups.length > 0 || (group.pinned && !group.archived)),
  });

  const inbox = useInbox({
    // custom: include captains named by Switchboard (tkstang/captain-team)
    teams: sidebarTeams.teams,
    excludedEnvironmentIds,
    open: inboxOpen,
    groups: scopeGroups,
    waiting: everySpace.needsInputThreads,
    idle: everySpace.idleThreads,
    automationKeys: sidebarFilters.automationKeys,
    // custom: hidden mates already left these lists, and a search finds them (tkstang/captain-team)
    filteredKeys: sidebarFilters.keysBesideMates,
    filteredIdleKeys: sidebarFilters.filteredIdleKeys,
  });
  const threadByKey = inboxOpen ? inbox.byKey : normalThreadByKey;
  // A moved captain's source stays listed when the regular sidebar excludes its destination.
  const captainSource =
    inboxOpen && savedExcluded.length
      ? partitionEverySpace({
          threads: countedThreads.filter((thread) => !savedExcluded.includes(thread.environmentId)),
          delegatedUnderParent,
          clockKey: snoozeNow,
          hiddenMates,
        })
      : everySpace;
  const attention = captainAttention({
    waiting: captainSource.withMates.waiting,
    places: sidebarTeams.places,
    original: origins.threadByKey,
    firstMates,
    now: snoozeNow,
  });
  const captains = resolveCaptains({
    attention,
    // custom: include captains named by Switchboard (tkstang/captain-team)
    teams: sidebarTeams.teams,
    listed: captainSource.openThreads,
    waiting: captainSource.needsInputThreads,
    filteredKeys: sidebarFilters.filteredKeys,
    keyOf: threadShellKey,
  });
  // custom: tile data crosses the memoized row boundary as primitives (tkstang/captains-section)
  const tiles = captainTiles(
    captainThreads,
    captains.threads,
    attention,
    sidebarTeams.teams,
    origins.threadByKey,
  );
  const metasList = useMetasList({
    view: metasView,
    open: metasOpen,
    groups: scopeGroups,
    filters: sidebarFilters,
    excludedEnvironmentIds,
    // On the machines the list shows, also while Inbox reads them all.
    everySpace: captainSource,
  });
  const setThreadGroups = useSetThreadGroups();
  const {
    outlines,
    groupOutlines,
    groupOutlinesByGroup,
    toggleGroup,
    setGroupsCollapsed,
    setShelfGroupsCollapsed,
  } = useSidebarOutlines({
    sections: [
      ["needsInput", needsInputExpanded ? visibleNeedsInputThreads : []],
      // custom: the only pinned thread of a group has no heading (tkstang/pinned-only)
      ["pinned", pinnedThreads.filter((thread) => !groupNesting.loosePins.has(thread))],
      ["active", projectFolders === null ? activeThreads : []],
      ["working", workingShelfExpanded ? visibleWorkingThreads : []],
      ["snoozed", snoozedShelfExpanded ? visibleSnoozedThreads : []],
      ["settled", settledShelfExpanded ? renderedSettledThreads : []],
    ],
    // custom: a thread carried from another section is under its parent's heading (tkstang/pinned-only)
    routeKey:
      [...nesting.carried].find(([, rows]) =>
        rows.some((thread) => threadShellKey(thread) === routeRowThreadKey),
      )?.[0] ?? routeRowThreadKey,
    threadKeys: allOrderedThreadKeys,
    settledThreads,
    loadedThreads: threads,
    groupNesting,
  });
  // custom: the rows drawn, which keys and ranges follow (tkstang/thread-nesting)
  const {
    orderedThreadKeys: normallyShown,
    shownKeys,
    shownNested,
    unfoldedKeys,
    setNestsFolded,
  } = useShownThreads({
    nesting,
    threadKeys: allOrderedThreadKeys,
    rowIds: orderedRowIds,
    outlines,
    openThreadKey: routeRowThreadKey,
  });
  const orderedThreadKeys = inboxOpen ? [...inbox.byKey.keys()] : normallyShown;
  const shownRenamingRow =
    renamingThreadKey === null || inboxOpen
      ? renamingThreadKey
      : renameRowOf(renamingThreadKey, renamingRow, {
          rowIds: orderedRowIds,
          shownKeys,
        });
  const hasSecondRows = superpins.rows.length + nesting.keptKeys.size > 0;
  const foldNests = (keys: readonly string[], folded: boolean) => {
    // Only rows that go out of sight leave the selection.
    if (folded) {
      removeFromSelection(
        keys
          .flatMap((key) => shownNested.get(key) ?? [])
          .filter((key) => key !== routeRowThreadKey),
      );
    }
    setNestsFolded(keys, folded);
  };
  const foldableNestKeys = [...nesting.nests].flatMap(([key, { nested }]) =>
    nested.length > 0 ? [key] : [],
  );
  const toggleThreadNest = useStableCallback((key: string) =>
    foldNests([key], unfoldedKeys.has(key)),
  );
  // custom: Shift folds everything under a heading with it (dec_2ai3oiizcthc, tkstang/group-nesting)
  const foldGroupTree = (outline: Parameters<typeof SidebarThreadGroup>[0]["outline"]) => {
    const folded = !(outline.folded ?? outline.collapsed);
    const members = [...(outline.innerMembers ?? []), ...outline.members];
    const keys = new Set(members.map(threadShellKey));
    foldNests(
      foldableNestKeys.filter((key) => keys.has(key)),
      folded,
    );
    setGroupsCollapsed(
      new Set([outline.group.id, ...members.flatMap(({ group }) => (group ? [group.id] : []))]),
      folded,
      outline.section,
    );
  };
  const sectionParent = (section: SidebarSection, key: string) => {
    if (inboxOpen) return inbox.parents.get(key);
    if (section === "captains" || key === spaceVisitorKey) return undefined;
    if (section === "needsInput")
      return needsInputElsewhereKeys.has(key) ? "shelf:needs-input-elsewhere" : "shelf:needs-input";
    if (section === "working" && workingElsewhereKeys.has(key)) return "shelf:working-elsewhere";
    if (section === "active") {
      const kind = metaGroups?.kindOfKey(key);
      if (kind) return `shelf:meta-${kind}`;
      if (!labelsAtRest.active) return undefined;
    }
    return `shelf:${section}`;
  };
  const sectionToggle = (section: "pinned" | "active", kind?: MetaKind) => {
    const id = kind ? `meta-${kind}` : section;
    const expanded = folds.isOpen(id);
    return {
      expanded,
      onToggle: (all: boolean) => {
        if (all) {
          const matches = (key: string) => !kind || metaGroups?.kindOfKey(key) === kind;
          const groups = new Set<string>();
          for (const outline of groupOutlines.values()) {
            if (outline.section !== section) continue;
            const first = outline.members[0] ?? outline.innerMembers?.[0];
            if (first && matches(threadShellKey(first))) groups.add(outline.group.id);
          }
          setGroupsCollapsed(groups, expanded, section);
          const parents = new Set(
            (section === "pinned" ? pinnedThreads : activeThreads).map(threadShellKey),
          );
          setNestsFolded(
            foldableNestKeys.filter((key) => parents.has(key) && matches(key)),
            expanded,
          );
          if (section === "active") expandProjectFolders(!expanded);
        }
        folds.setOpen(id, !expanded);
      },
    };
  };
  const pinnedByGroup = pinnedThreadsByGroup(threads);
  const groupPinTargets = (outline: Parameters<typeof SidebarThreadGroup>[0]["outline"]) =>
    threadGroupPinTargets(
      { section: outline.section, groupId: outline.group.id },
      outline.members,
      pinnedByGroup,
    ).filter((thread) => !superpins.saved.has(threadShellKey(thread)));
  // Ranked across environments as the palette ranks them, so one
  // environment's list does not sit above another's better matches; rows
  // lock in place once multi-environment responses settle or the user navigates.
  const searchCandidates = isSearchingThreads
    ? filterSearchableThreads(
        inboxOpen ? everySpace.searchableThreads.filter(inbox.search) : searchableThreads,
      )
    : searchableThreads;
  const searchProjectTitleOf = (thread: EnvironmentThreadShell) => {
    const key = `${thread.environmentId}:${thread.projectId}` as const;
    const project = projectByKey.get(key);
    return project && !project.isScratch
      ? (projectDisplayNameByKey.get(key) ?? project.title)
      : null;
  };
  const searchEnvironmentLabelOf =
    environmentLabelById.size > 1
      ? (thread: EnvironmentThreadShell) => environmentLabelById.get(thread.environmentId) ?? null
      : undefined;
  const threadByMatchKey =
    threadSearch.matches.length === 0
      ? null
      : new Map(
          searchCandidates.map((thread) => [
            threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
            thread,
          ]),
        );
  const searchSubjectOf = (key: string) => {
    const thread = threadByMatchKey?.get(key);
    return thread
      ? threadSearchSubject(
          thread,
          searchProjectTitleOf(thread),
          searchEnvironmentLabelOf?.(thread),
        )
      : undefined;
  };
  // oxlint-disable-next-line react/purity -- Recency ranking samples the clock when the search matches change; the compiler recomputes it only then.
  const searchRankedAt = Date.now();
  const rankedServerMatches =
    threadByMatchKey === null
      ? []
      : rankMessageMatches(
          threadSearch.matches,
          (match) => searchSubjectOf(threadSearchMatchKey(match)),
          foldSearchQuery(threadSearchQuery),
          searchRankedAt,
          // A list filter, as on mobile: a pick would move rows unexplained.
          { picks: false },
        );
  const serverMatchByKey = new Map(
    rankedServerMatches.map((match) => [threadSearchMatchKey(match), match] as const),
  );
  const [shownMessageOrder, setShownMessageOrder] = useState<ShownOrder | null>(null);
  const messageOrder = nextShownOrder(
    shownMessageOrder,
    threadSearch.query,
    [...serverMatchByKey.keys()],
    Number.POSITIVE_INFINITY,
    {
      locked: isSearchHighlightMoved || threadSearch.isSettled,
      canLead: (key) =>
        canLeadThreadList({
          match: serverMatchByKey.get(key),
          subject: searchSubjectOf(key),
          openThreadKey: routeRowThreadKey,
          query: threadSearch.query,
          now: searchRankedAt,
        }),
    },
  );
  if (messageOrder !== shownMessageOrder) setShownMessageOrder(messageOrder);
  const leadKey = leadFor(messageOrder, threadSearchQuery);
  const { results: threadSearchResults, contentMatches: threadContentResults } = searchThreadList(
    searchCandidates,
    threadSearchQuery,
    new Map(messageOrder.keys.map((key) => [key, { leads: key === leadKey }])),
    undefined,
    {
      projectTitleOf: searchProjectTitleOf,
      ...(searchEnvironmentLabelOf === undefined
        ? {}
        : { environmentLabelOf: searchEnvironmentLabelOf }),
      // Keep the unvirtualized sidebar search list bounded when a query matches a large project name.
      titleLimit: 50,
    },
  );
  // Only rows listed for their messages show one, and open find on it.
  const threadSearchMatchByKey = new Map(
    threadContentResults.flatMap((thread) => {
      const key = threadSearchMatchKey({
        environmentId: thread.environmentId,
        threadId: thread.id,
      });
      const match = serverMatchByKey.get(key);
      return match ? [[key, match] as const] : [];
    }),
  );
  const searchResultKeys = showRecentSearches
    ? recentSearches
    : threadSearchResults.map((thread) =>
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      );

  // Reads the highlight without following it, so a move does not render the sidebar.
  const missingSearchHighlightKey = useStore(searchHighlight, ({ key }) =>
    key === null || searchResultKeys.includes(key) ? null : key,
  );
  if (missingSearchHighlightKey !== null && missingSearchHighlightKey !== lostSearchHighlightKey) {
    setLostSearchHighlightKey(missingSearchHighlightKey);
  }
  const readActiveSearchResultIndex = () =>
    activeSearchResultIndex(searchResultKeys, searchHighlight.getState().key, showRecentSearches);
  const highlightSearchResult = (index: number, isKeyboard: boolean) => {
    // Setting the same null again can still render the sidebar once.
    if (lostSearchHighlightKey !== null) setLostSearchHighlightKey(null);
    searchHighlight.setState({
      key: searchResultKeys[index] ?? null,
      isKeyboard,
      scrollIntoView: isKeyboard,
    });
  };
  const highlightHoveredSearchResult = useStableCallback((index: number) => {
    if (readActiveSearchResultIndex() !== index) highlightSearchResult(index, false);
  });

  const orderedThreadKeysRef = useRef(orderedThreadKeys);
  // Read changing maps/sets through refs so streamed events preserve row callbacks.
  const threadByKeyRef = useRef(threadByKey);
  const settledThreadKeysRef = useRef(settledThreadKeys);
  const snoozedThreadKeysRef = useRef(snoozedThreadKeys);

  const { draftIds: listableDraftIds, routeDraftComposer } = useSidebarDrafts(
    scopedProjectKeys,
    routeDraftIdForRows,
    draftTerminalLabels,
    excludedEnvironmentIds,
    spaceReveal.includes,
  );
  const draftIds = filteredList ? EMPTY_DRAFT_IDS : listableDraftIds;
  // custom: drafts still precede ordinary rows, below the captain tiles (tkstang/captains-section)
  // Search hides them, so they drop out while it is open.
  const listedDraftIds = showThreadList ? draftIds : EMPTY_DRAFT_IDS;
  const draftIdByRowKey = new Map<string, DraftId>(listedDraftIds.map((id) => [`draft:${id}`, id]));
  // custom: Captains and Metas cover these rows, so keys must not reach them (tkstang/captains-list)
  const orderedRowKeys =
    showCaptains || showMetas
      ? []
      : !draftIdByRowKey.size
        ? orderedThreadKeys
        : [
            ...orderedThreadKeys.slice(0, captainThreads.length),
            ...draftIdByRowKey.keys(),
            ...orderedThreadKeys.slice(captainThreads.length),
          ];
  const routeDraftRowKey = `draft:${routeDraftIdForRows}`;
  const routeRowKey = draftIdByRowKey.has(routeDraftRowKey) ? routeDraftRowKey : routeRowThreadKey;

  const jumpLabelByKey = (() => {
    const mapping = new Map<string, string>();
    for (const [index, rowKey] of orderedRowKeys.entries()) {
      const jumpCommand = threadJumpCommandForIndex(index);
      if (!jumpCommand) break;
      const label = shortcutLabelForCommand(keybindings, jumpCommand);
      if (label) mapping.set(rowKey, label);
    }
    return mapping;
  })();

  const navigateToThread = (threadRef: ScopedThreadRef, state?: HistoryState) => {
    clearSelection();
    if (isMobile) {
      setOpenMobile(false);
    }
    // custom: a Space window opens the thread in itself (tkstang/space-window)
    if (sidebarHost) {
      sidebarHost.open({ kind: "server", threadRef });
      return Promise.resolve();
    }
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
      ...(state ? { state } : {}),
    });
  };

  const navigateToDraft = (draftId: DraftId, state?: HistoryState) => {
    clearSelection();
    if (isMobile) {
      setOpenMobile(false);
    }
    return router.navigate({
      to: "/draft/$draftId",
      params: { draftId },
      ...(state ? { state } : {}),
    });
  };

  const handleFileDrop = async (target: ScopedThreadRef | DraftId, files: File[]) => {
    // custom: no file drops in a Space window; they wait on the main window's history (tkstang/space-window)
    if (sidebarHost) return;
    const location =
      typeof target === "string"
        ? ({ to: "/draft/$draftId", params: { draftId: target } } as const)
        : ({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(target) } as const);
    const landedBefore = router.buildLocation(location).pathname === router.state.location.pathname;
    if (landedBefore) {
      queuePendingFileDrop({ target, files });
      return;
    }

    // Hand files to the composer only once this drop's own history entry commits. Wait on that
    // entry, not navigate: TanStack leaves navigate pending when a blocker declines the push,
    // and settles it early when a later navigation starts.
    const navigationId = `sidebar-file-drop-${(nextFileDropNavigationId += 1)}`;
    const settled = Promise.withResolvers<void>();
    let queuedId: string | null = null;
    const unsubscribeCommit = router.history.subscribe(({ location }) => {
      if (location.state.sidebarFileDropId !== navigationId) return;
      if (queuedId === null) queuedId = queuePendingFileDrop({ target, files });
      settled.resolve();
    });
    const unsubscribeBlocked = onNavigationBlocked(router.history, (state) => {
      if (state.sidebarFileDropId === navigationId) settled.resolve();
    });
    const state = { sidebarFileDropId: navigationId };
    const navigation =
      typeof target === "string" ? navigateToDraft(target, state) : navigateToThread(target, state);
    navigation.catch(() => {
      if (queuedId !== null) clearPendingFileDrop(queuedId);
      settled.resolve();
    });
    await settled.promise;
    unsubscribeCommit();
    unsubscribeBlocked();
  };

  const changeThreadSearch = (query: string) => {
    setThreadSearchQuery(query);
    searchHighlight.setState({ key: null, isKeyboard: false, scrollIntoView: true });
  };
  const clearThreadSearch = () => {
    useSearchQueryHistoryStore.getState().remember(threadSearchQuery);
    changeThreadSearch("");
  };
  const selectThreadSearchResult = useStableCallback((thread: EnvironmentThreadShell) => {
    useSearchQueryHistoryStore.getState().remember(threadSearchQuery);
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    // A row listed for a message match opens find on it, as the palette does.
    const match = threadSearchMatchByKey.get(
      threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
    );
    const query = threadSearch.query;
    navigateToThread(ref);
    if (match) openThreadFindOnQuery(scopedThreadKey(ref), findForMessageMatch(match, query));
  });
  const handleThreadSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && !showThreadList) {
      event.preventDefault();
      event.stopPropagation();
      if (isSearchingThreads) clearThreadSearch();
      else event.currentTarget.blur();
      return;
    }
    const count = searchResultKeys.length;
    if (count === 0) {
      if (event.key === "Enter" && isSearchingThreads)
        useSearchQueryHistoryStore.getState().remember(threadSearchQuery);
      return;
    }
    const activeIndex = readActiveSearchResultIndex();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const from = activeIndex < 0 && step < 0 ? 0 : activeIndex;
      highlightSearchResult((from + step + count) % count, true);
      return;
    }
    if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      if (showRecentSearches) {
        changeThreadSearch(recentSearches[activeIndex]!);
        return;
      }
      const result = threadSearchResults[activeIndex];
      if (result) selectThreadSearchResult(result);
    }
  };

  // The ref write stops the compiler memoizing this, and every row receives it.
  const startThreadRename = useStableCallback(
    (threadRef: ScopedThreadRef, title: string, rowKey?: string) => {
      if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
      setRenamingRow(rowKey ?? scopedThreadKey(threadRef));
      setRenamingThreadRef(threadRef);
      setRenamingTitle(title);
      renamingOriginalTitleRef.current = title;
    },
  );
  const cancelThreadRename = () => setRenamingThreadRef(null);
  const commitThreadRename = (threadRef: ScopedThreadRef, title: string) => {
    const originalTitle = renamingOriginalTitleRef.current;
    void (async () => {
      if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
      const trimmed = title.trim();
      setRenamingThreadRef(null);
      if (trimmed.length === 0) {
        toastManager.add({ type: "warning", title: gt`Thread title cannot be empty` });
        return;
      }
      if (trimmed === originalTitle) return;
      const result = await updateThreadMetadata({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, title: trimmed },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to rename thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };

  const readOpensPullRequestsInRightPanel = useStableCallback(() => routeThreadRef !== null);
  const selectionAnchorRow = useRef<string | null>(null);
  const activateThreadRow = useStableCallback((ref: ScopedThreadRef, rowKey?: string) => {
    selectionAnchorRow.current = rowKey ?? null;
    return navigateToThread(ref);
  });
  const handleThreadClick = (event: ReactMouseEvent, threadRef: ScopedThreadRef) => {
    if (isSidebarNestedLinkClick(event.target)) return;
    const isMac = isMacPlatform(navigator.platform);
    const isModClick = isMac ? event.metaKey : event.ctrlKey;
    const threadKey = scopedThreadKey(threadRef);
    const row = event.currentTarget.getAttribute("data-sidebar-row") ?? threadKey;
    const openThreadKey =
      routeRowThreadKey !== null && orderedThreadKeysRef.current.includes(routeRowThreadKey)
        ? routeRowThreadKey
        : null;
    if (isModClick) {
      event.preventDefault();
      toggleThreadSelection(threadKey, openThreadKey);
      if (useThreadSelectionStore.getState().anchorThreadKey === threadKey)
        selectionAnchorRow.current = row;
      return;
    }
    if (event.shiftKey) {
      event.preventDefault();
      const selection = useThreadSelectionStore.getState();
      const anchor = selection.selectedThreadKeys.size ? selection.anchorThreadKey : openThreadKey;
      const anchorRow = selectionAnchorRow.current;
      const order =
        hasSecondRows && threadListRef.current
          ? selectionOrder(
              threadListRef.current,
              anchorRow && threadKeyOfRow(anchorRow) === anchor ? anchorRow : null,
              row,
            )
          : orderedThreadKeysRef.current;
      rangeSelectTo(threadKey, order, openThreadKey);
      if (anchor !== threadKey && useThreadSelectionStore.getState().anchorThreadKey === threadKey)
        selectionAnchorRow.current = row;
      return;
    }
    selectionAnchorRow.current = row;
    // macOS keeps counting quick clicks across rows, so only the open row's trailing click is a double-click.
    if (routeThreadKey === threadKey) {
      if (isTrailingDoubleClick(event.detail)) return;
      // Staying on the same route skips the usual thread-entry focus effect.
      if (event.detail === 1 && !isMobile && !window.matchMedia("(pointer: coarse)").matches) {
        const { terminalOpen } = selectThreadTerminalUiState(
          useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
          threadRef,
        );
        if (!terminalOpen) composerRef?.current?.focusAtEnd();
      }
    }
    navigateToThread(threadRef);
    if (routeThreadKey !== threadKey) return;
    const doc = event.currentTarget.ownerDocument;
    restoreFocusOnThreadReenter(threadRef, doc);
    if (renamingThreadKey === threadKey) return;
    // Focus left the row, so its own F2 rename cannot see the key; honour F2 as the next key.
    const disarm = () => {
      doc.removeEventListener("keydown", onNextKey, true);
      doc.removeEventListener("pointerdown", disarm, true);
    };
    const onNextKey = (keyEvent: KeyboardEvent) => {
      disarm();
      const thread = threadByKeyRef.current.get(threadKey);
      if (keyEvent.key !== "F2" || keyEvent.defaultPrevented || !thread) return;
      // Focus may be back in a terminal, which must not also send F2 to its program.
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      startThreadRename(threadRef, thread.title, row);
    };
    doc.addEventListener("keydown", onNextKey, true);
    doc.addEventListener("pointerdown", disarm, true);
  };
  const handleThreadClickStable = useStableCallback(handleThreadClick);

  // Snapshot navigation before partition mutation; background parks use a null plan.
  const planForwardNavigation = (
    threadKey: string,
    coParkingKeys?: ReadonlySet<string>,
    wrap = true,
  ): (() => void) | null => {
    if (readRouteThreadKey(router, sidebarHost) !== threadKey) return null;
    const shell =
      threadByKeyRef.current.get(threadKey) ??
      (inboxOpen ? allThreads.find((thread) => threadShellKey(thread) === threadKey) : undefined);
    const orderedKeys = orderedThreadKeysRef.current;
    const settledKeys = settledThreadKeysRef.current;
    const snoozedKeys = snoozedThreadKeysRef.current;
    const anchorKey = routeThreadKey === threadKey ? routeRowThreadKey : null;
    const currentIndex = orderedKeys.indexOf(anchorKey ?? threadKey);
    const nextCardRefs =
      currentIndex === -1 && !inboxOpen
        ? []
        : [
            ...orderedKeys.slice(currentIndex + 1),
            ...(wrap && currentIndex >= 0 ? orderedKeys.slice(0, currentIndex) : []),
          ].flatMap((key) => {
            const thread = threadByKeyRef.current.get(key);
            return thread &&
              !settledKeys.has(key) &&
              !snoozedKeys.has(key) &&
              !coParkingKeys?.has(key)
              ? [scopeThreadRef(thread.environmentId, thread.id)]
              : [];
          });
    return () => {
      // Another client can delete, settle or snooze a candidate while the park is pending.
      const now = new Date().toISOString();
      const nextRef = nextCardRefs.find((ref) => {
        const thread = readThreadShell(ref);
        return (
          thread !== null &&
          thread.settledOverride !== "settled" &&
          !effectiveSnoozed(thread, { now })
        );
      });
      if (nextRef) navigateToThread(nextRef);
      // custom: a Space window shows its empty state, leaving the main window be (tkstang/space-window)
      else if (sidebarHost) sidebarHost.open(null);
      else if (shell) {
        void handleNewThread(
          readNewThreadProjectRef(scopeProjectRef(shell.environmentId, shell.projectId)),
        );
      } else void router.navigate({ to: "/" });
    };
  };

  const attemptSettle = (
    threadRef: ScopedThreadRef,
    opts: { coSettlingKeys?: ReadonlySet<string> } = {},
  ) => {
    void (async () => {
      const threadKey = scopedThreadKey(threadRef);
      if (settlingThreadKeysRef.current.has(threadKey)) return;
      settlingThreadKeysRef.current.add(threadKey);
      const navigateAfterSettle = planForwardNavigation(threadKey, opts.coSettlingKeys);
      if (navigateAfterSettle) departRouteThread(threadKey);
      const result = await settleThread(threadRef);
      settlingThreadKeysRef.current.delete(threadKey);
      if (result._tag === "Failure") {
        stayOnRouteThread(threadKey);
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Failed to settle thread`,
              description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
            }),
          );
        }
        return;
      }
      if (
        shouldNavigateAfterThreadPark({
          threadKey,
          currentThreadKey: readRouteThreadKey(router, sidebarHost),
          action: "settle",
          now: new Date().toISOString(),
          thread: readThreadShell(threadRef),
        })
      ) {
        navigateAfterSettle?.();
      } else {
        stayOnRouteThread(threadKey);
      }
    })();
  };
  const attemptSettleStable = useStableCallback(attemptSettle);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's settle handler in the module-level settleAndAdvance registry
  useEffect(() => registerSettleAndAdvance(attemptSettleStable), [attemptSettleStable]);
  // Send-and-next stops at the end of the list (new thread) instead of wrapping to the top.
  const planNextThreadStable = useStableCallback(
    (threadRef: ScopedThreadRef) =>
      planForwardNavigation(scopedThreadKey(threadRef), undefined, false) ?? (() => {}),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's list order in the module-level advanceToNextThread registry
  useEffect(() => registerAdvanceToNextThread(planNextThreadStable), [planNextThreadStable]);
  const settleThreads = (threadKeys: readonly string[]) => {
    const coSettlingKeys = new Set(threadKeys);
    for (const threadKey of threadKeys) {
      const thread = threadByKeyRef.current.get(threadKey);
      if (!thread || thread.settledOverride === "settled") continue;
      attemptSettle(scopeThreadRef(thread.environmentId, thread.id), { coSettlingKeys });
    }
  };
  const attemptUnsettle = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await unsettleThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to un-settle thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };
  const attemptUnsnooze = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await unsnoozeThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to wake thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };
  const restrictBelowPins: Modifier = (args) =>
    restrictBelowSidebarLabel(args, dragLabelOffsetRef.current);
  const restrictCarriedRows: Modifier = (args) =>
    restrictCarriedRowsToScrollContent(args, dragCarriedRef.current);
  const dndModifiers = [
    restrictToVerticalAxis,
    restrictBelowPins,
    restrictToFirstScrollableAncestor,
    // Last: keeping the heading on screen must not push its members past the content end.
    restrictCarriedRows,
  ];
  const attachListMotionRef = (node: HTMLUListElement) => {
    threadListRef.current = node;
    const motion = createSidebarListMotion(node);
    listMotionRef.current = motion;
    motion.update(false);
    const shiftGuard = createSidebarShiftGuard(node);
    shiftGuardRef.current = shiftGuard;
    return () => {
      // Search replaces this list while the Sidebar stays mounted, and a drag
      // whose rows are gone can never drop. The compiler memoizes this callback
      // with no deps (it reads only refs), so the cleanup runs only on unmount.
      dragSensorRef.current?.cancel();
      motion.dispose();
      shiftGuard.dispose();
      if (listMotionRef.current === motion) listMotionRef.current = null;
      if (shiftGuardRef.current === shiftGuard) shiftGuardRef.current = null;
      if (threadListRef.current === node) threadListRef.current = null;
    };
  };

  const attachTreeRef = (node: HTMLUListElement) => {
    const detachMotion = attachListMotionRef(node);
    const detachTree = attachSidebarTree(node);
    return () => {
      detachTree?.();
      detachMotion();
    };
  };

  // Folder rows drag out to the composer or onto another project's folder. Folders own their
  // order, so nothing sorts in the list.
  // custom: nor does it in an order the user did not make, whose drops would write synced order
  // keys from places that are not theirs (tkstang/sidebar-sort, tkstang/metas-view)
  const reordersRows =
    inOwnOrder && !groupsHidden && projectFolders === null && metaGroups === null;
  /** Whether a dragged row stays where it is, since a drag has no place to give it. */
  const staysPut = (key: string, section: SidebarSection) =>
    !reordersRows ||
    section === "working" ||
    section === "needsInput" ||
    section === "captains" ||
    // custom: a nested row has no place to give another (tkstang/thread-nesting, tkstang/group-nesting)
    nesting.parentKeys.has(key) ||
    groupNesting.outerIds.has(key) ||
    groupNesting.innerKeys.has(key);
  const draggedStaysPut =
    dragState !== null && staysPut(dragState.activeKey, dragState.activeSection);
  const isContextDrag = !reordersRows || dragState?.contextDrag === true || draggedStaysPut;
  // custom: a heading, or a thread of an inner group, can go to a group that is out of sight, so it
  // scrolls the list also while nothing sorts (tkstang/group-nesting)
  const scrollsUnsorted =
    dragState?.contextDrag === false &&
    // custom: even a thread in a project folder can join an offscreen crew (tkstang/captains-section)
    (captainThreads.length > 0 ||
      (projectFolders === null &&
        (groupOutlines.has(dragState.activeKey) ||
          groupNesting.innerKeys.has(dragState.activeKey))));
  const dragTargetSection = isContextDrag ? null : (dragState?.targetSection ?? null);
  // custom: guest tiles can take a crew drop but hold no place here (tkstang/captains-in-spaces)
  const nestPlaceOf = (key: string): NestPlace | undefined => {
    const section = sectionByThreadKey.get(key);
    if (section === undefined || section === "snoozed" || section === "settled") return section;
    return elsewhereKeys.has(key) ? "elsewhere" : "here";
  };
  const nestsHere = (key: string) => nestPlaceOf(key) === "here";
  const nestRules = {
    off: projectFolders !== null ? "folders" : nesting.enabled ? null : "off",
    // custom: the block takes crew drops, not nests or reorder slots (tkstang/captains-section)
    placeOf: (key: string) =>
      sectionByThreadKey.get(key) === "captains" ? undefined : nestPlaceOf(key),
    isPinned: (key: string) => normalThreadByKey.get(key)?.pinnedAt != null,
    isHidden: (key: string) => sidebarFilters.filteredKeys.has(key),
    parentKeys: new Map([...nesting.parentKeys, ...groupNesting.outerIds]),
    startedBy: nesting.startedBy,
  } as const;
  // custom: the groups this one can go inside (tkstang/group-nesting)
  const storedLinks = useGroupNestingStore((state) => state.links);
  const liveLinks = (links: typeof storedLinks) =>
    liveGroupLinks(
      links,
      new Set(
        threads.flatMap(({ group, archivedAt }) =>
          group && archivedAt === null ? [group.id] : [],
        ),
      ),
    );
  const outerChoices = (outline: Parameters<typeof SidebarThreadGroup>[0]["outline"]) => {
    const links = liveLinks(groupNesting.links);
    return [...groupOutlines.values()].filter(
      ({ group, section }) =>
        (section === "pinned" || section === "active") &&
        canPutInside(links, outline.group.id, group.id),
    );
  };
  const putGroupInside = (
    outline: Parameters<typeof SidebarThreadGroup>[0]["outline"],
    outerId: string,
  ) => {
    const into = outerChoices(outline).filter(({ group }) => group.id === outerId);
    if (!into[0] || !placeGroup(outline.group, into[0].group)) return;
    // Folded, the outer group would hide what was just put there.
    for (const { section } of into) setGroupsCollapsed(new Set([outerId]), false, section);
  };
  const nestDrop = useNestDrop({
    ...nestRules,
    sorts: (key) => {
      const section = sectionByThreadKey.get(key) ?? groupOutlines.get(key)?.section;
      return (section === "active" || section === "pinned") && !staysPut(key, section);
    },
    sectionOf: (key) => sectionByThreadKey.get(key),
    outerFor: (key, overKey) => {
      const outline = groupOutlines.get(key);
      const over = groupOutlines.get(overKey) ?? outlines.get(overKey);
      const outerId = over?.outerId ?? over?.id;
      if (!outline || outerId === undefined || outerId === key) return null;
      if (outerChoices(outline).some(({ id }) => id === outerId)) return { parentKey: outerId };
      const refuse = (reason: NestRefusal["reason"]) => ({
        reason,
        markKey: null,
        parentKey: outerId,
      });
      if (outline.outerId === outerId) return refuse("same");
      const outer = groupOutlines.get(outerId);
      if (outer?.section !== "pinned" && outer?.section !== "active") return null;
      return Object.values(liveLinks(groupNesting.links)).includes(outline.group.id)
        ? refuse("group-holds-groups")
        : null;
    },
    joins: (key, overKey) => {
      const thread = threadByKey.get(key);
      const id = groupOutlines.has(overKey) ? overKey : outlines.get(overKey)?.id;
      const outline = id === undefined ? undefined : groupOutlines.get(id);
      return thread &&
        outline &&
        (outline.outerId !== undefined ||
          groupNesting.standing.has(outline.id) ||
          groupNesting.innerKeys.has(key)) &&
        (outline.section === "pinned" || outline.section === "active") &&
        outline.group.id !== thread.group?.id &&
        nestsHere(key) &&
        readEnvironmentThreadGroupsEnabled(thread.environmentId)
        ? outline.id
        : null;
    },
    groupName: (key) => groupOutlines.get(key)?.group.name,
    // custom: its own row, or one nested under it, as any hold means the parent (tkstang/captain-team)
    teamFor: (key, overKey, several) => {
      const parentKey = takesMates(normalThreadByKey.get(overKey))
        ? overKey
        : (nesting.parentKeys.get(overKey) ?? overKey);
      const place = nestPlaceOf(parentKey);
      if (parentKey === key || (place !== "here" && place !== "elsewhere")) return null;
      if (!takesMates(normalThreadByKey.get(parentKey))) return null;
      const { selectedThreadKeys } = useThreadSelectionStore.getState();
      const reasons = (
        several && selectedThreadKeys.has(key) ? [...selectedThreadKeys] : [key]
      ).map((dragged) => refusesTeam(dragged, parentKey));
      const reason = reasons.includes(null) ? null : (reasons[0] ?? null);
      return reason === null ? { parentKey } : { reason, markKey: null, parentKey };
    },
    isOwnHeading: (key, headingKey) => {
      const section = sectionByThreadKey.get(key);
      if (section === "working") return headingKey === "shelf:working";
      if (section === "needsInput") return headingKey === "shelf:needs-input";
      return outlines.get(key)?.id === headingKey;
    },
  });
  const runThreadStep = async (
    operation: Promise<AtomCommandResult<unknown, unknown>>,
    title: string,
  ) => {
    const result = await operation;
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
            gt`An error occurred.`,
        }),
      );
    }
    return false;
  };
  const setNestGroup: Parameters<typeof nestThreadsUnder>[0]["setGroup"] = (ref, { from, to }) =>
    runThreadStep(
      setThreadGroup({
        environmentId: ref.environmentId,
        input: { threadId: ref.threadId, group: to, expectedGroup: from },
      }),
      gt`Failed to update the thread group`,
    );
  const nestPinChange = ({ pinOrderKey }: EnvironmentThreadShell) => ({
    remove: (ref: ScopedThreadRef) =>
      runThreadStep(unpinThread(ref, { ownUndo: true }), gt`Failed to unpin thread`),
    restore: async (ref: ScopedThreadRef) =>
      isSuperpinned(scopedThreadKey(ref)) ||
      runThreadStep(
        pinThread(ref, { orderKey: pinOrderKey, ownUndo: true }),
        gt`Failed to pin thread`,
      ),
  });
  /** Nests what still can, also a pinned thread, which loses its pin. */
  const nestUnder = useStableCallback((keys: readonly string[], parentKey: string) => {
    const nested: EnvironmentThreadShell[] = [];
    for (const key of keys) {
      const thread = normalThreadByKey.get(key);
      const found = resolveNest(key, parentKey, nestRules);
      if (thread === undefined || found === null) continue;
      if (found.reason === undefined || found.reason === "pinned") nested.push(thread);
      else toastManager.add({ type: "info", title: refusalLabel(found) });
    }
    if (nested.length === 0 || !checkThreadOperations(nested, undefined, messages)) return;
    // It lists there only once both are in the same place.
    const waiting = nested.map(threadShellKey).flatMap((key) => {
      const section = sectionByThreadKey.get(key);
      // A quiet one lists there only with its parent, and goes to the new one at once.
      const quiet = nesting.parentKeys.has(key) && !nesting.busyKeys.has(key);
      const waits = !quiet && (section === "needsInput" || section === "working");
      return waits && section !== sectionByThreadKey.get(parentKey) ? [section] : [];
    });
    void nestThreadsUnder({
      threads: nested.map((thread) => ({
        key: threadShellKey(thread),
        pin: nestRules.isPinned(threadShellKey(thread)) ? nestPinChange(thread) : null,
      })),
      parentKey,
      later:
        waiting.length === 0
          ? null
          : nested.length > 1
            ? "Those that work or wait on you move there after."
            : `It moves there when it no longer ${waiting[0] === "working" ? "works" : "waits on you"}.`,
      setGroup: setNestGroup,
    });
  });
  /** What the menu's Nest under… opens with, or null where these can't nest at all. */
  const nestRequest = (nested: readonly EnvironmentThreadShell[]) => {
    const keys = nested.map(threadShellKey);
    if (
      metaGroups ||
      nestRules.off !== null ||
      !keys.every((key) => nestRules.placeOf(key) === "here")
    )
      return null;
    const holds = (parentKey: string) =>
      keys.every((key) => {
        const found = resolveNest(key, parentKey, nestRules);
        return (
          found?.parentKey === parentKey &&
          (found.reason === undefined || found.reason === "pinned")
        );
      });
    return {
      kind: "nest" as const,
      threads: nested,
      pinned: keys.filter(nestRules.isPinned).length,
      holders: [...normalThreadByKey].flatMap(([key, thread]) => (holds(key) ? [thread] : [])),
      onNest: (parentKey: string) => nestUnder(keys, parentKey),
    };
  };
  const applyNestDrop = useStableCallback((target: NestDropTarget | RefusedNest) => {
    const { draggedKey } = target;
    if ("refused" in target) {
      const { parentKey } = target.refused;
      const title = threadByKey.get(draggedKey)?.title.trim() || gt`Thread`;
      offerUnpinAndNest(draggedKey, title, () => nestUnder([draggedKey], parentKey));
      return;
    }
    const { parentKey } = target;
    // custom: (tkstang/group-nesting)
    const outline = groupOutlines.get(draggedKey);
    if (outline) {
      if (parentKey === null) {
        placeGroup(outline.group, null);
        return;
      }
      const outer = groupOutlines.get(parentKey);
      if (outer) putGroupInside(outline, outer.group.id);
      return;
    }
    const thread = threadByKey.get(draggedKey);
    if (!thread) return;
    if (parentKey === null) return detachThread(draggedKey, thread.title);
    // custom: (tkstang/group-nesting)
    const joined = groupOutlines.get(parentKey);
    if (!joined) return nestUnder([draggedKey], parentKey);
    if (!checkThreadOperations([thread], undefined, messages)) return;
    void moveThreadToGroup({
      key: draggedKey,
      group: joined.group,
      setGroup: setNestGroup,
      // As any drop in the main list does.
      pin: joined.section === "active" && thread.pinnedAt != null ? nestPinChange(thread) : null,
    });
  });
  const finishThreadDrag = (started: boolean) => {
    nestDrop.end();
    dragSensorRef.current = null;
    contextDragKeyRef.current = null;
    const scroll = dragScrollRef.current;
    dragScrollRef.current = null;
    endThreadContextDrag();
    showFolderMoveTarget(null);
    if (started) {
      listMotionRef.current?.release(scroll && !scroll.outside ? scroll.labelHeight : 0);
      setDragState(null);
    }
  };
  const attachDragSensor = (sensor: SidebarPointerSensor) => {
    dragSensorRef.current = sensor;
  };
  const cancelThreadDrag = () => {
    dragSensorRef.current?.cancel();
  };
  // A dragged heading carries the listed threads of its group. The callbacks below read refs
  // only: a render value here would stop the compiler from caching them.
  const groupDragThreads = (key: string) => {
    const groupId = outlineGroupId(key);
    const section = outlineSection(key);
    // custom: a heading with no threads of its own carries those inside it (tkstang/group-nesting)
    const outline = groupOutlinesRef.current.get(key);
    if (outline?.members.length === 0) return [...(outline.innerMembers ?? [])];
    // A group can list in two sections. The heading carries the rows under it only.
    return groupId === undefined
      ? []
      : [...threadByKeyRef.current.values()].filter(
          (thread) =>
            thread.group?.id === groupId &&
            (sectionByThreadKeyRef.current.get(threadShellKey(thread)) === section ||
              // custom: one that keeps a row there while it waits or works (tkstang/thread-nesting)
              groupOutlinesRef.current.get(key)?.members.includes(thread) === true),
        );
  };
  const contextDragThreads = (): ReadonlyArray<ScopedThreadRef> => {
    const key = contextDragKeyRef.current;
    if (key === null) return [];
    const members = groupDragThreads(key);
    if (members.length > 0)
      return members.map((member) => scopeThreadRef(member.environmentId, member.id));
    const selected = useThreadSelectionStore.getState().selectedThreadKeys;
    const keys = selected.has(key) ? [...selected] : [key];
    return keys.flatMap((candidate) => {
      const ref = parseScopedThreadKey(candidate);
      return ref ? [ref] : [];
    });
  };
  // The folder a lone thread would move to, opened in the menu's "Move to project" dialog.
  const resolveFolderMove = (point: { x: number; y: number }) => {
    const key = contextDragKeyRef.current;
    const thread = key === null ? undefined : threadByKeyRef.current.get(key);
    if (
      !thread ||
      contextDragThreads().length !== 1 ||
      !canMoveThreadWorkspace(thread) ||
      !threadRuntimeCanArchive(thread.runtime)
    ) {
      return null;
    }
    const row = document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>("[data-project-folder]");
    const group = row
      ? projectGroupsRef.current.find((group) => group.projectKey === row.dataset.projectFolder)
      : undefined;
    const members = group?.memberProjects.filter(
      (member) => member.environmentId === thread.environmentId,
    );
    if (!row || !members || members.some((member) => member.id === thread.projectId)) return null;
    const project = members.find((member) => !member.archivedAt && !member.isScratch);
    return project ? { row, thread, projectId: project.id } : null;
  };
  const contextDragLabel = () => {
    const dragKey = contextDragKeyRef.current ?? "";
    const threadRef = parseScopedThreadKey(dragKey);
    return (
      groupOutlinesRef.current.get(dragKey)?.group.name ||
      (threadRef && readThreadShell(threadRef)?.title.trim()) ||
      gt`Thread`
    );
  };
  const showFolderMoveTarget = (row: HTMLElement | null) => {
    if (folderMoveRowRef.current === row) return;
    folderMoveRowRef.current?.removeAttribute("data-thread-move-over");
    row?.setAttribute("data-thread-move-over", "");
    folderMoveRowRef.current = row;
  };
  const pointerOutsideThreadList = (point: { x: number; y: number }) => {
    // Search results replace the thread list, so only one of them is mounted.
    const bounds = (threadListRef.current ?? searchResultsListRef.current)?.getBoundingClientRect();
    return bounds !== undefined && (point.x < bounds.left || point.x > bounds.right);
  };
  // The path out of the list often crosses dnd-kit's edge zone, which autoscrolls the sidebar.
  const restoreDragScroll = () => {
    const scroll = dragScrollRef.current;
    if (!scroll) return;
    scroll.outside = true;
    if (scroll.viewport.scrollTop !== scroll.top) scroll.viewport.scrollTop = scroll.top;
  };
  const moveThreadContextDrag = (point: { x: number; y: number }) => {
    // Search results cannot reorder, so their context preview starts inside the list.
    const outsideList = searchResultsListRef.current !== null || pointerOutsideThreadList(point);
    // custom: (tkstang/thread-nesting)
    if (outsideList) nestDrop.leave();
    const nestMove = outsideList ? null : nestDrop.move(point, moveThreadContextDrag);
    const refused =
      nestMove !== null && nestMove !== "gone" && "refused" in nestMove ? nestMove : null;
    const nestTarget =
      nestMove !== null && nestMove !== "gone" && "refused" in nestMove ? null : nestMove;
    // custom: a heading on its way out of its group still scrolls the list, and so does a thread that
    // passes over an inner group (tkstang/group-nesting)
    const joinsGroup =
      nestTarget !== null &&
      nestTarget !== "gone" &&
      nestTarget.parentKey !== null &&
      outlineGroupId(nestTarget.draggedKey) === undefined &&
      outlineGroupId(nestTarget.parentKey) !== undefined;
    const scrollsOut =
      joinsGroup ||
      (nestTarget !== null &&
        nestTarget !== "gone" &&
        nestTarget.parentKey === null &&
        (captainThreads.length > 0 || outlineGroupId(nestTarget.draggedKey) !== undefined));
    // Refused for its pin, the row goes back to its place, as a release leaves it there.
    const contextDrag =
      outsideList || refused?.holds === true || (nestTarget !== null && !scrollsOut);
    const scroll = dragScrollRef.current;
    // custom: the list stays where it was scrolled to, less the labels' room it loses
    if ((nestTarget !== null || refused?.holds) && !joinsGroup && scroll && !scroll.outside)
      scroll.top = Math.max(0, scroll.viewport.scrollTop - scroll.labelHeight);
    const updateDragState = () =>
      setDragState((current) =>
        current === null ||
        (current.contextDrag === contextDrag && current.joinsGroup === joinsGroup)
          ? current
          : { ...current, contextDrag, joinsGroup },
      );
    // The list regains the labels' room before the scroll back, or a short list clamps it.
    if (!contextDrag && scroll?.outside) flushSync(updateDragState);
    else updateDragState();
    if (nestTarget === "gone") {
      endThreadContextDrag();
      return true;
    }
    if (nestTarget !== null) {
      if (!joinsGroup) restoreDragScroll();
      else if (scroll?.outside) {
        scroll.outside = false;
        scroll.viewport.scrollTop = scroll.top + scroll.labelHeight;
      }
      const titleOf = (key: string) =>
        nestDrop.groupName(key) ?? (threadByKeyRef.current.get(key)?.title.trim() || gt`Thread`);
      const isGroup = outlineGroupId(nestTarget.draggedKey) !== undefined;
      const nestParent =
        nestTarget.parentKey ?? nestDrop.parentOf(nestTarget.draggedKey) ?? nestTarget.draggedKey;
      // custom: (tkstang/captain-team)
      const joinsTeam =
        nestTarget.parentKey !== null &&
        takesMates(threadByKeyRef.current.get(nestTarget.parentKey));
      moveThreadContextDragGhost(point, {
        title: joinsTeam
          ? teamDropLabel(nestParent)
          : `${nestTarget.parentKey === null ? "Take out of" : isGroup ? "Put inside" : joinsGroup ? "Move to" : "Nest under"} ${titleOf(nestParent)}`,
        folderMove: true,
        refs: [],
        count: joinsTeam
          ? contextDragThreads().filter(
              (ref) => refusesTeam(scopedThreadKey(ref), nestParent) === null,
            ).length
          : 1,
      });
      return !scrollsOut;
    }
    if (refused?.holds) restoreDragScroll();
    const folderMove = contextDrag ? null : resolveFolderMove(point);
    showFolderMoveTarget(folderMove?.row ?? null);
    if (refused && folderMove === null) {
      if (!refused.holds && scroll?.outside) {
        scroll.outside = false;
        scroll.viewport.scrollTop = scroll.top + scroll.labelHeight;
      }
      moveThreadContextDragGhost(point, {
        title: refusalLabel(refused.refused),
        folderMove: true,
        refused: true,
        refs: [],
        count: 1,
      });
      return refused.holds;
    }
    if (!contextDrag) {
      if (scroll?.outside) {
        scroll.outside = false;
        scroll.viewport.scrollTop = scroll.top + scroll.labelHeight;
      }
      if (folderMove === null) {
        // custom: a row that can't sort stays where it is, so its name shows that the drag is on
        // (tkstang/thread-nesting)
        if (dragStaysRef.current)
          moveThreadContextDragGhost(point, {
            title: contextDragLabel(),
            folderMove: true,
            refs: [],
            count: contextDragThreads().length,
          });
        else endThreadContextDrag();
        return false;
      }
      moveThreadContextDragGhost(point, {
        title: folderMove.thread.title.trim() || gt`Thread`,
        folderMove: true,
        refs: [scopeThreadRef(folderMove.thread.environmentId, folderMove.thread.id)],
        count: 1,
      });
      return true;
    }
    restoreDragScroll();
    const threads = contextDragThreads();
    moveThreadContextDragGhost(point, {
      title: contextDragLabel(),
      count: threads.length,
      refs: threads,
    });
    return true;
  };
  const dropThreadContextDrag = (point: { x: number; y: number }) => {
    // custom: (tkstang/thread-nesting)
    const nestTarget =
      // custom: a drag keeps the callback it began with, and another window can change the view
      // before it ends (tkstang/metas-view)
      readMetasStandIn() || searchResultsListRef.current !== null || pointerOutsideThreadList(point)
        ? null
        : nestDrop.release(point);
    // Never a place in the order instead, which the lit row said it isn't.
    if (nestTarget === "gone") return true;
    if (nestTarget !== null) {
      // custom: all that is dragged, as it doesn't nest (tkstang/captain-team)
      const captainKey = "refused" in nestTarget ? null : nestTarget.parentKey;
      if (captainKey !== null && takesMates(threadByKeyRef.current.get(captainKey))) {
        void putOnTeam(contextDragThreads().map(scopedThreadKey), captainKey);
        clearSelection();
      } else applyNestDrop(nestTarget);
      return true;
    }
    const folderMove = resolveFolderMove(point);
    if (folderMove) {
      const { thread, projectId } = folderMove;
      openThreadWorkspaceDialog(
        scopeThreadRef(thread.environmentId, thread.id),
        "project",
        projectId,
      );
      return true;
    }
    if (!pointerOutsideThreadList(point)) return false;
    restoreDragScroll();
    dropThreadContext(point, contextDragThreads());
    return true;
  };
  // useSensor memoizes options identity; fresh options rebuild DndContext and every sortable row.
  const pointerSensorOptions = {
    distance: SIDEBAR_DRAG_DISTANCE,
    onAttach: attachDragSensor,
    onFinish: finishThreadDrag,
    onMove: moveThreadContextDrag,
    onDrop: dropThreadContextDrag,
    commitReleasePosition: true,
  };
  const pointerSensors = useSensors(useSensor(SidebarPointerSensor, pointerSensorOptions));
  // custom: no drag in a Space window, whose drop targets read the main document (tkstang/space-window)
  // custom: a drop would write a stand-in group to the thread (tkstang/metas-view)
  const noDragReason = inboxOpen
    ? "Nothing moves by dragging in the Inbox"
    : sidebarHost
      ? "Nothing moves by dragging in this window"
      : metaGroups
        ? "Nothing moves by dragging among Metas"
        : null;
  const dndSensors = noDragReason !== null ? NO_DND_SENSORS : pointerSensors;
  const noDrag = useNoDragHint(isSearchingThreads ? null : noDragReason);
  const sectionByThreadKeyRef = useRef(sectionByThreadKey);
  const groupOutlinesRef = useRef(groupOutlines);
  const visibleGroupsRef = useRef<ReadonlySet<string>>(new Set());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes committed list data to refs read by stable drag and sweep callbacks
  useLayoutEffect(() => {
    projectGroupsRef.current = projectGroups;
    const previousKeys = orderedThreadKeysRef.current;
    orderedThreadKeysRef.current = orderedThreadKeys;
    threadByKeyRef.current = threadByKey;
    // custom: unpinning or detaching can remove a whole selected branch (tkstang/superpin)
    // custom: so can hiding mates (tkstang/captain-team)
    if ((superpinsOpen || hiddenMates.size > 0 || firstMates.size > 0) && !searching) {
      const selected = useThreadSelectionStore.getState().selectedThreadKeys;
      const gone = [...selected].filter(
        (key) =>
          !threadByKey.has(key) && (superpinsOpen || hiddenMates.has(key) || firstMates.has(key)),
      );
      if (gone.length) removeFromSelection(gone);
    }
    // Space windows share selection. Prune only the groups this list actually hid.
    const visibleGroups = new Set<string>();
    if (showThreadList) {
      for (const outline of groupOutlines.values()) {
        if (outline.section === "pinned" && !pinnedOpen) continue;
        if (outline.section === "active") {
          if (!activeOpen) continue;
          const first = outline.members[0] ?? outline.innerMembers?.[0];
          if (first && !kindOpen(metaGroups?.kindOf(first))) continue;
        }
        if (outline.outerId && groupOutlines.get(outline.outerId)?.collapsed && !outline.active)
          continue;
        visibleGroups.add(outline.group.id);
      }
    }
    const previousGroups = visibleGroupsRef.current;
    visibleGroupsRef.current = visibleGroups;
    if (showThreadList && (folds.any || (!superpins.expanded && superpins.count > 0))) {
      const { groups } = useGroupSelectionStore.getState();
      if (groups.size) {
        const retained = new Map(
          [...groups].filter(([id]) => !previousGroups.has(id) || visibleGroups.has(id)),
        );
        if (retained.size !== groups.size) useGroupSelectionStore.setState({ groups: retained });
      }
      const selected = useThreadSelectionStore.getState().selectedThreadKeys;
      if (selected.size) {
        const visible = new Set(orderedThreadKeys);
        const previous = new Set(previousKeys);
        const hidden = [...selected].filter((key) => previous.has(key) && !visible.has(key));
        if (hidden.length) removeFromSelection(hidden);
      }
    }
    settledThreadKeysRef.current = settledThreadKeys;
    snoozedThreadKeysRef.current = snoozedThreadKeys;
    sectionByThreadKeyRef.current = sectionByThreadKey;
    groupOutlinesRef.current = groupOutlines;
    // Another window can change the order during a drag.
    if (dragState !== null) dragStaysRef.current = draggedStaysPut;
  });
  const startActionSweep = useStableCallback(
    (threadRef: ScopedThreadRef, action: SidebarSweepAction, event: PointerEvent) => {
      const originKey = scopedThreadKey(threadRef);
      const sweep =
        hasSecondRows && threadListRef.current
          ? sweepRows(threadListRef.current, event.target, originKey)
          : null;
      // custom: of the row, as a thread can have two (tkstang/thread-nesting, tkstang/superpin)
      const sectionOfRow = (id: string) => {
        const section = sectionByThreadKeyRef.current.get(threadKeyOfRow(id));
        if (isAwayRow(id) || section === "snoozed" || section === "settled") return section;
        const row = threadListRef.current?.querySelector<HTMLElement>(
          `li[data-thread-item="${CSS.escape(id)}"]`,
        );
        return row?.dataset.sidebarSection ?? section;
      };
      const originSection = sectionOfRow(sweep?.origin ?? originKey);
      const canApply = (id: string) => {
        const thread = threadByKeyRef.current.get(threadKeyOfRow(id));
        return (
          thread !== undefined &&
          (inboxOpen || sectionOfRow(id) === originSection) &&
          serverConfigs.has(thread.environmentId)
        );
      };
      let targetKey: string | null = null;
      let sweptRows: string[] = [];
      const sweepTo = (key: string | null) => {
        if (key === null || key === targetKey) return;
        targetKey = key;
        sweptRows = resolveSidebarSweepKeys(
          sweep?.rows ?? orderedThreadKeysRef.current,
          sweep?.origin ?? originKey,
          key,
          canApply,
        );
        setActionSweep({ action, keys: new Set(sweptRows.map(threadKeyOfRow)) });
      };
      dragSensorRef.current = new SidebarPointerSensor({
        active: originKey,
        event,
        options: {
          distance: SIDEBAR_DRAG_DISTANCE,
          onAttach: () => {},
          onFinish: () => {
            dragSensorRef.current = null;
            setActionSweep(null);
          },
          // Leaving the list backs out of the press: show no sweep, and a release there applies nothing.
          onMove: (point) => {
            if (!pointerOutsideThreadList(point)) return false;
            targetKey = null;
            sweptRows = [];
            setActionSweep(null);
            return true;
          },
          onDrop: pointerOutsideThreadList,
        },
        onPending: () => {},
        onStart: () => sweepTo(sweep?.origin ?? originKey),
        onMove: ({ y }) =>
          sweepTo(threadListRef.current && sidebarThreadKeyAtY(threadListRef.current, y)),
        onEnd: () => {
          const keys = [...new Set(sweptRows.filter(canApply).map(threadKeyOfRow))];
          if (action === "settle") {
            settleThreads(keys);
            return;
          }
          for (const key of keys) {
            const ref = parseScopedThreadKey(key);
            if (ref === null) continue;
            if (action === "unsettle") attemptUnsettle(ref);
            else attemptUnsnooze(ref);
          }
        },
        onCancel: () => {},
        onAbort: () => {},
      });
    },
  );
  // Release during render when server state catches up so canonical order appears in the same frame.
  if (
    optimisticDrop !== null &&
    isOptimisticDropReleased({
      optimisticDrop,
      threads,
      pinnedKeys,
      activeKeys,
      now: snoozeNow,
    })
  ) {
    setOptimisticDrop(null);
  }
  const attemptPin = (threadRef: ScopedThreadRef) => {
    void runThreadStep(pinThread(threadRef), gt`Failed to pin thread`);
  };
  const attemptUnpin = (
    threadRef: ScopedThreadRef,
    confirmation?: ReturnType<typeof requestThreadGroupUnpinConfirmation>,
  ) => {
    void runThreadStep(confirmAndUnpinThread(threadRef, confirmation), gt`Failed to unpin thread`);
  };
  const pinThreadGroup = useStableCallback((outlineId: string) => {
    const outline = groupOutlines.get(outlineId);
    if (!outline) return;
    const targets = groupPinTargets(outline);
    if (!checkThreadOperations(targets, undefined, messages)) return;
    const refs = targets.map((member) => scopeThreadRef(member.environmentId, member.id));
    if (outline.section === "pinned") {
      const confirmation = requestThreadGroupUnpinConfirmation(outline.group.name);
      for (const ref of refs) attemptUnpin(ref, confirmation);
    } else {
      // Each pin goes to the top of Pinned, so pin the last thread first.
      for (const ref of refs.toReversed()) attemptPin(ref);
    }
  });

  const handleThreadDragStart = (event: DragStartEvent) => {
    const activeKey = threadKeyOfRow(String(event.active.id));
    contextDragKeyRef.current = activeKey;
    // A group moves within its section only, so its drag shows no section labels.
    const draggedGroup = groupOutlines.has(activeKey);
    const activeSection =
      sectionByThreadKey.get(activeKey) ?? groupOutlines.get(activeKey)?.section;
    if (activeSection === undefined) return;
    dragStaysRef.current = staysPut(activeKey, activeSection);
    // custom: several threads don't nest by dragging (tkstang/thread-nesting), nor groups among project folders
    // (tkstang/group-nesting)
    if (projectFolders === null || !draggedGroup)
      nestDrop.start(activeKey, !draggedGroup && contextDragThreads().length > 1);
    listMotionRef.current?.suspend();
    const list = threadListRef.current;
    const viewport = list?.closest('[data-slot="scroll-area-viewport"]');
    // The labels are sized in rem, and the interface font size setting changes the root size.
    const labelHeight =
      (SIDEBAR_DRAG_LABEL_HEIGHT *
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize)) /
      16;
    // custom: a label that shows at rest takes no room on pickup (tkstang/pinned-only)
    const hairline = needsInputThreads.length && spaceVisitorKey === null ? labelHeight / 2 : 0;
    const pinnedGrowth = labelsAtRest.pinned ? 0 : labelHeight - hairline;
    const labelGrowth = pinnedGrowth + (labelsAtRest.active ? 0 : labelHeight);
    // custom: keep visible tiles under the pointer, but compensate label growth after scrolling (tkstang/superpinned-section)
    const keepTop = captainThreads.length > 0 && viewport?.scrollTop === 0;
    dragScrollRef.current =
      viewport &&
      reordersRows &&
      !nesting.parentKeys.has(activeKey) &&
      !groupNesting.innerKeys.has(activeKey) &&
      activeSection !== "working" &&
      activeSection !== "needsInput" &&
      !draggedGroup
        ? {
            viewport,
            top: viewport.scrollTop,
            labelHeight: keepTop ? 0 : activeSection === "pinned" ? pinnedGrowth : labelGrowth,
            outside: false,
          }
        : null;
    // custom: a heading reaches Pinned when it can go inside a group there (tkstang/group-nesting)
    const reachesPinned =
      draggedGroup &&
      projectFolders === null &&
      outerChoices(groupOutlines.get(activeKey)!).some(({ section }) => section === "pinned");
    // The lifted row stops under the label of the first section it can drop in.
    const belowPinned = draggedGroup && activeSection === "active" && !reachesPinned;
    const atRest = belowPinned ? labelsAtRest.active : labelsAtRest.pinned;
    const header = list?.querySelector<HTMLElement>(
      belowPinned
        ? '[data-testid="sidebar-pinned-divider"]'
        : '[data-testid="sidebar-pinned-header"]',
    );
    // Needs Input only drags out as context, so nothing clamps its row.
    if (list && header && activeSection !== "needsInput") {
      const listRect = list.getBoundingClientRect();
      const scale = list.offsetWidth > 0 ? listRect.width / list.offsetWidth : 1;
      dragLabelOffsetRef.current =
        header.getBoundingClientRect().top -
        listRect.top +
        (atRest ? header.getBoundingClientRect().height : draggedGroup ? 0 : labelHeight * scale);
    } else {
      dragLabelOffsetRef.current = 0;
    }
    const heading = draggedGroup
      ? list?.querySelector(`[data-sidebar-row="${CSS.escape(activeKey)}"]`)?.closest("li")
      : null;
    let carried = null;
    if (heading && viewport) {
      const members = new Set(groupOutlines.get(activeKey)!.members.map(threadShellKey));
      let last: Element = heading;
      for (
        let row = heading.nextElementSibling;
        row instanceof HTMLElement && members.has(row.dataset.threadItem ?? "");
        row = row.nextElementSibling
      ) {
        last = row;
      }
      carried = {
        height: last.getBoundingClientRect().bottom - heading.getBoundingClientRect().bottom,
        contentHeight: viewport.scrollHeight,
      };
    }
    dragCarriedRef.current = carried;
    const firstShelf = list?.querySelector(
      '[data-testid="sidebar-working-header"], [data-testid="sidebar-snoozed-header"], [data-testid="sidebar-settled-header"]',
    );
    const scale = labelHeight / SIDEBAR_DRAG_LABEL_HEIGHT;
    // Match the sorting strategy's measured card height and fallback when the list has only slim rows.
    const cardGrowth =
      activeSection === "settled" || activeSection === "snoozed"
        ? (list
            ?.querySelector(
              // custom: not a row whose nested ones add to its height (tkstang/thread-nesting)
              'li:not(:has([data-nested-rows])) > * [data-testid="sidebar-row-card"], li:not(:has([data-nested-rows])) > [data-testid="sidebar-row-card"]',
            )
            ?.closest("li")
            ?.getBoundingClientRect().height ?? 82 * scale) -
          36 * scale
        : 0;
    const hints =
      Number(activeRows.length === 0 || (activeSection === "active" && activeRows.length === 1)) +
      Number(
        renderedSettledThreads.length === 0 ||
          (activeSection === "settled" && renderedSettledThreads.length === 1),
      );
    setDragState({
      activeKey,
      activeSection,
      keepTop,
      targetSection: activeSection,
      targetGroup: outlines.get(activeKey)?.group.id ?? null,
      contextDrag: false,
      joinsGroup: false,
      // Two labels, the hints, and a slim row turning into a card, less the space above the shelves
      // and the room the list gains for the labels.
      reach:
        labelGrowth +
        hints * (36 * scale + 1) +
        cardGrowth -
        (firstShelf ? Number.parseFloat(getComputedStyle(firstShelf).marginTop) : 0) -
        (viewport && dragScrollRef.current
          ? Math.max(
              0,
              viewport.clientHeight + dragScrollRef.current.labelHeight - viewport.scrollHeight,
            )
          : 0),
      occurredAt: new Date().toISOString(),
      activationY:
        event.activatorEvent instanceof PointerEvent ? event.activatorEvent.clientY : null,
    });
  };
  const checkOlder = filtersGroups && olderSettledShelf.hasOlder;
  // A group filter pages older threads on demand with no visible count, which upstream's
  // failed check needs, so it reads the shelf's own failure (custom, tkstang/spaces-poc).
  const olderPageFailed = checkOlder ? olderSettledShelf.failed : olderSettledFailed;
  const pageOlder =
    checkOlder && (hiddenSettledCount === 0 || renderedSettledThreads.length < settledVisibleCount);
  const hasProjectFolders = projectFolders !== null && projectFolders.length > 0;
  // custom: guest tiles sit above the empty state (tkstang/captains-in-spaces)
  const localCaptainCount = captainThreads.length - guestCaptainKeys.size;
  // Subscribe to draft content only when an otherwise empty sidebar could toggle its empty state.
  const canShowEmptyState =
    showThreadList &&
    draftIds.length === 0 &&
    !hasProjectFolders &&
    spaceVisitorKey === null &&
    needsInputThreads.length +
      localCaptainCount +
      superpins.count +
      pinnedThreads.length +
      activeThreads.length +
      workingThreads.length +
      snoozedThreads.length ===
      0 &&
    (settledCount === 0 || scopedProjectGroups.length > 0);
  const showEmptyState = useComposerDraftStore(
    (store) =>
      canShowEmptyState &&
      (filteredList ||
        !Object.entries(store.draftThreadsByThreadKey).some(
          ([draftKey, session]) =>
            session.promotedTo == null &&
            !excludedEnvironmentIds.has(session.environmentId) &&
            (spaceReveal.includes?.(session) ??
              (scopedProjectKeys === null ||
                scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`))) &&
            (draftTerminalLabel(session, draftTerminalLabels) !== null ||
              composerDraftHasUserContent(store.draftsByThreadKey[draftKey])),
        )),
  );
  const sidebarListItemsFresh = ((): readonly SidebarListItem[] => {
    if (inboxOpen) return [];
    const headingItem = (
      outline: Parameters<typeof SidebarThreadGroup>[0]["outline"],
    ): SidebarListItem => {
      const inner = (groupNesting.inner.get(outline.id) ?? [])
        // A folded outer group keeps the open thread's row, and the heading it is under.
        .filter((rows) => !outline.collapsed || outlines.get(threadShellKey(rows[0]!))?.active)
        .map((rows) => rowsOf(rows, outline.section, true));
      return {
        kind: "group",
        key: outline.id,
        section: outline.section,
        group: outline.group.id,
        ...((outline.folded ?? outline.collapsed) ? { collapsed: true as const } : {}),
        ...(inner.length > 0 ? { inner } : {}),
      };
    };
    const rowsOf = (
      list: readonly EnvironmentThreadShell[],
      section: SidebarSection,
      inner = false,
    ): SidebarListItem[] =>
      list.flatMap((thread): SidebarListItem[] => {
        const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        if (nesting.parentKeys.has(key)) return [];
        // custom: under a row in Needs you or Working list only the busy ones (tkstang/thread-nesting)
        if (section === "needsInput" || section === "working") {
          const busy = nesting.nests.get(key)?.busy.map(threadShellKey);
          return [
            {
              kind: "thread",
              key,
              section,
              ...(busy?.length ? { nested: busy } : {}),
              ...(nesting.keptKeys.has(key) ? { away: true as const } : {}),
            },
          ];
        }
        const outline = outlines.get(key);
        // custom: inner groups list in their outer one's heading (tkstang/group-nesting)
        if (!inner && groupNesting.innerKeys.has(key)) {
          const empty = groupOutlines.get(groupNesting.emptyOuterAt.get(key) ?? "");
          return empty ? [headingItem(empty)] : [];
        }
        const nestedKeys = shownNested.get(key);
        const nested = nestedKeys?.length ? { nested: nestedKeys } : {};
        if (!outline) return [{ kind: "thread", key, section, ...nested }];
        const group = outline.group.id;
        return [
          ...(outline.members[0] === thread ? [headingItem(outline)] : []),
          {
            kind: "thread",
            key,
            section,
            group,
            // A collapsed group keeps the open thread's row, so the user can see where they are.
            ...(shownKeys.has(key) ? {} : { hidden: true }),
            ...nested,
          },
        ];
      });
    // custom: rows from other Spaces follow the held Space's, under their own label (tkstang/every-space)
    const rowsWithElsewhere = (
      list: readonly EnvironmentThreadShell[],
      section: "needsInput" | "working",
      elsewhereKeys: ReadonlySet<string>,
      marker: "needs-input-elsewhere" | "working-elsewhere",
    ): SidebarListItem[] => {
      const at = list.findIndex((thread) => elsewhereKeys.has(threadShellKey(thread)));
      if (at < 0) return rowsOf(list, section);
      return [
        ...rowsOf(list.slice(0, at), section),
        { kind: "marker", marker },
        ...(folds.isOpen(marker) ? rowsOf(list.slice(at), section) : []),
      ];
    };
    const items: SidebarListItem[] = [];
    // custom: only ordinary pins take section drops (tkstang/superpinned-section)
    if (captainThreads.length > 0) items.push({ kind: "marker", marker: "captains" });
    // Boring mode keeps a pinned open project or one the user filtered to, so it can start a thread.
    if (
      !hasProjectFolders &&
      !checkOlder &&
      spaceVisitorKey === null &&
      needsInputThreads.length +
        localCaptainCount +
        superpins.count +
        pinnedThreads.length +
        activeThreads.length +
        workingThreads.length +
        snoozedThreads.length +
        settledCount ===
        0
    ) {
      return items;
    }
    if (superpins.count) items.push({ kind: "marker", marker: "superpinned-header" });
    if (needsInputThreads.length > 0) {
      items.push({ kind: "marker", marker: "needs-input-header" });
      items.push(
        ...rowsWithElsewhere(
          visibleNeedsInputThreads,
          "needsInput",
          needsInputElsewhereKeys,
          "needs-input-elsewhere",
        ),
      );
    }
    // custom: the open thread the Space leaves out, ungrouped, after Needs Input.
    // It takes no drops; the drop logic counts it with Needs Input (tkstang/space-visitor).
    if (spaceVisitorKey !== null) {
      items.push({ kind: "marker", marker: "space-visitor" });
      items.push({ kind: "thread", key: spaceVisitorKey, section: "needsInput" });
    }
    items.push(
      { kind: "marker", marker: "pinned-header" },
      ...(pinnedOpen ? rowsOf(pinnedThreads, "pinned") : []),
    );
    items.push({ kind: "marker", marker: "pinned-divider" });
    const activeRows = activeOpen ? rowsOf(activeThreads, "active") : [];
    items.push({ kind: "marker", marker: "active-placeholder" });
    items.push(...activeRows);
    if (workingThreads.length > 0) {
      items.push({ kind: "marker", marker: "working-header" });
      items.push(
        ...rowsWithElsewhere(
          visibleWorkingThreads,
          "working",
          workingElsewhereKeys,
          "working-elsewhere",
        ),
      );
    }
    if (snoozedThreads.length > 0) {
      items.push({ kind: "marker", marker: "snoozed-header" });
      items.push(...rowsOf(visibleSnoozedThreads, "snoozed"));
    }
    items.push({ kind: "marker", marker: "settled-header" });
    const settledRows = rowsOf(renderedSettledThreads, "settled");
    items.push({ kind: "marker", marker: "settled-placeholder" });
    items.push(...settledRows);
    return items;
  })();
  // Preserve the list while streamed updates leave order unchanged to retain row memoization.
  const listItemKey = (item: SidebarListItem): string =>
    item.kind === "marker"
      ? item.marker
      : item.section +
        ":" +
        sidebarListItemId(item) +
        (item.kind === "thread" && item.group
          ? ":" + item.group + (item.hidden ? ":hidden" : "")
          : item.kind === "group" && item.collapsed
            ? ":collapsed"
            : "") +
        (item.kind === "thread" && item.nested ? ">" + item.nested.join(">") : "") +
        // custom: (tkstang/group-nesting)
        (item.kind === "group" && item.inner
          ? "{" + item.inner.flat().map(listItemKey).join(";") + "}"
          : "");
  const sidebarListItemsKey = sidebarListItemsFresh.map(listItemKey).join("\n");
  const [sidebarListItemsState, setSidebarListItems] = useState(sidebarListItemsFresh);
  const [sidebarListItemsKeyState, setSidebarListItemsKeyState] = useState(sidebarListItemsKey);
  let sidebarListItems = sidebarListItemsState;
  if (sidebarListItemsKeyState !== sidebarListItemsKey) {
    setSidebarListItemsKeyState(sidebarListItemsKey);
    setSidebarListItems(sidebarListItemsFresh);
    // Update the local list too; threadByKey already omits rows moved into collapsed shelves.
    sidebarListItems = sidebarListItemsFresh;
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the dnd-kit drag sensor when the dragged row leaves the list
  useEffect(() => {
    if (
      dragState !== null &&
      !sidebarListItems.some(
        (item) =>
          item.kind !== "marker" &&
          (item.key === dragState.activeKey ||
            (item.kind === "thread" && item.nested?.includes(dragState.activeKey))),
      ) &&
      // custom: an inner group and its rows are no items of the list (tkstang/group-nesting)
      !groupNesting.outerIds.has(dragState.activeKey) &&
      !groupNesting.innerKeys.has(dragState.activeKey)
    ) {
      cancelThreadDrag();
    }
  }, [
    cancelThreadDrag,
    dragState,
    groupNesting.innerKeys,
    groupNesting.outerIds,
    sidebarListItems,
  ]);
  // Only order, section, or draft changes need layout reads and motion.
  const listMotionLayoutKey = [
    sidebarListItemsKey,
    captainThreads.map(threadShellKey).join("\n"),
    superpins.rows.map(threadShellKey).join("\n"),
    projectFolders
      ?.map(
        (folder) =>
          `${folder.group.projectKey}:${folder.canShowLess}:${folder.threads.map(threadShellKey).join(",")}`,
      )
      .join("\n") ?? "",
    draftIds.join("\n"),
  ].join("\0");
  const listMotionAnimate = dragState === null && sidebarListItems.length + draftIds.length > 0;
  // Cache on both fields so layout-key changes trigger the effect even when animate is unchanged.
  const listMotionPass = { layoutKey: listMotionLayoutKey, animate: listMotionAnimate };
  const shelfLayoutKey = [
    needsInputExpanded,
    workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded,
    showEmptyState,
  ].join(":");
  const previousShelfLayoutKeyRef = useRef(shelfLayoutKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records moved rows and updates list motion after each layout-affecting commit
  useLayoutEffect(() => {
    shiftGuardRef.current?.update();
    // Expanding a shelf or hiding the empty state shifts offsets even for stationary rows.
    const shelvesUnchanged = previousShelfLayoutKeyRef.current === shelfLayoutKey;
    previousShelfLayoutKeyRef.current = shelfLayoutKey;
    listMotionRef.current?.update(listMotionPass.animate && shelvesUnchanged);
  }, [listMotionPass, shelfLayoutKey]);
  // custom: a row nested under the dragged one can hold its group's place (tkstang/thread-nesting)
  // One carried from another section holds no place in this one.
  const nestedKeysOf = (key: string) =>
    (nesting.nests.get(key)?.nested ?? [])
      .filter((thread) => !nesting.carried.get(key)?.includes(thread))
      .map(threadShellKey);
  const nestedHeirOf = (key: string) => resolveNestedHeir(sidebarListItems, key, nestedKeysOf(key));
  // custom: an outer heading whose own threads are all away bounds no drop and takes none. One that
  // inner groups hold the place of has their threads as its first rows (tkstang/group-nesting)
  const dropItems = sidebarListItems.flatMap((item): SidebarListItem[] => {
    if (item.kind === "thread") return item.away ? [] : [item];
    if (item.kind !== "group") return [item];
    const rows = groupNesting.standing.get(item.key);
    if (rows === undefined) return groupNesting.emptyOuter.has(item.key) ? [] : [item];
    const hidden = groupOutlines.get(item.key)?.collapsed ? { hidden: true as const } : {};
    return [
      item,
      ...rows.flatMap((thread): SidebarListItem[] => {
        const key = threadShellKey(thread);
        return nesting.parentKeys.has(key)
          ? []
          : [{ kind: "thread", key, section: item.section, group: item.group, ...hidden }];
      }),
    ];
  });
  const resolveDropTarget = (activeKey: string, overId: string) =>
    groupNesting.innerKeys.has(activeKey)
      ? null
      : resolveSidebarDropTarget(
          withHeirListed(dropItems, activeKey, nestedHeirOf(activeKey)),
          activeKey,
          overId,
        );
  const handleThreadDragOver = (event: DragOverEvent) => {
    const overId = event.over && String(event.over.id);
    const activeKey = threadKeyOfRow(String(event.active.id));
    // custom: a heading above the first row is over its section's marker (tkstang/group-nesting)
    const markerIndex = groupOutlines.has(activeKey)
      ? sidebarListItems.findIndex(
          (item) => item.kind === "marker" && sidebarListItemId(item) === overId,
        )
      : -1;
    const first = markerIndex < 0 ? undefined : sidebarListItems[markerIndex + 1];
    nestDrop.over(first === undefined ? overId : sidebarListItemId(first));
    const target = event.over ? resolveDropTarget(activeKey, String(event.over.id)) : null;
    const targetSection = target?.section ?? null;
    const targetGroup = target?.group ?? null;
    setDragState((current) =>
      current === null ||
      current.activeKey !== activeKey ||
      (current.targetSection === targetSection && current.targetGroup === targetGroup)
        ? current
        : { ...current, targetSection, targetGroup },
    );
  };

  // Keep non-drag orders constant to preserve sorting strategy and row identity during streaming.
  const draggedSettledOrder =
    dragState === null
      ? NO_DRAGGED_ORDER
      : resolveDraggedSettledOrder(dragState, threadByKey, settledThreads);
  const operableEnvironments = useEnvironmentsWithScope(
    connectedEnvironmentIds.map((environmentId) => ({ environmentId })),
    AuthOrchestrationOperateScope,
  );
  const reorderInput = {
    threads,
    pinnedThreads: pinnedRows,
    activeThreads: activeRows,
    pinnedPlaces,
    activePlaces,
    visibleThreads,
    workingShelfEnabled,
    inboxReturnAt,
    draggableThreadKeys,
    threadByKey,
    listedThreadByKey,
    operableEnvironments,
  };
  const reorderKeys = deriveSidebarReorderKeys({ enabled: dragState !== null, ...reorderInput });
  const { pinnedStoredKeysById, activeBaseKeysById, reorderableKeys } = reorderKeys;
  // custom: the order a drop works with leaves nested rows out (tkstang/thread-nesting)
  const pinnedRowKeys = pinnedRows.map(threadShellKey);
  const activeRowKeys = activeRows.map(threadShellKey);
  const draggedKey = dragState?.activeKey;
  const dragActivationY = dragState?.activationY;
  // custom: apart from planDrop, for a move from the group's menu (tkstang/group-nesting)
  const planGroupDrop = (
    outline: Parameters<typeof SidebarThreadGroup>[0]["outline"],
    target: NonNullable<ReturnType<typeof resolveSidebarDropTarget>>,
    keys: ReturnType<typeof deriveSidebarReorderKeys>,
    order: readonly string[],
    current: readonly string[],
  ) => {
    const pinned = target.section === "pinned";
    if (order.every((key, index) => key === current[index])) return null;
    // Members away in Working keep a place in the section, so they move with the group.
    // custom: an outer group can move by those inside it that hold its place (tkstang/group-nesting)
    const standing = groupNesting.standing.get(outline.id);
    const moving = new Set(standing?.map(({ group }) => group?.id) ?? [outline.group.id]);
    const members = (pinned ? pinnedPlaces : activePlaces).filter(
      ({ group }) => group != null && moving.has(group.id),
    );
    const assignments = planSidebarGroupMove({
      members: members.map(threadShellKey),
      target,
      keysById: pinned ? keys.pinnedKeysById : keys.activeKeysById,
      reorderableKeys: keys.reorderableKeys,
    });
    // The drop is held on a listed member; the first member may be away in Working.
    const listedKeys = new Set(current);
    const thread = members.find((member) => listedKeys.has(threadShellKey(member))) ?? members[0];
    if (!assignments || !thread) return null;
    return {
      target,
      thread,
      source: target.section,
      group: undefined,
      outline,
      plan: pinned
        ? ({ kind: "reorder-pinned", order, assignments } as const)
        : ({
            kind: "move-active",
            order,
            assignments,
            unpin: false,
            unsettle: false,
            unsnooze: false,
          } as const),
    };
  };
  // What dropping the dragged row on `overId` does. Null when the drop changes nothing.
  const planDrop = (activeKey: string, overId: string) => {
    const nestedHeir = nestedHeirOf(activeKey);
    const target = resolveDropTarget(activeKey, overId);
    if (target === null) return null;
    const outline = groupOutlines.get(activeKey);
    if (outline) {
      const pinned = target.section === "pinned";
      return planGroupDrop(
        outline,
        target,
        reorderKeys,
        pinned ? target.pinnedOrder : target.activeOrder,
        pinned ? pinnedRowKeys : activeRowKeys,
      );
    }
    const thread = threadByKey.get(activeKey);
    const listed = sectionByThreadKey.get(activeKey);
    if (thread === undefined || listed === undefined) return null;
    const source = listed;
    // custom: a pin says nothing about its group, so only a drop on another group's heading or threads
    // changes that. Unpinned beside no group, it returns to its own (tkstang/pinned-only)
    const keepsGroup =
      thread.group != null &&
      target.group === null &&
      (listed === "pinned" || target.section === "pinned");
    if (keepsGroup && listed === "pinned" && target.section === "active") {
      const order = activeRowKeys;
      return {
        target,
        thread,
        source,
        group: undefined,
        plan: {
          kind: "move-active",
          order,
          assignments: [],
          unpin: true,
          unsettle: false,
          unsnooze: false,
        } as const,
        outline: undefined,
        returnsToGroup: true,
      };
    }
    // Stand-ins as if the dragged row had left. A group held by a member away in Working keeps
    // its place through that member, so its next row inherits no key.
    const dragPinned = dragKeysWithHeir(
      {
        places: pinnedPlaces,
        listed: new Set(pinnedRows),
        baseKeys: pinnedStoredKeysById,
        idOf: threadShellKey,
        movedId: activeKey,
      },
      nestedHeir,
    );
    const dragActive = dragKeysWithHeir(
      {
        places: activePlaces,
        listed: new Set(activeRows),
        baseKeys: activeBaseKeysById,
        idOf: threadShellKey,
        movedId: activeKey,
      },
      nestedHeir,
    );
    const { heir, ...targetWithoutHeir } = target;
    const plan = planSidebarThreadDrop({
      activeKey,
      activeSection: source,
      activePinned: thread.pinnedAt != null,
      activeSettled: thread.settledOverride === "settled",
      supportsSettlement: serverConfigs.has(thread.environmentId),
      target:
        heir !== undefined && (listed === "pinned" ? dragPinned : dragActive).anchorAway
          ? targetWithoutHeir
          : target,
      pinnedOrder: withHeirKey(pinnedRowKeys, activeKey, nestedHeir),
      pinnedKeysById: keysInsideGroup(dragPinned.keysById, pinnedStoredKeysById, target.above),
      reorderableKeys,
      activeOrder: withHeirKey(activeRowKeys, activeKey, nestedHeir),
      activeKeysById: keysInsideGroup(dragActive.keysById, activeBaseKeysById, target.above),
    });
    // A pin with no key goes to the top of Pinned, and the thread's group would go with it.
    if (
      (listed === "pinned" || target.group !== null) &&
      plan.kind === "pin" &&
      plan.orderKey === undefined
    )
      return null;
    const from = thread.group?.id ?? null;
    const to = target.group === null ? null : groupOutlinesByGroup.get(target.group)?.group;
    // A thread that comes back from Snoozed or Settled keeps its group wherever it lands.
    const group =
      to === undefined ||
      keepsGroup ||
      target.group === from ||
      (listed !== "pinned" && listed !== "active") ||
      !reorderableKeys.has(activeKey) ||
      !readEnvironmentThreadGroupsEnabled(thread.environmentId)
        ? undefined
        : { from, to };
    if (plan.kind === "none") {
      // No plan also means the order could not be written. Only a drop that keeps the order and
      // leaves the group's first place alone can change the group with no key write.
      const order = target.section === "pinned" ? target.pinnedOrder : target.activeOrder;
      const current = withHeirKey(
        target.section === "pinned" ? pinnedRowKeys : activeRowKeys,
        activeKey,
        nestedHeir,
      );
      if (
        group === undefined ||
        target.section !== source ||
        target.heir !== undefined ||
        order.length !== current.length ||
        order.some((key, index) => key !== current[index])
      )
        return null;
    }
    return { target, thread, source, group, plan, outline: undefined };
  };
  const dndCollisionDetection =
    draggedKey === undefined
      ? createSidebarCollisionDetection(() => true)
      : createSidebarCollisionDetection((id) => planDrop(draggedKey, id) !== null, {
          items: sidebarListItems,
          activationY: dragActivationY ?? null,
        });
  const handleThreadDragEnd = (event: DragEndEvent) => {
    if (!reordersRows) return;
    // dnd-kit publishes `over` in an effect, one commit behind the measured collisions.
    const overId = event.collisions?.[0]?.id ?? event.over?.id;
    const planned =
      overId === undefined
        ? null
        : planDrop(threadKeyOfRow(String(event.active.id)), String(overId));
    if (planned !== null) applyDrop(planned, pinnedStoredKeysById);
  };
  const applyDrop = (
    planned: NonNullable<ReturnType<typeof planDrop>>,
    storedPinnedKeys: ReadonlyMap<string, string | null>,
  ) => {
    const { plan, target, thread: activeThread, group, outline: movedOutline } = planned;
    const activeKey = threadShellKey(activeThread);
    const threadRef = scopeThreadRef(activeThread.environmentId, activeThread.id);
    if (plan.kind === "settle" && settlingThreadKeysRef.current.has(activeKey)) return;
    const assignments =
      plan.kind === "pin"
        ? [
            ...(plan.orderKey === undefined ? [] : [{ id: activeKey, orderKey: plan.orderKey }]),
            ...plan.extraAssignments,
          ]
        : plan.kind === "reorder-pinned" || plan.kind === "move-active"
          ? plan.assignments
          : [];
    if (
      !checkThreadOperations(
        [activeKey, ...assignments.map(({ id }) => id)].flatMap((key) => {
          const thread = threadByKey.get(key) ?? listedThreadByKey.get(key);
          return thread ? [thread] : [];
        }),
        undefined,
        messages,
      )
    )
      return;
    if (plan.kind === "pin" && isSuperpinned(activeKey) && refuseFollowedEdit()) return;
    // custom: the held order names nested rows again, or the drop would read as already changed.
    // Those of a row that leaves its section or group stay behind (tkstang/thread-nesting).
    // A group never does.
    const leavesSection = !movedOutline && sectionByThreadKey.get(activeKey) !== target.section;
    const leavesGroup = !movedOutline && target.group !== (activeThread.group?.id ?? null);
    const leavesNested = leavesSection || leavesGroup;
    // Rows it carried from Active are in that section's list again once it lands there.
    const returning =
      leavesSection && target.section === "active"
        ? (nesting.carried.get(activeKey) ?? []).map(threadShellKey)
        : [];
    const withNested = (order: readonly string[]) => {
      const rows = order.filter((key) => !nesting.parentKeys.has(key));
      const placed = leavesGroup
        ? withRowsLeftBehind(rows, {
            rowKeys: target.section === "pinned" ? pinnedRowKeys : activeRowKeys,
            movedKey: activeKey,
            nested: leavesSection ? returning : nestedKeysOf(activeKey),
            placeKeys: (target.section === "pinned" ? pinnedPlaces : activePlaces).map(
              threadShellKey,
            ),
            groupOf: (key) => threadByKey.get(key)?.group?.id ?? null,
            heir: assignments.find(({ id }) => id === target.heir)?.id,
          })
        : rows;
      const listed = placed.flatMap((key) => {
        if (key !== activeKey || !leavesNested) return [key, ...nestedKeysOf(key)];
        return leavesGroup ? [key] : [key, ...returning];
      });
      // custom: and the threads of inner groups, which a drop never moves (tkstang/group-nesting)
      const known = new Set(listed);
      return withKeysInPlace(
        listed,
        (target.section === "pinned" ? pinnedKeys : activeKeys).filter(
          (key) => known.has(key) || groupNesting.innerKeys.has(key),
        ),
        // A heading moves every row of its group.
        movedOutline
          ? new Set(
              [...(groupNesting.standing.get(movedOutline.id) ?? []), ...movedOutline.members].map(
                threadShellKey,
              ),
            )
          : new Set([activeKey]),
      );
    };
    const drop = {
      key: activeKey,
      sourceSection: planned.source,
      section: target.section,
      occurredAt: new Date().toISOString(),
      clearsSnooze:
        plan.kind === "pin" ||
        plan.kind === "settle" ||
        (plan.kind === "move-active" && plan.unsnooze),
      order:
        plan.kind === "settle" || ("returnsToGroup" in planned && planned.returnsToGroup)
          ? null
          : withNested(
              plan.kind !== "none"
                ? plan.order
                : target.section === "pinned"
                  ? target.pinnedOrder
                  : target.activeOrder,
            ),
      // Stored keys, not sort keys: an unpinned row gaining its implied key is not a foreign write.
      keysAtDrop:
        target.section === "active"
          ? new Map([...threadByKey].map(([key, thread]) => [key, thread.activeOrderKey ?? null]))
          : storedPinnedKeys,
      assignedKeys: new Map(assignments.map(({ id, orderKey }) => [id, orderKey])),
      ...(group ? { group } : {}),
    };
    setOptimisticDrop(drop);
    void (async () => {
      const run = async (
        operation: Promise<AtomCommandResult<unknown, unknown>>,
        title: string,
      ) => {
        const result = await operation;
        if (result._tag === "Success") return true;
        setOptimisticDrop((current) => (current === drop ? null : current));
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title,
              description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
            }),
          );
        }
        return false;
      };
      switch (plan.kind) {
        case "settle": {
          settlingThreadKeysRef.current.add(activeKey);
          const navigateAfterSettle = planForwardNavigation(activeKey);
          if (navigateAfterSettle) departRouteThread(activeKey);
          const settled = await run(settleThread(threadRef), gt`Failed to settle thread`).finally(
            () => settlingThreadKeysRef.current.delete(activeKey),
          );
          if (
            settled &&
            shouldNavigateAfterThreadPark({
              threadKey: activeKey,
              currentThreadKey: readRouteThreadKey(router, sidebarHost),
              action: "settle",
              now: new Date().toISOString(),
              thread: readThreadShell(threadRef),
            })
          )
            navigateAfterSettle?.();
          else stayOnRouteThread(activeKey);
          return;
        }
        case "move-active":
          if (
            plan.unpin &&
            !(await run(
              unpinThread(threadRef, { ownUndo: group !== undefined }),
              gt`Failed to unpin thread`,
            ))
          )
            return;
          if (
            plan.unsettle &&
            !(await run(unsettleThread(threadRef), gt`Failed to un-settle thread`))
          )
            return;
          if (plan.unsnooze && !(await run(unsnoozeThread(threadRef), gt`Failed to wake thread`)))
            return;
          break;
        case "pin":
          if (
            !(await run(
              // custom: a pin Undo alone would leave the row in its new group (tkstang/superpinned-section)
              pinThread(threadRef, {
                ...(plan.orderKey === undefined ? {} : { orderKey: plan.orderKey }),
                ownUndo: group !== undefined,
              }),
              gt`Failed to pin thread`,
            ))
          )
            return;
          break;
        case "reorder-pinned":
        case "none":
          break;
      }
      const keyWrites =
        plan.kind === "pin" ? plan.extraAssignments : plan.kind === "none" ? [] : plan.assignments;
      for (const assignment of keyWrites) {
        const thread = threadByKey.get(assignment.id) ?? listedThreadByKey.get(assignment.id);
        if (thread === undefined) continue;
        const ref = scopeThreadRef(thread.environmentId, thread.id);
        if (
          !(await run(
            plan.kind === "move-active"
              ? reorderActiveThread(ref, assignment.orderKey)
              : // An unpinned member of a pinned group has no key to reorder. The key pins it.
                thread.pinnedAt == null
                ? pinThread(ref, { orderKey: assignment.orderKey })
                : reorderPinnedThread(ref, assignment.orderKey),
            plan.kind === "move-active"
              ? gt`Failed to reorder active threads`
              : gt`Failed to reorder pinned threads`,
          ))
        )
          return;
      }
      if (group) {
        await run(
          setThreadGroup({
            environmentId: activeThread.environmentId,
            input: {
              threadId: activeThread.id,
              group: group.to,
              expectedGroup: activeThread.group ?? null,
            },
          }),
          gt`Failed to update the thread group`,
        );
      }
    })();
  };
  // custom: a group's place from its menu (tkstang/group-nesting)
  const siblingHeadings = (outline: Parameters<typeof SidebarThreadGroup>[0]["outline"]) => {
    const headings = sidebarListItems.filter(
      (item): item is Extract<SidebarListItem, { kind: "group" }> =>
        item.kind === "group" && item.section === outline.section,
    );
    if (outline.outerId === undefined)
      return headings.filter(
        ({ key }) => !groupNesting.emptyOuter.has(key) || groupNesting.standing.has(key),
      );
    const rows = headings.find(({ key }) => key === outline.outerId)?.inner?.flat() ?? [];
    return rows.flatMap((item) => (item.kind === "group" ? [item] : []));
  };
  const moveGroup = (
    outline: Parameters<typeof SidebarThreadGroup>[0]["outline"],
    step: -1 | 1,
  ) => {
    const { id, outerId, section } = outline;
    if (!reordersRows || (section !== "pinned" && section !== "active")) return;
    const siblings = siblingHeadings(outline);
    const over = siblings[siblings.findIndex(({ key }) => key === id) + step];
    if (!over) return;
    const isInner = outerId !== undefined;
    const isRow = (thread: EnvironmentThreadShell) =>
      !nesting.parentKeys.has(threadShellKey(thread));
    const keys = deriveSidebarReorderKeys({
      enabled: true,
      ...reorderInput,
      // Beside its siblings, a group whose first thread is away stands at that one's place too.
      ...(isInner
        ? {
            pinnedThreads: pinnedThreads.filter(isRow),
            activeThreads: activeThreads.filter(isRow),
          }
        : {}),
    });
    const pinned = section === "pinned";
    if (!isInner) {
      const target = resolveSidebarDropTarget(dropItems, id, over.key);
      if (target === null) return;
      const planned = planGroupDrop(
        outline,
        target,
        keys,
        pinned ? target.pinnedOrder : target.activeOrder,
        pinned ? pinnedRowKeys : activeRowKeys,
      );
      if (planned) applyDrop(planned, keys.pinnedStoredKeysById);
      return;
    }
    const outer = groupOutlines.get(outerId);
    const standing = groupNesting.standing.get(outerId);
    if (
      outer &&
      standing?.some(({ group }) => group?.id === outline.group.id) &&
      (siblings[0]?.key === id || siblings[0] === over)
    ) {
      // The first of them holds the outer heading's place, so a new first one has all of them
      // written there anew.
      const target = resolveSidebarDropTarget(dropItems, outerId, outerId);
      const order = siblings.map(({ group }) => group);
      const at = order.indexOf(outline.group.id);
      order.splice(at + step, 0, ...order.splice(at, 1));
      const inOrder = (threads: readonly EnvironmentThreadShell[]) =>
        order.flatMap((group) => threads.filter((thread) => thread.group?.id === group));
      const rows = inOrder(standing).filter(isRow);
      const assignments =
        target &&
        planSidebarGroupMove({
          members: inOrder(pinned ? pinnedPlaces : activePlaces).map(threadShellKey),
          target,
          keysById: pinned ? keys.pinnedKeysById : keys.activeKeysById,
          reorderableKeys: keys.reorderableKeys,
        });
      if (!target || !assignments || !rows[0]) return;
      const newOrder = withSiblingsReordered(
        pinned ? pinnedRowKeys : activeRowKeys,
        rows.map(threadShellKey),
      );
      applyDrop(
        {
          target,
          thread: rows[0],
          source: section,
          group: undefined,
          outline: outer,
          plan: pinned
            ? { kind: "reorder-pinned", order: newOrder, assignments }
            : {
                kind: "move-active",
                order: newOrder,
                assignments,
                unpin: false,
                unsettle: false,
                unsnooze: false,
              },
        },
        keys.pinnedStoredKeysById,
      );
      return;
    }
    // Among the groups of one outer group, as if the section listed only those.
    const siblingIds = new Set(siblings.map(({ group }) => group));
    const inner = sidebarListItems
      .flatMap((item) =>
        item.kind === "group" && item.key === outerId ? (item.inner?.flat() ?? []) : [],
      )
      .flatMap((item) =>
        item.kind !== "marker" && item.group !== undefined && siblingIds.has(item.group)
          ? [{ ...item, section }]
          : [],
      );
    const rows: SidebarListItem[] = [
      { kind: "marker", marker: "pinned-header" },
      ...(pinned ? [] : [{ kind: "marker", marker: "pinned-divider" } as const]),
      ...inner,
      { kind: "marker", marker: "settled-header" },
    ];
    const target = resolveSidebarDropTarget(rows, id, over.key);
    if (target === null) return;
    const moved = pinned ? target.pinnedOrder : target.activeOrder;
    const current = pinned ? pinnedKeys : activeKeys;
    const planned = planGroupDrop(
      outline,
      target,
      keys,
      withSiblingsReordered(
        current.filter((key) => !nesting.parentKeys.has(key)),
        moved,
      ),
      current.filter((key) => !nesting.parentKeys.has(key)),
    );
    if (planned) applyDrop(planned, keys.pinnedStoredKeysById);
  };
  // custom: opens New subgroup… for a group that can hold one, or null (tkstang/group-nesting)
  const subgroupRequest = (
    groupId: string | undefined,
    picked: readonly EnvironmentThreadShell[],
  ) => {
    // The stored links, since a list by project draws none.
    if (metaGroups || groupId === undefined || liveLinks(storedLinks)[groupId] !== undefined)
      return null;
    const places = new Map([...normalThreadByKey.keys()].map((key, index) => [key, index]));
    const placeOf = (thread: EnvironmentThreadShell) =>
      places.get(threadShellKey(thread)) ?? places.size;
    // Also those a filter hides, after the listed ones.
    const members = threads
      .filter(
        (thread) =>
          thread.group?.id === groupId &&
          thread.archivedAt === null &&
          thread.settledOverride !== "settled" &&
          !settledThreadKeys.has(threadShellKey(thread)),
      )
      .toSorted((a, b) => placeOf(a) - placeOf(b));
    const group = members[0]?.group;
    if (
      !group ||
      !members.every(({ environmentId }) => readEnvironmentThreadGroupsEnabled(environmentId))
    )
      return null;
    return () => {
      if (checkThreadOperations(members, undefined, messages))
        openNestDialog({ kind: "subgroup", group, members, picked });
    };
  };
  const groupPlacement = (outline: Parameters<typeof SidebarThreadGroup>[0]["outline"]) => {
    if (outline.section !== "pinned" && outline.section !== "active") return null;
    if (metaGroups) return null;
    const siblings = siblingHeadings(outline);
    const at = siblings.findIndex(({ key }) => key === outline.id);
    const moves =
      reordersRows &&
      optimisticDrop === null &&
      (outline.members.length > 0 || groupNesting.standing.has(outline.id));
    const outer = outline.outerId === undefined ? null : groupOutlines.get(outline.outerId);
    return {
      // A group can have a heading in Pinned and one in the main list.
      choices: [...new Map(outerChoices(outline).map(({ group }) => [group.id, group.name]))].map(
        ([choiceId, name]) => ({ id: choiceId, name }),
      ),
      outerName: outer?.group.name ?? outline.outerName ?? null,
      onNewSubgroup: subgroupRequest(outline.group.id, []),
      canMoveUp: moves && at > 0,
      canMoveDown: moves && at >= 0 && at < siblings.length - 1,
      onPutInside: (outerId: string) => putGroupInside(outline, outerId),
      onTakeOut: () => placeGroup(outline.group, null),
      onMove: (step: -1 | 1) => moveGroup(outline, step),
    };
  };
  const performSnooze = async (
    threadRef: ScopedThreadRef,
    preset: Pick<SnoozePreset, "snoozedUntil">,
    opts: { coSnoozingKeys?: ReadonlySet<string> } = {},
  ) => {
    const threadKey = scopedThreadKey(threadRef);
    if (snoozingThreadKeysRef.current.has(threadKey)) {
      return { status: "skipped" } as const;
    }
    snoozingThreadKeysRef.current.add(threadKey);
    const navigateAfterSnooze = planForwardNavigation(threadKey, opts.coSnoozingKeys);
    if (navigateAfterSnooze) departRouteThread(threadKey);
    const result = await snoozeThread(threadRef, preset.snoozedUntil);
    snoozingThreadKeysRef.current.delete(threadKey);
    if (result._tag === "Failure") {
      stayOnRouteThread(threadKey);
      return isAtomCommandInterrupted(result)
        ? ({ status: "interrupted" } as const)
        : ({ status: "failure", error: squashAtomCommandFailure(result) } as const);
    }
    if (
      shouldNavigateAfterThreadPark({
        threadKey,
        currentThreadKey: readRouteThreadKey(router, sidebarHost),
        action: "snooze",
        now: new Date().toISOString(),
        thread: readThreadShell(threadRef),
      })
    ) {
      navigateAfterSnooze?.();
    } else {
      stayOnRouteThread(threadKey);
    }
    return { status: "success" } as const;
  };
  const attemptSnooze = useStableCallback(
    (
      threadRef: ScopedThreadRef,
      preset: Pick<SnoozePreset, "snoozedUntil">,
      opts: { coSnoozingKeys?: ReadonlySet<string> } = {},
    ) => {
      void (async () => {
        const outcome = await performSnooze(threadRef, preset, opts);
        if (outcome.status === "failure") {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Failed to snooze thread`,
              description: thrownErrorMessage(outcome.error, messages) ?? gt`An error occurred.`,
            }),
          );
          return;
        }
      })();
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's snooze handler in the module-level snoozeAndAdvance registry
  useEffect(() => registerSnoozeAndAdvance(attemptSnooze), [attemptSnooze]);

  const snoozeThreads = async (
    selectedThreads: readonly EnvironmentThreadShell[],
    preset: Pick<SnoozePreset, "snoozedUntil">,
  ) => {
    if (!checkThreadOperations(selectedThreads, true, messages)) return;
    const coSnoozingKeys = new Set(selectedThreads.map(threadShellKey));
    clearSelection();
    const outcomes = await Promise.all(
      selectedThreads.map(async (thread) => {
        const threadRef = scopeThreadRef(thread.environmentId, thread.id);
        const outcome = await performSnooze(threadRef, preset, { coSnoozingKeys });
        return { outcome, threadRef };
      }),
    );
    const snoozedThreadRefs = outcomes.flatMap(({ outcome, threadRef }) =>
      outcome.status === "success" ? [threadRef] : [],
    );
    const failures = outcomes.flatMap(({ outcome }) =>
      outcome.status === "failure" ? [outcome.error] : [],
    );

    if (failures.length > 0) {
      const firstError = failures[0];
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title:
            snoozedThreadRefs.length > 0
              ? gt`${plural(
                  { count: failures.length },
                  {
                    one: part`Failed to snooze ${{ count: failures.length }} thread`,
                    other: part`Failed to snooze ${{ count: failures.length }} threads`,
                  },
                )}`
              : gt`Failed to snooze threads`,
          description: thrownErrorMessage(firstError, messages) ?? gt`An error occurred.`,
        }),
      );
    }
  };

  const openListedAsSplit = useStableCallback((threads: ReadonlyArray<SidebarThreadSummary>) => {
    // Read again: a thread can be archived or deleted while the menu is open. From the store, since
    // `threadByKey` leaves out the rows of closed sections.
    const listed = threads.flatMap((thread) => {
      const now = readThreadShell(scopeThreadRef(thread.environmentId, thread.id));
      return now === null || now.archivedAt !== null ? [] : [now];
    });
    const shown = openAsSplit(listed, routeThreadKey, threads.length - listed.length);
    if (shown !== null) void navigateToThread(shown);
  });
  // custom: splits show only in a wide main window (tkstang/open-as-split)
  const openThreadsAsSplit = sidebarHost || isMobile ? null : openListedAsSplit;
  // custom: the Needs you and Working headings open their threads too (tkstang/section-split)
  const openNeedsYouHeadingMenu = useStableCallback((position: { x: number; y: number }) =>
    openNeedsYouMenu(position, sectionSplitMenu(needsInputThreads, openThreadsAsSplit)),
  );
  const openWorkingHeadingMenu = useStableCallback(async (position: { x: number; y: number }) => {
    const menu = sectionSplitMenu(workingThreads, openThreadsAsSplit);
    menu.handle((await readLocalApi()?.contextMenu.show(menu.items, position)) ?? null);
  });
  // custom: what a group menu acts on (tkstang/bulk-send). The sections, not `searchableThreads`,
  // which keeps the rows a Space or the filters leave out.
  const bulkGroupActions: BulkGroupActions = {
    threadsOf: (groupIds) => {
      const members = [
        // custom: each once, with the rows they carry from another section (tkstang/thread-nesting)
        ...new Set([
          ...needsInputThreads.filter((t) => !needsInputElsewhereKeys.has(threadShellKey(t))),
          ...captainThreads.filter((t) => nestsHere(threadShellKey(t))),
          ...nesting.withCarried(pinnedThreads),
          ...activeThreads,
          ...workingThreads.filter((t) => !workingElsewhereKeys.has(threadShellKey(t))),
          ...snoozedThreads,
          ...settledThreads,
        ]),
      ].filter((t) => t.group && groupIds.has(t.group.id));
      // custom: a hold can hide a need on an awake lead or captain too (tkstang/snooze-needs).
      const underlying = sidebarTeams.onCaptains(
        readReplyAsks(shells, true).marked,
        new Set([...hiddenMates, ...firstMates]),
      );
      const original = new Map(underlying.map((t) => [threadShellKey(t), t]));
      return members.map((t) => original.get(threadShellKey(t)) ?? t);
    },
    openAsSplit: openThreadsAsSplit,
    settle: (members) => {
      if (!checkThreadOperations(members, true, messages)) return;
      const coSettlingKeys = new Set(members.map(threadShellKey));
      for (const t of members)
        attemptSettle(scopeThreadRef(t.environmentId, t.id), { coSettlingKeys });
    },
    areCollapsed: (groupIds) =>
      [...groupOutlines.values()].every((o) => !groupIds.has(o.group.id) || o.collapsed),
    setCollapsed: setGroupsCollapsed,
  };

  const handleMultiSelectContextMenu = useStableCallback(
    async (position: { x: number; y: number }, source: ContextMenuSource) => {
      const api = readLocalApi();
      if (!api) return;
      const selectedThreadKeys = [...useThreadSelectionStore.getState().selectedThreadKeys];
      const threadKeys = selectedThreadKeys.filter((threadKey) =>
        threadByKeyRef.current.has(threadKey),
      );
      if (threadKeys.length === 0) return;
      const count = threadKeys.length;
      const selectionNow = new Date();
      const selectedThreads = threadKeys.flatMap((threadKey) => {
        const thread = threadByKeyRef.current.get(threadKey);
        return thread ? [realThread(thread)] : [];
      });
      const settlingThreads = selectedThreads.filter(
        (thread) => thread.settledOverride !== "settled",
      );
      const canSnoozeSelection = selectedThreads.every(
        (thread) =>
          serverConfigs.has(thread.environmentId) &&
          canSnooze(thread, { now: selectionNow.toISOString() }),
      );
      const titleRegenerationThreads = selectedThreads.filter((thread) =>
        serverConfigs.has(thread.environmentId),
      );
      const regeneratableTitleThreads = titleRegenerationThreads.filter(
        (thread) => thread.titleRegeneration == null,
      );
      const titleRegenerationMenuItem = buildBulkTitleRegenerationContextMenuItem(
        {
          supportedCount: titleRegenerationThreads.length,
          actionableCount: regeneratableTitleThreads.length,
        },
        messages,
      );
      // custom: bulk Pin converts superpins, unlike Pin group (tkstang/superpinned-section)
      const toPin = selectedThreads.filter(
        (thread) =>
          serverConfigs.has(thread.environmentId) &&
          (thread.pinnedAt == null || isSuperpinned(threadShellKey(thread))),
      );
      const pinnedSelectedThreads = selectedThreads.filter(
        (thread) =>
          serverConfigs.has(thread.environmentId) &&
          (thread.pinnedAt != null || isSuperpinned(threadShellKey(thread))),
      );
      const unpinMenuItem = buildBulkUnpinContextMenuItem(
        {
          pinnedCount: pinnedSelectedThreads.length,
        },
        messages,
      );
      // Same rule as the single-thread menu: only a settled, completed run can be marked unread.
      const markUnreadThreads = selectedThreads.filter(
        (thread) =>
          canMarkLatestRunUnread(thread.latestRun, thread.source) &&
          threadRuntimeCanArchive(thread.runtime),
      );
      // Presets sync across environments, so the first selected thread's stand for all.
      const menuOpenedAt = new Date();
      const snoozePresets = resolveSnoozePresets(
        menuOpenedAt,
        timestampFormat,
        selectedThreads[0]!.environmentId,
        messages,
      );
      const groups = joinableGroups(selectedThreads);
      const bulkActions = bulkThreadActions(selectedThreads);
      // custom: (tkstang/thread-nesting, tkstang/group-nesting)
      const nestsUnder = nestRequest(selectedThreads);
      // custom: (tkstang/captain-team)
      const onTeams = teamActions(selectedThreads, captains.threads);
      // The open thread joins a selection by itself, so it doesn't count when it is in no group or another.
      const picked = selectedThreads.filter((thread) => threadShellKey(thread) !== routeThreadKey);
      const groupId = picked[0]?.group?.id;
      const subgroupMembers = selectedThreads.filter(({ group }) => group?.id === groupId);
      const makesSubgroup = picked.every(({ group }) => group?.id === groupId)
        ? subgroupRequest(groupId, subgroupMembers)
        : null;
      const organize = joinMenuGroups<string>([
        groups
          ? buildGroupMenuItems(
              {
                grouped: selectedThreads.some((thread) => thread.group),
                groups,
                disabled: !canOperateThreads(selectedThreads),
              },
              messages,
            )
          : [],
        [
          ...(makesSubgroup
            ? [
                {
                  id: "new-subgroup",
                  label: NEW_SUBGROUP_LABEL,
                  disabled: !canOperateThreads(subgroupMembers),
                },
              ]
            : []),
          ...(nestsUnder
            ? [
                {
                  id: "nest-under",
                  label: nestUnderLabel(nestsUnder),
                  disabled: !canOperateThreads(selectedThreads),
                },
              ]
            : []),
        ],
        onTeams.items,
      ]);
      const clicked = await settlePromise(() =>
        api.contextMenu.show(
          // custom: keep placement together, as on one thread (tkstang/menu-order).
          joinMenuGroups<string>([
            [
              ...(openThreadsAsSplit !== null && count > 1
                ? [{ id: "open-as-split", label: SPLIT_COPY.openAsSplit(count) }]
                : []),
              bulkActions.sendItem,
            ],
            [
              ...(toPin.length
                ? [
                    {
                      id: "pin",
                      label: gt({ context: "verb, pin the thread" })`Pin`,
                      disabled: !canOperateThreads(toPin),
                    },
                  ]
                : []),
              ...(unpinMenuItem
                ? [{ ...unpinMenuItem, disabled: !canOperateThreads(pinnedSelectedThreads) }]
                : []),
              ...(canSnoozeSelection
                ? [
                    {
                      id: "snooze",
                      label: gt`Snooze (${{ count }})`,
                      disabled: !canOperateThreads(selectedThreads, true),
                      children: [
                        ...snoozePresets.map((preset) => ({
                          id: `snooze:${preset.id}`,
                          label: preset.label,
                          detail: preset.whenLabel,
                          // custom: Last sits with Custom… (tkstang/snooze-last)
                          separatorBefore: isLastCustomSnooze(preset),
                          disabled: !canOperateThreads(selectedThreads, true),
                        })),
                        {
                          id: "snooze:custom",
                          label: gt`Custom…`,
                          separatorBefore: customSnoozeNeedsSeparator(snoozePresets),
                          disabled: !canOperateThreads(selectedThreads, true),
                        },
                      ],
                    },
                  ]
                : []),
              {
                id: "settle",
                label: gt`Settle (${{ count: settlingThreads.length }})`,
                disabled: settlingThreads.length === 0 || !canOperateThreads(settlingThreads, true),
              },
              ...(markUnreadThreads.length > 0
                ? [
                    {
                      id: "mark-unread",
                      label: gt`Mark unread (${{ count: markUnreadThreads.length }})`,
                    },
                  ]
                : []),
              ...bulkActions.readItems,
            ],
            [
              ...(titleRegenerationMenuItem
                ? [
                    {
                      ...titleRegenerationMenuItem,
                      disabled:
                        titleRegenerationMenuItem.disabled ||
                        !canOperateThreads(regeneratableTitleThreads),
                    },
                  ]
                : []),
              ...submenuOrSingle<string>(
                {
                  id: "organize",
                  label: gt`Organize`,
                  disabled: organize.every((item) => item.disabled),
                },
                organize,
              ),
            ],
            [
              {
                id: "delete",
                label: gt`Delete (${{ count }})`,
                destructive: true,
                disabled: !canOperateThreads(selectedThreads),
              },
            ],
          ]),
          position,
          source,
        ),
      );
      if (clicked._tag === "Failure" || clicked.value === null) return;
      if (clicked.value === "open-as-split") {
        openThreadsAsSplit?.(selectedThreads);
        return;
      }
      if (bulkActions.handle(clicked.value)) return;
      if (onTeams.handle(clicked.value)) {
        clearSelection();
        return;
      }
      if (clicked.value === "new-subgroup" || clicked.value === "nest-under") {
        clearSelection();
        if (clicked.value === "new-subgroup") makesSubgroup?.();
        else if (nestsUnder) openNestDialog(nestsUnder);
        return;
      }
      const actionTargets =
        clicked.value === "pin"
          ? toPin
          : clicked.value === "unpin"
            ? pinnedSelectedThreads
            : clicked.value === "regenerate-title"
              ? regeneratableTitleThreads
              : clicked.value === "settle"
                ? settlingThreads.flatMap((thread) => {
                    const current = threadByKeyRef.current.get(
                      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
                    );
                    return current && current.settledOverride !== "settled" ? [current] : [];
                  })
                : selectedThreads;
      if (clicked.value === "settle" && actionTargets.length === 0) return;
      if (
        clicked.value !== "mark-unread" &&
        !checkThreadOperations(actionTargets, isThreadTriageAction(clicked.value), messages)
      )
        return;
      // Read again: a group can be renamed or removed while the menu is open.
      const joined = joinableGroups(selectedThreads)?.find(
        (g) => clicked.value === `group:${g.id}`,
      );
      if (joined || clicked.value === "group" || clicked.value === "ungroup") {
        clearSelection();
        if (joined)
          void setThreadGroups(selectedThreads.map((thread) => ({ thread, group: joined })));
        else if (clicked.value === "group")
          openThreadGroupDialog({ kind: "add", threads: selectedThreads });
        else void setThreadGroups(ungrouped(selectedThreads));
        return;
      }
      if (clicked.value?.startsWith("snooze:")) {
        const preset =
          clicked.value === "snooze:custom"
            ? await requestCustomSnooze()
            : pickSnoozePreset(
                snoozePresets,
                clicked.value.slice("snooze:".length),
                timestampFormat,
                selectedThreads[0]!.environmentId,
                messages,
              );
        if (preset) {
          await snoozeThreads(selectedThreads, preset);
        }
        return;
      }
      if (
        (clicked.value === "pin" || clicked.value === "unpin") &&
        actionTargets.some((thread) => isSuperpinned(threadShellKey(thread))) &&
        refuseFollowedEdit()
      )
        return;
      if (clicked.value === "pin") {
        for (const thread of toPin.toReversed())
          attemptPin(scopeThreadRef(thread.environmentId, thread.id));
        clearSelection();
        return;
      }
      if (clicked.value === "unpin") {
        const confirmation =
          pinnedSelectedThreads.length > 1
            ? requestThreadsUnpinConfirmation(pinnedSelectedThreads.length)
            : undefined;
        for (const thread of pinnedSelectedThreads) {
          attemptUnpin(scopeThreadRef(thread.environmentId, thread.id), confirmation);
        }
        clearSelection();
        return;
      }
      if (clicked.value === "regenerate-title") {
        clearSelection();
        const toast = titleRegenerationToast(
          await Promise.all(
            regeneratableTitleThreads.map((thread) =>
              regenerateThreadTitle({
                environmentId: thread.environmentId,
                input: { threadId: thread.id },
              }),
            ),
          ),
          messages,
        );
        if (toast) toastManager.add(toast);
        return;
      }
      if (clicked.value === "settle") {
        settleThreads(
          actionTargets.map((thread) =>
            scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          ),
        );
        clearSelection();
        return;
      }
      if (clicked.value === "mark-unread") {
        void markThreads(markUnreadThreads, "Unread");
        clearSelection();
        return;
      }
      if (clicked.value !== "delete") return;
      if (confirmThreadDelete) {
        const confirmed = await settlePromise(() =>
          api.dialogs.confirm(
            [
              gt`${plural(
                { count },
                {
                  one: part`Delete ${{ count }} thread?`,
                  other: part`Delete ${{ count }} threads?`,
                },
              )}`,
              gt`This permanently clears conversation history for these threads.`,
            ].join("\n"),
            { variant: "destructive" },
          ),
        );
        if (confirmed._tag === "Failure" || !confirmed.value) return;
      }
      if (
        !checkThreadOperations(
          threadKeys.flatMap((threadKey) => {
            const thread = threadByKeyRef.current.get(threadKey);
            return thread ? [thread] : [];
          }),
          undefined,
          messages,
        )
      )
        return;
      const { deletedThreadKeys, firstFailure } = await deleteSelectedThreadEntries({
        entries: threadKeys.map((threadKey) => ({ threadKey })),
        delete: async ({ threadKey }, deletedThreadKeys) => {
          const thread = threadByKeyRef.current.get(threadKey);
          if (!thread) return null;
          return deleteThread(scopeThreadRef(thread.environmentId, thread.id), {
            deletedThreadKeys,
          });
        },
      });
      if (firstFailure !== null) {
        const firstError = squashAtomCommandFailure(firstFailure);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to delete threads`,
            description: thrownErrorMessage(firstError, messages) ?? gt`An error occurred.`,
          }),
        );
      }
      removeFromSelection(
        getThreadKeysToDeselectAfterDelete(selectedThreadKeys, deletedThreadKeys, (threadKey) => {
          const threadRef = parseScopedThreadKey(threadKey);
          return threadRef !== null && readThreadShell(threadRef) !== null;
        }),
      );
    },
  );

  const handleDraftContextMenu = useStableCallback(
    (draftId: DraftId, position: { x: number; y: number }, source: ContextMenuSource) => {
      void (async () => {
        const api = readLocalApi();
        const session = useComposerDraftStore.getState().getDraftSession(draftId);
        if (!api || !session || session.promotedTo) return;
        const projectGroup = projectGroupsRef.current.find((group) =>
          group.memberProjectRefs.some(
            (ref) =>
              ref.environmentId === session.environmentId && ref.projectId === session.projectId,
          ),
        );
        const workspacePath =
          session.worktreePath ??
          projectByKey.get(`${session.environmentId}:${session.projectId}`)?.workspaceRoot;
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildDraftActionMenuItems(
              {
                hasPath: Boolean(workspacePath),
                hasBranch: Boolean(session.branch),
                hasProject: projectGroup != null,
              },
              messages,
            ),
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        switch (clicked.value) {
          case "project-settings":
            if (projectGroup)
              openProjectSettings(projectGroup, {
                environmentId: session.environmentId,
                projectId: session.projectId,
              });
            return;
          case "copy-path":
            if (workspacePath) copyPathToClipboard(workspacePath, { path: workspacePath });
            return;
          case "copy-branch":
            if (session.branch) copyBranchToClipboard(session.branch, { branch: session.branch });
            return;
          case "discard": {
            // The menu may outlive draft promotion; discarding then would strand the send.
            const current = useComposerDraftStore.getState().getDraftSession(draftId);
            if (current && !current.promotedTo) discardComposerDraft(draftId);
            return;
          }
        }
      })();
    },
  );

  const handleThreadContextMenu = useStableCallback(
    (
      threadRef: ScopedThreadRef,
      position: { x: number; y: number },
      source: ContextMenuSource,
      fromSearch = false,
      rowKey?: string,
    ) => {
      void (async () => {
        const api = readLocalApi();
        if (!api) return;
        const threadKey = scopedThreadKey(threadRef);
        const selectionState = useThreadSelectionStore.getState();
        // Search results are not selectable rows, so they always act on their own thread.
        if (
          !fromSearch &&
          selectionState.hasSelection() &&
          selectionState.selectedThreadKeys.has(threadKey)
        ) {
          await handleMultiSelectContextMenu(position, source);
          return;
        }
        // Search results also reach threads in collapsed shelves, which are not rendered rows.
        const listed =
          threadByKeyRef.current.get(threadKey) ??
          searchableThreads.find((candidate) => threadShellKey(candidate) === threadKey) ??
          // custom: a captain's threads can be in any Space (tkstang/captains-list)
          threads.find((candidate) => threadShellKey(candidate) === threadKey);
        if (!listed) return;
        const thread = realThread(listed);
        const threadWorkspacePath =
          thread.worktreePath ??
          projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.workspaceRoot ??
          null;
        const configLoaded = serverConfigs.has(thread.environmentId);
        const isRegeneratingTitle = thread.titleRegeneration != null;
        const isSettled =
          settledThreadKeysRef.current.has(threadKey) ||
          // custom: or in Needs you, for a question (tkstang/needs-you-panel)
          ((fromSearch === true || thread.openQuestions !== undefined) &&
            thread.settledOverride === "settled");
        const isSnoozed =
          snoozedThreadKeysRef.current.has(threadKey) ||
          (fromSearch === true &&
            !isSettled &&
            effectiveSnoozed(thread, { now: new Date().toISOString() }));
        const isPinned = thread.pinnedAt != null;
        const snoozePresets = resolveSnoozePresets(
          new Date(),
          timestampFormat,
          thread.environmentId,
          messages,
        );
        // The menu item the user reads decides the action, also when the pop-out closes meanwhile.
        const wasPoppedOut = isThreadPoppedOut(threadRef);
        // custom: Hide thread (tkstang/sidebar-attention)
        const hideActions = threadHideActions({ key: threadKey, title: thread.title });
        // custom: Add to Space (tkstang/space-threads)
        const snoozes = threadSnoozeMenu(thread);
        const spaceActions = threadSpaceActions(threadKey, !sidebarHost?.fixedSpace);
        // custom: pick a report on Start (tkstang/home-start)
        const overviewActions = threadOverviewActions({
          environmentId: thread.environmentId,
          threadId: thread.id,
        });
        // custom: the way out of a wrong Blocked (tkstang/reply-asks)
        const askActions = replyAskActions(thread);
        // custom: Send message (tkstang/bulk-send)
        const bulkActions = bulkThreadActions([thread]);
        // custom: Detach a nested thread, or put it back (tkstang/thread-nesting)
        const nestActions = threadNestActions({
          key: threadKey,
          title: thread.title,
          parentKey: nesting.parentKeys.get(threadKey),
          nestUnder: canOperateThreads([thread]) ? nestRequest([thread]) : null,
        });
        // custom: (tkstang/captain-team)
        const onTeam = teamActions([thread], captains.threads);
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildSidebarThreadMenuItems(
              {
                canOperate: readEnvironmentScope(
                  threadRef.environmentId,
                  AuthOrchestrationOperateScope,
                ),
                canTriage: threadTriagePermitted(threadRef.environmentId),
                ...(readEnvironmentThreadGroupsEnabled(thread.environmentId)
                  ? { grouped: !!thread.group }
                  : {}),
                branch: thread.branch ?? null,
                isPinned,
                superpinned: isSuperpinned(threadKey),
                isSettled,
                isSnoozed,
                canSnoozeNow: canSnooze(thread, { now: new Date().toISOString() }),
                isRegeneratingTitle,
                isRunning: !threadRuntimeCanArchive(thread.runtime),
                hasCompletedRun: canMarkLatestRunUnread(thread.latestRun, thread.source),
                canShareWithGuest: appAtomRegistry.get(
                  canShareWithGuestAtom(threadRef.environmentId),
                ),
                canMoveWorkspace: canMoveThreadWorkspace(thread),
                canContinueElsewhere:
                  threadCanStartHandoff(thread.handoff) &&
                  readCanMoveThreads(threadRef.environmentId),
                canTurnIntoProject: canTurnThreadIntoProject(threadRef),
                canRename: !fromSearch,
                // With Labs off, an open window still offers its way back.
                canPopout: threadPopoutsSupported && (threadPopoutWindowsEnabled || wasPoppedOut),
                isPoppedOut: wasPoppedOut,
                ...(threadKey === routeThreadKey
                  ? { shortcutLabel: (command) => shortcutLabelForCommand(keybindings, command) }
                  : {}),
                supports: {
                  settlement: configLoaded,
                  snooze: configLoaded,
                  pinning: configLoaded,
                  titleRegeneration: configLoaded,
                },
                snoozePresets,
                confirmsDelete: confirmThreadDelete,
              },
              messages,
              {
                start: [bulkActions.sendItem, ...(askActions.item ? [askActions.item] : [])],
                snoozes: snoozes.items,
                spaces: spaceActions.item,
                nesting: nestActions.items,
                team: onTeam.items,
                overview: overviewActions.item,
                hide: hideActions.item,
              },
            ),
            position,
            source,
            { minWidth: 176 },
          ),
        );
        if (clicked._tag === "Failure" || clicked.value === null) return;
        if (clicked.value === "change-icon") return openThreadIcon(threadKey, thread.title);
        if (askActions.handle(clicked.value)) {
          if (inboxOpen && clicked.value === "reply-ask-dismiss")
            undoInboxDismissal(() => askActions.handle("reply-ask-restore"));
          return;
        }
        if (bulkActions.handle(clicked.value)) return;
        if (nestActions.handle(clicked.value)) return;
        if (onTeam.handle(clicked.value)) return;
        if (hideActions.handle(clicked.value)) return;
        if (snoozes.handle(clicked.value) || spaceActions.handle(clicked.value)) return;
        if (overviewActions.handle(clicked.value)) return;
        if (
          threadActionRequiresOperate(clicked.value) &&
          !checkThreadOperations([thread], isThreadTriageAction(clicked.value), messages)
        )
          return;
        if (clicked.value?.startsWith("snooze:")) {
          const preset =
            clicked.value === "snooze:custom"
              ? await requestCustomSnooze()
              : pickSnoozePreset(
                  snoozePresets,
                  clicked.value.slice("snooze:".length),
                  timestampFormat,
                  thread.environmentId,
                  messages,
                );
          if (preset) attemptSnooze(threadRef, preset);
          return;
        }
        switch (clicked.value) {
          case "group":
            openThreadGroupDialog({ kind: "add", threads: [thread] });
            return;
          case "ungroup":
            void setThreadGroups(ungrouped([thread]));
            return;
          case "popout":
            if (wasPoppedOut) closeThreadPopout(threadRef);
            else popOutThread(threadRef, messages);
            return;
          case "settle":
            attemptSettle(threadRef);
            return;
          case "unsettle":
            attemptUnsettle(threadRef);
            return;
          case "unsnooze":
            attemptUnsnooze(threadRef);
            return;
          case "superpin":
            void runThreadStep(superpinThread(threadRef), gt`Failed to unpin thread`);
            return;
          case "pin":
            attemptPin(threadRef);
            return;
          case "unpin":
            attemptUnpin(threadRef);
            return;
          case "turn-into-project": {
            const result = await turnThreadIntoProject(threadRef);
            if (result._tag === "Success") {
              toastManager.add({
                type: "success",
                title: gt`Project created`,
                description: thread.title,
              });
            } else if (!isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Could not turn thread into a project`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
            }
            return;
          }
          case "rename":
            startThreadRename(threadRef, thread.title, rowKey);
            return;
          case "share-guest":
            openGuestShareDialog(threadRef);
            return;
          case "move-workspace":
            openThreadWorkspaceDialog(threadRef, "project");
            return;
          case "continue-elsewhere":
            openThreadHandoffDialog(threadRef);
            return;
          case "regenerate-title": {
            if (isRegeneratingTitle) return;
            const toast = titleRegenerationToast(
              [
                await regenerateThreadTitle({
                  environmentId: threadRef.environmentId,
                  input: { threadId: threadRef.threadId },
                }),
              ],
              messages,
            );
            if (toast) toastManager.add(toast);
            return;
          }
          case "mark-unread":
            markThreadUnread(threadRef);
            return;
          case "copy-path":
            if (!threadWorkspacePath) {
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Path unavailable`,
                  description: gt`This thread does not have a workspace path to copy.`,
                }),
              );
              return;
            }
            copyPathToClipboard(threadWorkspacePath, { path: threadWorkspacePath });
            return;
          case "copy-branch":
            if (thread.branch) {
              copyBranchToClipboard(thread.branch, { branch: thread.branch });
            }
            return;
          case "copy-thread":
            void copyThreadReference(
              threadChipCopyTarget(threadRef, thread.title, configuredHostedAppUrl(), messages),
            );
            return;
          case "copy-thread-id":
            copyThreadIdToClipboard(thread.id, { threadId: thread.id });
            return;
          case "archive": {
            if (confirmThreadArchive) {
              const confirmed = await settlePromise(() =>
                api.dialogs.confirm(gt`Archive thread "${{ title: thread.title }}"?`),
              );
              if (confirmed._tag === "Failure" || !confirmed.value) return;
            }
            let didArchive = false;
            const result = await archiveThread(threadRef, {
              onArchived: () => {
                didArchive = true;
              },
            });
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: didArchive
                    ? gt`Thread archived, but navigation failed`
                    : gt`Failed to archive thread`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
              return;
            }
            return;
          }
          case "delete": {
            if (confirmThreadDelete) {
              const confirmed = await settlePromise(() =>
                api.dialogs.confirm(
                  [
                    gt`Delete thread "${{ title: thread.title }}"?`,
                    gt`This permanently clears conversation history for this thread.`,
                  ].join("\n"),
                  { variant: "destructive" },
                ),
              );
              if (confirmed._tag === "Failure" || !confirmed.value) return;
            }
            const result = await deleteThread(threadRef);
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Failed to delete thread`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
              return;
            }
            return;
          }
          default:
            return;
        }
      })();
    },
  );
  const handleSearchResultContextMenu = useStableCallback(
    (threadRef: ScopedThreadRef, position: { x: number; y: number }, source: ContextMenuSource) =>
      handleThreadContextMenu(threadRef, position, source, true),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for thread navigation shortcuts using the current thread list
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent, capture: boolean) => {
      if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
        return;
      }
      if (isInsideKeybindingCapture(event.target)) return;
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        matchCommand: (candidate) =>
          capture
            ? threadTraversalDirectionFromCommand(candidate) !== null
            : threadJumpIndexFromCommand(candidate) !== null,
        readContext: () => threadShortcutContext(shortcutPanelRef),
      });
      const navigateToRowKey = (targetRowKey: string | null) => {
        if (!targetRowKey) return false;
        const targetDraftId = draftIdByRowKey.get(targetRowKey);
        const targetThread = threadByKey.get(targetRowKey);
        if (targetDraftId === undefined && !targetThread) return false;
        event.preventDefault();
        event.stopPropagation();
        if (targetDraftId !== undefined) navigateToDraft(targetDraftId);
        else if (targetThread)
          navigateToThread(scopeThreadRef(targetThread.environmentId, targetThread.id));
        return true;
      };
      // Traversal runs before a focused editor can consume the key. Jumps wait for the
      // bubble phase, because focused widgets (the SSH host suggestions) claim them.
      const traversalDirection = capture ? threadTraversalDirectionFromCommand(command) : null;
      const jumpIndex = capture ? null : threadJumpIndexFromCommand(command ?? "");
      if (traversalDirection === null && jumpIndex === null) return;
      if (blockConfirmationShortcut(event)) return;
      if (traversalDirection !== null) {
        navigateToRowKey(
          resolveAdjacentThreadId({
            threadIds: orderedRowKeys,
            currentThreadId: routeRowKey,
            direction: traversalDirection,
          }),
        );
        return;
      }
      if (jumpIndex === null) return;
      navigateToRowKey(orderedRowKeys[jumpIndex] ?? null);
    };
    const onCaptureKeyDown = (event: KeyboardEvent) => onWindowKeyDown(event, true);
    const onBubbleKeyDown = (event: KeyboardEvent) => onWindowKeyDown(event, false);
    // custom: the keys of this sidebar's own window, which a Space window's is not (tkstang/space-window)
    ownerWindow.addEventListener("keydown", onCaptureKeyDown, true);
    ownerWindow.addEventListener("keydown", onBubbleKeyDown);
    return () => {
      ownerWindow.removeEventListener("keydown", onCaptureKeyDown, true);
      ownerWindow.removeEventListener("keydown", onBubbleKeyDown);
    };
  }, [
    draftIdByRowKey,
    keybindings,
    navigateToDraft,
    navigateToThread,
    orderedRowKeys,
    ownerWindow,
    routeRowKey,
    shortcutPanelRef,
    threadByKey,
  ]);

  const showJumpHints = useThreadJumpHintsVisible(keybindings, shortcutPanelRef);
  const draftJumpLabelById = showJumpHints
    ? new Map(
        listedDraftIds.flatMap((id) => {
          const label = jumpLabelByKey.get(`draft:${id}`);
          return label ? [[id, label] as const] : [];
        }),
      )
    : null;

  const viewed = newThreadContext.activeThread ?? newThreadContext.activeDraftThread;
  const hasEnvironmentFilter = excludedEnvironmentIds.size > 0;
  const canReuseCurrentProject = shouldCreateNewThreadInCurrentProject(
    hasEnvironmentFilter,
    scopeGroups.length,
    projectGroups.length,
  );
  const handleNewThreadClick = (event?: ReactMouseEvent) => {
    // custom: a Space window starts the thread itself, as its New thread keys do (tkstang/space-window)
    if (sidebarHost) {
      sidebarHost.newThread();
      return;
    }
    const scopedProjectRef = resolveScopedNewThreadProjectRef({
      shiftKey: event?.shiftKey ?? false,
      scopedProjectGroups:
        hasEnvironmentFilter && scopeGroups.length === 1
          ? scopeGroups
          : boringSidebarEnabled
            ? []
            : scopedProjectGroups,
      viewed,
    });
    if (scopedProjectRef) {
      if (isMobile) setOpenMobile(false);
      void handleNewThread(readNewThreadProjectRef(scopedProjectRef));
      return;
    }
    if (event?.shiftKey || canReuseCurrentProject) {
      if (isMobile) setOpenMobile(false);
      // With no current or open project, such as when every project is archived, pick one.
      void startNewThreadFromContext({
        activeDraftThread: newThreadContext.activeDraftThread,
        activeThread: newThreadContext.activeThread ?? undefined,
        defaultProjectRef: newThreadContext.defaultProjectRef,
        handleNewThread: (ref) => handleNewThread(readNewThreadProjectRef(ref)),
      }).then((started) => {
        if (!started) openCommandPalette({ open: "new-thread-in" });
      });
      return;
    }
    if (isMobile) setOpenMobile(false);
    openCommandPalette({ open: "new-thread-in" });
  };

  const newThreadShortcutLabel =
    shortcutLabelForCommand(keybindings, "chat.new") ??
    (canReuseCurrentProject ? shortcutLabelForCommand(keybindings, "chat.newLocal") : undefined);
  const newThreadInProjectShortcutLabel = shortcutLabelForCommand(keybindings, "chat.newLocal");
  // custom: what Captains and Metas draw their rows with
  const compactRows: CompactRowContext = {
    now: snoozeNow,
    routeRowThreadKey,
    routeThreadKey,
    revealRef: revealActiveRow,
    serverConfigs,
    projectByKey,
    projectIconFallbacksByKey,
    projectDisplayNameByKey,
    environmentLabelById,
    environmentMachineById,
    providerEntriesByEnvironment,
    actions: {
      readOpensPullRequestsInRightPanel,
      timestampFormat,
      onThreadActivate: activateThreadRow,
      onContextMenu: handleSearchResultContextMenu,
      onSettle: attemptSettleStable,
      onUnsettle: attemptUnsettle,
      onSnooze: attemptSnooze,
      onUnsnooze: attemptUnsnooze,
      onUnpin: attemptUnpin,
      onAcknowledgeWoke: acknowledgeWoke,
      onMarkUnread: markThreadUnread,
      onFileDropThreads: handleFileDrop,
    },
  };
  return (
    <SidebarFolderDrop>
      {/* custom: a Space window names its Space instead (tkstang/space-window) */}
      {sidebarHost?.fixedSpace ? (
        <SpaceWindowTitle name={sidebarHost.fixedSpace.name} />
      ) : (
        <SidebarChromeHeader isElectron={isElectron} />
      )}
      <SidebarContent
        ref={sidebarContentRef}
        className={cn(
          "min-h-full",
          // dnd-kit scrolls by the labels that open above the lifted row; a short list must have that room.
          dragState !== null &&
            !isContextDrag &&
            !groupOutlines.has(dragState.activeKey) &&
            (dragState.activeSection === "pinned"
              ? "min-h-[calc(100%+1.5rem)]"
              : "min-h-[calc(100%+3rem)]"),
        )}
        fixedHeader={
          <SidebarGroup
            className="z-[1]"
            onBlur={(event) => {
              const next = event.relatedTarget;
              if (
                next &&
                (event.currentTarget.contains(next) || next === clearSearchHistoryRef.current)
              ) {
                return;
              }
              setSearchFocused(false);
              if (showRecentSearches) clearSearchHighlight();
            }}
          >
            <SidebarThreadHeader
              hasProjects={projects.length > 0 || excludedIds.length > 0}
              projectScope={
                // custom: a Space window's Space is fixed (tkstang/space-window)
                sidebarHost?.fixedSpace || inboxOpen ? null : (
                  // custom: split inside a held Space, upstream's menu elsewhere (tkstang/space-dropdown)
                  <SpaceProjectScopeMenu
                    triggerRef={projectScopeTriggerRef}
                    groupChoices={spaceGroupChoices}
                    environments={environments}
                    excludedEnvironmentIds={excludedEnvironmentIds}
                    onChangeEnvironmentFilter={changeEnvironmentFilter}
                    scopeGroups={scopeGroups}
                    scopedProjectGroups={scopedProjectGroups}
                    projectScopeKeys={projectScopeKeys}
                    showProjectEnvironments={showProjectEnvironments}
                    primaryEnvironmentId={primaryEnvironmentId}
                    environmentMachineById={environmentMachineById}
                    keybindings={keybindings}
                    onSetProjectScopeKeys={setProjectScopeKeys}
                    onToggleProjectScopeKey={toggleProjectScopeKey}
                    onProjectMenu={handleProjectFolderContextMenu}
                    onOpenProjectSettings={openProjectSettings}
                    onOpenAddProject={openAddProjectCommandPalette}
                  />
                )
              }
              onNewThread={handleNewThreadClick}
              newThreadDisabled={projects.length === 0}
              newThreadShortcutLabel={newThreadShortcutLabel}
              newThreadInProjectShortcutLabel={newThreadInProjectShortcutLabel}
              showNewThreadInProjectHint={!canReuseCurrentProject}
              searchInputRef={threadSearchInputRef}
              searchQuery={threadSearchQuery}
              onSearchQueryChange={changeThreadSearch}
              onSearchFocus={() => setSearchFocused(true)}
              onSearchKeyDown={handleThreadSearchKeyDown}
              isSearching={isSearchingThreads}
              searchResultKeys={searchResultKeys}
              searchHighlight={searchHighlight}
              onClearSearch={clearThreadSearch}
            />
            {scopedProjectGroups.length > 0 &&
            !showEmptyState &&
            !inboxOpen &&
            !spaceHeld &&
            !sidebarHost?.fixedSpace ? (
              <div className="mt-1 flex px-2">
                <SharedTooltipTrigger
                  label={<T>Show all projects</T>}
                  render={
                    <Button
                      variant="outline"
                      size="xs"
                      className="max-w-full"
                      onClick={(event) => {
                        setProjectScopeKeys([]);
                        // Clearing unmounts this button; keyboard clicks (detail 0) keep focus in the header.
                        if (event.detail === 0) projectScopeTriggerRef.current?.focus();
                      }}
                    />
                  }
                >
                  <span className="sr-only">
                    <T>Show all projects</T>
                  </span>
                  <ListFilterIcon aria-hidden />
                  <span className="truncate" dir="auto">
                    {scopedProjectGroups.map((project) => project.displayName).join(", ")}
                  </span>
                  <XIcon aria-hidden />
                </SharedTooltipTrigger>
              </div>
            ) : null}
            {/* custom: Spaces + automation filter (tkstang/spaces-poc) */}
            {/* custom: not in a Space window, which shows one Space (tkstang/space-window) */}
            {sidebarHost?.fixedSpace ? null : (
              <SidebarSpaceBar
                inboxSpaceId={inboxOpen ? inbox.id : null}
                inboxFilters={
                  inboxOpen ? (
                    <InboxFilters
                      inbox={inbox}
                      machines={{
                        environments,
                        excludedEnvironmentIds,
                        primaryEnvironmentId,
                        machineByEnvironmentId: environmentMachineById,
                        onChange: (next) => {
                          clearSelection();
                          clearSearchHighlight();
                          useSidebarViewStore.setState({ inboxExcluded: [...next] });
                          scrollSidebarToTop(sidebarContentRef.current);
                        },
                      }}
                    />
                  ) : null
                }
                scopeGroups={scopeGroups}
                projectScopeKeys={projectScopeKeys}
                onSetProjectScopeKeys={setProjectScopeKeys}
                gestureContainerRef={sidebarContentRef}
                dotsSlot={spaceDotsSlot}
                needsInputThreads={inboxOpen ? inbox.requests : everySpace.needsInputThreads}
                filteredKeys={sidebarFilters.filteredKeys}
                automationKeys={sidebarFilters.automationKeys}
                hiddenThreadCount={sidebarFilters.hiddenThreadCount}
                automationCount={sidebarFilters.automationCount}
                onSetGroupsCollapsed={(collapsed) => setGroupsCollapsed(null, collapsed)}
                onSetNestsFolded={
                  foldableNestKeys.length === 0
                    ? null
                    : (folded) => foldNests(foldableNestKeys, folded)
                }
                hiddenProjectCount={
                  scopeGroups.filter((group) =>
                    sidebarFilters.projectHidden({
                      keys: group.memberProjectRefs.map(
                        (ref) => `${ref.environmentId}:${ref.projectId}`,
                      ),
                      name: group.displayName,
                    }),
                  ).length
                }
              />
            )}
            {/* custom: also in a fixed Space window (tkstang/snooze-needs) */}
            {inside && <SpaceSnoozeLine id={inside} />}
            {/* custom: global attention counts (tkstang/sidebar-attention). Over the captains they
                would read as a count of that list (tkstang/captains-list). */}
            {showCaptains || inboxOpen || superpinsOpen ? null : metasOpen ? (
              <MetasViewBar view={metasView} list={metasList} />
            ) : (
              <SidebarStatusStrip
                workingCount={
                  // The open thread lists whatever the filters say, so it counts here too.
                  everySpace.workingThreads.filter((thread) => {
                    const key = threadShellKey(thread);
                    return key === routeRowThreadKey || !sidebarFilters.filteredKeys.has(key);
                  }).length
                }
                needsInputCount={everySpace.needsInputThreads.length}
                onShowNeeds={
                  needsInputThreads.length ||
                  [...tiles.values()].some((tile) => tile.tileWaiting > 0)
                    ? () => {
                        if (needsInputThreads.length && !needsInputExpanded) toggleNeedsInput();
                        ownerWindow.requestAnimationFrame(() => {
                          const heading = threadListRef.current?.querySelector<HTMLElement>(
                            needsInputThreads.length
                              ? '[data-sidebar-row="shelf:needs-input"]'
                              : "[data-captain-waiting]",
                          );
                          heading?.focus({ preventScroll: true });
                          heading?.scrollIntoView({ block: "start" });
                        });
                      }
                    : undefined
                }
              />
            )}
          </SidebarGroup>
        }
      >
        <SidebarGroup className="flex-1" role="presentation">
          {showRecentSearches ? (
            <>
              <SidebarRecentSearches
                queries={recentSearches}
                highlight={searchHighlight}
                onHighlight={highlightHoveredSearchResult}
                onSelect={(query) => {
                  changeThreadSearch(query);
                  threadSearchInputRef.current?.focus();
                }}
              />
              <div className="mt-2 pl-0.5">
                <Button
                  ref={clearSearchHistoryRef}
                  size="xs-multiline"
                  variant="ghost-muted"
                  onPointerDown={(event) => event.preventDefault()}
                  onBlur={() => {
                    setSearchFocused(false);
                    clearSearchHighlight();
                  }}
                  onClick={() => {
                    changeThreadSearch("");
                    useSearchQueryHistoryStore.getState().clear();
                    threadSearchInputRef.current?.focus();
                  }}
                >
                  <span className="text-xs font-normal opacity-75">{gt`Clear search history`}</span>
                </Button>
              </div>
            </>
          ) : null}
          {isSearchingThreads ? (
            threadSearchResults.length > 0 ? (
              <DndContext
                sensors={dndSensors}
                autoScroll={false}
                onDragStart={(event) => {
                  contextDragKeyRef.current = String(event.active.id);
                }}
              >
                <SidebarThreadSearchResults
                  listRef={searchResultsListRef}
                  results={threadSearchResults}
                  resultKeys={searchResultKeys}
                  highlight={searchHighlight}
                  lostHighlightKey={lostSearchHighlightKey}
                  routeThreadKey={routeRowThreadKey}
                  settledThreadKeys={settledThreadKeys}
                  projectByKey={projectByKey}
                  projectIconFallbacksByKey={projectIconFallbacksByKey}
                  projectDisplayNameByKey={projectDisplayNameByKey}
                  environmentLabelById={environmentLabelById}
                  environmentMachineById={environmentMachineById}
                  providerEntriesByEnvironment={providerEntriesByEnvironment}
                  matchByKey={threadSearchMatchByKey}
                  searchQuery={threadSearchQuery}
                  searchMatchQuery={threadSearch.query}
                  onHighlight={highlightHoveredSearchResult}
                  onSelect={selectThreadSearchResult}
                  onContextMenu={handleSearchResultContextMenu}
                  onFileDropThreads={handleFileDrop}
                />
              </DndContext>
            ) : (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                {threadSearch.isPending
                  ? gt`Searching thread messages…`
                  : threadSearch.failed
                    ? gt`Couldn't search thread messages`
                    : gt`No threads found`}
              </p>
            )
          ) : null}
          {/* custom: the captains or the Metas, in place of the list (tkstang/captains-list, tkstang/metas-view) */}
          {showCaptains ? (
            <SidebarCaptains
              captains={captains.threads}
              waitingThreads={everySpace.withMates.waiting}
              teams={sidebarTeams}
              teamThreads={everySpace.withMates}
              scopeGroups={scopeGroups}
              threads={threads}
              context={compactRows}
            />
          ) : showMetas ? (
            <SidebarMetas
              view={metasView}
              list={metasList}
              context={compactRows}
              threads={allThreads}
            />
          ) : null}
          {/* A scope can hide every active thread; say so even when its project still has settled ones. */}
          {showEmptyState ? (
            <div
              className={cn(
                "flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-muted-foreground/60",
                guestCaptainKeys.size > 0 && "order-last",
              )}
            >
              {superpinsOpen ? (
                <SuperpinsEmpty />
              ) : metasGroups ? (
                <MetasGroupsEmpty />
              ) : projects.length === 0 ? (
                <>
                  <span>
                    <T>No projects yet</T>
                  </span>
                  <button
                    type="button"
                    onClick={openAddProjectCommandPalette}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <PlusIcon className="-mx-0.5 size-3" />
                    <T>Add project</T>
                  </button>
                </>
              ) : scopedProjectGroups.length > 0 ? (
                <>
                  <span>
                    {settledCount > 0
                      ? scopedProjectGroups.length > 1
                        ? gt`No active threads in these projects`
                        : gt`No active threads in ${{ project: scopedProjectGroups[0]!.displayName }}`
                      : scopedProjectGroups.length > 1
                        ? gt`No threads in these projects yet`
                        : gt`No threads in ${{ project: scopedProjectGroups[0]!.displayName }} yet`}
                  </span>
                  <button
                    type="button"
                    // custom: a narrowed Space lists all of itself instead of leaving for All (tkstang/space-dropdown)
                    onClick={() => {
                      if (narrowedSpace === null) return setProjectScopeKeys([]);
                      narrowedSpace.clear();
                      setProjectScopeKeys(persistedProjectScopeKeys);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    {narrowedSpace === null ? <T>Show all projects</T> : narrowedSpace.showAllLabel}
                  </button>
                </>
              ) : hasEnvironmentFilter ? (
                <>
                  <span>
                    <T>No threads in the selected environments</T>
                  </span>
                  <button
                    type="button"
                    onClick={() => changeEnvironmentFilter(new Set())}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <T>Show all environments</T>
                  </button>
                </>
              ) : (
                <T>No threads yet</T>
              )}
            </div>
          ) : null}
          {noDrag.hint}
          {showThreadList || showInbox ? (
            <DndContext
              sensors={dndSensors}
              autoScroll={
                isContextDrag && !scrollsUnsorted
                  ? false
                  : dragState?.keepTop
                    ? GRID_AUTO_SCROLL
                    : SIDEBAR_AUTO_SCROLL
              }
              collisionDetection={dndCollisionDetection}
              modifiers={dndModifiers}
              onDragStart={handleThreadDragStart}
              onDragOver={handleThreadDragOver}
              onDragEnd={handleThreadDragEnd}
            >
              <SidebarSortableContext
                items={sidebarListItems}
                dragging={dragState !== null}
                enabled={!isContextDrag}
                settledOrder={draggedSettledOrder}
                settledExpanded={settledShelfExpanded}
                settledVisibleCount={settledVisibleCount}
                routeThreadKey={routeRowThreadKey}
                snoozedThreadCount={snoozedThreads.length}
              >
                <ul
                  ref={attachTreeRef}
                  // Presentation flattens VoiceOver's list interaction boundary while preserving descendant
                  // controls.
                  role="presentation"
                  onPointerDown={noDrag.onPointerDown}
                  className={cn(
                    "relative flex flex-col gap-px",
                    sidebarListItems.length > 0 &&
                      !(showEmptyState && guestCaptainKeys.size) &&
                      "flex-1",
                    actionSweep !== null && "**:pointer-events-none",
                    // custom: what a drop nests under or goes back to (tkstang/thread-nesting)
                    "**:data-nest-over:bg-sidebar-row-hover **:data-nest-over:ring-1 **:data-nest-over:ring-inset **:data-nest-over:ring-primary/70",
                    "**:data-nest-refused:ring-1 **:data-nest-refused:ring-inset **:data-nest-refused:ring-destructive/70",
                    // Projected rows (two boundary labels, two hints) extend the scroll range; a range that
                    // shrinks as the target changes clamps scrollTop and flips the target under a still pointer.
                    // A group drag projects none.
                    dragState !== null &&
                      !isContextDrag &&
                      !groupOutlines.has(dragState.activeKey) &&
                      "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-(--sidebar-drag-reach) after:h-px after:content-['']",
                  )}
                  style={
                    dragState === null
                      ? undefined
                      : ({ "--sidebar-drag-reach": `${dragState.reach}px` } as CSSProperties)
                  }
                >
                  {(() => {
                    const draggedOutline =
                      dragState === null || isContextDrag
                        ? undefined
                        : groupOutlines.get(dragState.activeKey);
                    const renderThreadRow = (
                      thread: EnvironmentThreadShell,
                      section: SidebarSection,
                      // The tree row of the project folder this row sits in.
                      folderRow?: string,
                      // custom: the rows to draw inside this one, or the row this one is drawn in
                      // and whether it ends it (tkstang/thread-nesting)
                      nestedKeys?: readonly string[],
                      nestedIn?: { readonly parentRow: string; readonly last: boolean },
                      superpin = false,
                    ): ReactNode => {
                      const threadKey = scopedThreadKey(
                        scopeThreadRef(thread.environmentId, thread.id),
                      );
                      const isCard =
                        section === "needsInput" ||
                        section === "captains" ||
                        section === "active" ||
                        section === "pinned" ||
                        section === "working";
                      const inAwaySection = section === "needsInput" || section === "working";
                      const kept = nesting.keptKeys.has(threadKey);
                      const away = kept && inAwaySection && !showInbox;
                      const rowId = superpin
                        ? `:superpin:${threadKey}`
                        : away
                          ? awayRowId(threadKey)
                          : threadKey;
                      const outline =
                        superpin || showInbox || inAwaySection
                          ? undefined
                          : outlines.get(threadKey);
                      const actionSection = superpin ? sectionByThreadKey.get(threadKey) : section;
                      const renaming =
                        renamingThreadKey === threadKey && shownRenamingRow === rowId;
                      const lastMember = outline?.members.at(-1);
                      const lastMemberKey = lastMember && threadShellKey(lastMember);
                      const rowVariant = outline
                        ? "outline"
                        : folderRow
                          ? folderRowsMultiline
                            ? "folder-multiline"
                            : "folder"
                          : isCard
                            ? "card"
                            : "slim";
                      return (
                        <MemoSortableThreadRow
                          key={superpin ? threadKey : rowId}
                          {...(section === "captains" ? tiles.get(threadKey) : undefined)}
                          sortableId={superpin ? threadKey : rowId}
                          superpin={superpin}
                          away={away}
                          superpinned={superpins.saved.has(threadKey)}
                          contextDrag={isContextDrag}
                          inboxRow={showInbox}
                          sortableDisabled={
                            showInbox ||
                            section === "captains" ||
                            renamingThreadKey === threadKey ||
                            (superpin
                              ? !!sidebarHost || superpins.rows.length < 2
                              : !draggableThreadKeys.has(threadKey)) ||
                            optimisticDrop !== null
                          }
                          thread={thread}
                          variant={rowVariant}
                          lastInGroup={
                            nestedIn?.last ??
                            (outline?.collapsed === true ||
                              (lastMemberKey !== undefined &&
                                (nesting.parentKeys.get(lastMemberKey) ?? lastMemberKey) ===
                                  threadKey))
                          }
                          nest={
                            showInbox || inAwaySection || superpin
                              ? undefined
                              : nesting.nests.get(threadKey)
                          }
                          nestUnfolded={unfoldedKeys.has(threadKey)}
                          onToggleNest={toggleThreadNest}
                          /* custom: the need belongs to the row, not its children (tkstang/automations-page) */
                          threadLine={
                            showInbox && thread.replyNeeds?.length ? (
                              <InboxNeedLine
                                needs={thread.replyNeeds}
                                showTime={inbox.sort !== "quickest"}
                              />
                            ) : undefined
                          }
                          nestedRows={
                            !showInbox && nestedKeys?.length ? (
                              <NestedRows
                                inGroup={outline !== undefined}
                                activeGroup={outline?.active}
                              >
                                {nestedKeys.map((key, index) => {
                                  const nestedThread = threadByKey.get(key);
                                  return nestedThread
                                    ? renderThreadRow(nestedThread, section, undefined, undefined, {
                                        parentRow: rowId,
                                        last: index === nestedKeys.length - 1,
                                      })
                                    : null;
                                })}
                              </NestedRows>
                            ) : undefined
                          }
                          followsGroupDrag={
                            outline !== undefined && outline === draggedOutline && !nestedIn
                          }
                          dragInGroup={
                            dragState?.activeKey === threadKey && !isContextDrag
                              ? dragState.targetSection !== "settled" &&
                                dragState.targetGroup !== null
                              : null
                          }
                          activeGroup={outline?.active}
                          groupTint={
                            groupTintEnabled && !nestedIn
                              ? groupIconColor(outline?.group.icon)
                              : undefined
                          }
                          layout={rowLayout}
                          calmMode={calm.mode}
                          section={section}
                          filteredHidden={sidebarFilters.dimmedKeys.has(threadKey)}
                          navigationParent={
                            nestedIn?.parentRow ??
                            outline?.id ??
                            (superpin ? "shelf:superpinned" : folderRow) ??
                            sectionParent(section, threadKey)
                          }
                          variantAction={
                            actionSection === "snoozed"
                              ? "unsnooze"
                              : actionSection === "settled"
                                ? "unsettle"
                                : "settle"
                          }
                          settlementSupported={serverConfigs.has(thread.environmentId)}
                          snoozeSupported={serverConfigs.has(thread.environmentId)}
                          pinningSupported={serverConfigs.has(thread.environmentId)}
                          multiplePullRequestsSupported={serverConfigs.has(thread.environmentId)}
                          titleNote={metaGroups?.noteOf(thread)}
                          isPinned={
                            (metaGroups?.realThread(thread) ?? thread).pinnedAt != null ||
                            superpins.saved.has(threadKey)
                          }
                          dropVerb={
                            dragState?.activeKey === threadKey && !dragState.joinsGroup
                              ? resolveSidebarDropVerb(dragState.activeSection, dragTargetSection)
                              : null
                          }
                          dragOverPinned={
                            dragState?.activeKey === threadKey &&
                            !dragState.joinsGroup &&
                            dragTargetSection === "pinned"
                          }
                          sweepAction={actionSweep?.keys.has(threadKey) ? actionSweep.action : null}
                          snoozedUntil={
                            section === "snoozed" && !outline?.sharedWakeAt
                              ? (thread.snoozedUntil ?? null)
                              : null
                          }
                          wokeAt={threadWokeAt(thread, { now: snoozeNow })}
                          isActive={routeRowThreadKey === threadKey}
                          revealRef={routeRowThreadKey === threadKey ? revealActiveRow : undefined}
                          isRouteThread={routeThreadKey === threadKey}
                          readOpensPullRequestsInRightPanel={readOpensPullRequestsInRightPanel}
                          jumpLabel={showJumpHints ? (jumpLabelByKey.get(threadKey) ?? null) : null}
                          environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                          environmentMachine={
                            environmentMachineById.get(thread.environmentId) ?? "server"
                          }
                          project={
                            projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null
                          }
                          projectIconFallbacks={projectIconFallbacksByKey.get(
                            `${thread.environmentId}:${thread.projectId}`,
                          )}
                          projectDisplayName={
                            projectDisplayNameByKey.get(
                              `${thread.environmentId}:${thread.projectId}`,
                            ) ?? null
                          }
                          providerEntryByInstanceId={
                            providerEntriesByEnvironment.get(thread.environmentId) ??
                            EMPTY_PROVIDER_ENTRIES
                          }
                          timestampFormat={timestampFormat}
                          onThreadClick={handleThreadClickStable}
                          onThreadActivate={activateThreadRow}
                          onStartRename={startThreadRename}
                          onRenameTitleChange={setRenamingTitle}
                          onCommitRename={commitThreadRename}
                          onCancelRename={cancelThreadRename}
                          isRenaming={renaming}
                          renamingTitle={renaming ? renamingTitle : ""}
                          onContextMenu={handleThreadContextMenu}
                          onSettle={attemptSettleStable}
                          onActionSweepStart={startActionSweep}
                          onUnsettle={attemptUnsettle}
                          onSnooze={attemptSnooze}
                          onUnsnooze={attemptUnsnooze}
                          onUnpin={attemptUnpin}
                          onAcknowledgeWoke={acknowledgeWoke}
                          onMarkUnread={markThreadUnread}
                          onFileDropThreads={handleFileDrop}
                        />
                      );
                    };
                    if (showInbox)
                      return (
                        <SidebarInbox
                          threads={threads}
                          offline={
                            environments.filter(
                              (env) =>
                                !excludedEnvironmentIds.has(env.environmentId) &&
                                !connectedEnvironmentIds.includes(env.environmentId),
                            ).length
                          }
                          inbox={inbox}
                          row={(thread, idle) =>
                            renderThreadRow(thread, idle ? "active" : "needsInput")
                          }
                        />
                      );
                    const from =
                      isContextDrag || draggedOutline ? null : (dragState?.activeSection ?? null);
                    const items: ReactNode[] = [
                      <SidebarDraftBlock
                        key="draft-sessions"
                        draftIds={draftIds}
                        routeDraftComposer={routeDraftComposer}
                        terminalLabels={draftTerminalLabels}
                        jumpLabelByDraftId={draftJumpLabelById}
                        projectByKey={projectByKey}
                        projectIconFallbacksByKey={projectIconFallbacksByKey}
                        projectDisplayNameByKey={projectDisplayNameByKey}
                        routeDraftId={routeDraftIdForRows}
                        layout={rowLayout}
                        calmMode={calm.mode}
                        onNavigateToDraft={navigateToDraft}
                        onDraftContextMenu={handleDraftContextMenu}
                        onFileDropDraft={handleFileDrop}
                      />,
                    ];
                    // custom: a heading takes the rows of its inner groups, drawn before it (tkstang/group-nesting)
                    const innerRows = new Map<string, { id: string; rows: ReactNode[] }[]>();
                    const drawn = sidebarListItems.flatMap((item) => {
                      if (item.kind !== "group" || !item.inner) return [{ item, into: items }];
                      const inner = item.inner.map((rows) => ({
                        id: rows.find((row) => row.kind === "group")!.key,
                        rows: [] as ReactNode[],
                      }));
                      innerRows.set(item.key, inner);
                      return [
                        ...item.inner.flatMap((rows, index) =>
                          rows.map((row) => ({ item: row, into: inner[index]!.rows })),
                        ),
                        { item, into: items },
                      ];
                    });
                    // custom: areas, projects and so on (tkstang/metas-view)
                    let kindAbove: MetaKind | undefined;
                    for (const { item, into } of drawn) {
                      if (metaGroups && item.kind !== "marker" && item.section === "active") {
                        const first =
                          item.kind === "group"
                            ? groupThreads(groupOutlines.get(item.key))[0]
                            : undefined;
                        const kind = first
                          ? metaGroups.kindOf(first)
                          : metaGroups.kindOfKey(item.key);
                        if (into === items && kind !== undefined && kind !== kindAbove) {
                          kindAbove = kind;
                          items.push(
                            <li
                              key={`meta-kind:${kind}`}
                              data-thread-selection-safe
                              className="list-none mx-0.5"
                            >
                              <MetaKindLabel
                                kind={kind}
                                count={kindCounts.get(kind) ?? 0}
                                {...sectionToggle("active", kind)}
                              />
                            </li>,
                          );
                        }
                        if (!kindOpen(kind)) continue;
                      }
                      if (item.kind === "group") {
                        const outline = groupOutlines.get(item.key);
                        if (!outline) continue;
                        const pinTargets = groupPinTargets(outline);
                        // custom: not the ones away in Needs you or Working (tkstang/thread-nesting)
                        const resting = outline.members.filter(
                          (member) => !nesting.keptKeys.has(threadShellKey(member)),
                        );
                        into.push(
                          <SidebarThreadGroup
                            key={outline.id}
                            outline={outline}
                            navigationParent={sectionParent(
                              item.section,
                              threadShellKey((outline.members[0] ?? outline.innerMembers?.[0])!),
                            )}
                            tint={groupTintEnabled ? groupIconColor(outline.group.icon) : undefined}
                            // custom: a Meta's name, place and members are not T3's to change (tkstang/metas-view)
                            canEdit={!metaGroups && canOperateThreads(outline.members)}
                            canSettle={resting.length > 0 && canOperateThreads(resting, true)}
                            inner={innerRows.get(outline.id)}
                            placement={() => groupPlacement(outline)}
                            canPin={
                              !metaGroups &&
                              pinTargets.length > 0 &&
                              pinTargets.every((member) =>
                                serverConfigs.has(member.environmentId),
                              ) &&
                              canOperateThreads(pinTargets)
                            }
                            onPin={pinThreadGroup}
                            contextDrag={isContextDrag}
                            draggable={
                              !metaGroups &&
                              (item.section === "pinned" || item.section === "active") &&
                              (outline.members.length > 0 ||
                                groupNesting.standing.has(outline.id)) &&
                              optimisticDrop === null
                            }
                            onToggle={(all) =>
                              all
                                ? foldGroupTree(outline)
                                : toggleGroup(outline.section, outline.group.id)
                            }
                            bulk={bulkGroupActions}
                            onSettle={() => {
                              if (!checkThreadOperations(resting, true, messages)) return;
                              if (outline.section === "settled") {
                                for (const member of outline.members)
                                  attemptUnsettle(scopeThreadRef(member.environmentId, member.id));
                              } else {
                                settleThreads(resting.map(threadShellKey));
                              }
                            }}
                            newThreadDestinations={() =>
                              threadGroupDestinations({
                                members: threads.filter(
                                  (t) => t.group?.id === outline.group.id && t.archivedAt === null,
                                ),
                                projectLabel: (projectRef) => {
                                  const key =
                                    `${projectRef.environmentId}:${projectRef.projectId}` as const;
                                  const project = projectByKey.get(key);
                                  return project &&
                                    project.archivedAt == null &&
                                    connectedEnvironmentIds.includes(projectRef.environmentId) &&
                                    readEnvironmentThreadGroupsEnabled(projectRef.environmentId) &&
                                    readEnvironmentScope(
                                      projectRef.environmentId,
                                      AuthOrchestrationOperateScope,
                                    )
                                    ? (projectDisplayNameByKey.get(key) ?? project.title)
                                    : null;
                                },
                                environmentLabel: (environmentId) =>
                                  environmentLabelById.get(environmentId) ?? null,
                              })
                            }
                            onNewThread={(projectRef) => {
                              if (isMobile) setOpenMobile(false);
                              // custom: Superpins lists no drafts (tkstang/superpin)
                              if (superpinsOpen) returnToThreads();
                              void handleNewThread(projectRef, { group: outline.group });
                            }}
                            onEdit={(kind) => {
                              const members = threads.filter(
                                (t) => t.group?.id === outline.group.id && t.archivedAt === null,
                              );
                              if (checkThreadOperations(members, undefined, messages))
                                openThreadGroupDialog({
                                  kind,
                                  group: outline.group,
                                  threads: members,
                                });
                            }}
                          />,
                        );
                        continue;
                      }
                      if (item.kind === "thread") {
                        // Folders draw active rows in their own place below.
                        if (projectFolders !== null && item.section === "active") continue;
                        if (!item.hidden)
                          into.push(
                            renderThreadRow(
                              threadByKey.get(item.key)!,
                              // custom: the Space's visitor draws as a plain open row (tkstang/space-visitor)
                              item.key === spaceVisitorKey ? "active" : item.section,
                              undefined,
                              item.nested,
                            ),
                          );
                        continue;
                      }
                      if (projectFolders !== null && item.marker === "active-placeholder") {
                        if (!activeOpen) continue;
                        for (const folder of projectFolders) {
                          const folderRow = sidebarFolderRowId(folder.group.projectKey);
                          const showMore = !folder.collapsed && folder.hiddenThreads.length > 0;
                          items.push(
                            <SidebarProjectFolderHeader
                              key={`project-folder:${folder.group.projectKey}`}
                              navigationParent={labelsAtRest.active ? "shelf:active" : undefined}
                              group={folder.group}
                              collapsed={folder.collapsed}
                              hiddenThreads={folder.hiddenThreads}
                              onDragProject={manualProjectOrder ? setDraggedProjectKey : undefined}
                              draggedProject={draggedProject}
                              onDropProject={dropProject}
                              onToggle={toggleProjectFolder}
                              onNewThread={startThreadInProjectFolder}
                              onContextMenu={handleProjectFolderContextMenu}
                            />,
                          );
                          for (const thread of folder.threads) {
                            items.push(renderThreadRow(thread, "active", folderRow));
                          }
                          if (showMore || folder.canShowLess) {
                            items.push(
                              <li
                                key={`project-folder-more:${folder.group.projectKey}`}
                                className="list-none"
                              >
                                <button
                                  type="button"
                                  data-sidebar-row={`${folderRow}:more`}
                                  data-sidebar-parent={folderRow}
                                  onClick={() =>
                                    toggleProjectFolderShowAll(folder.group.projectKey)
                                  }
                                  className={REVEAL_ROW_CLASS_NAME}
                                >
                                  <ChevronDownIcon
                                    aria-hidden
                                    className={cn("size-4 shrink-0", !showMore && "rotate-180")}
                                  />
                                  {showMore
                                    ? gt`${plural(
                                        { count: folder.hiddenThreads.length },
                                        {
                                          one: part`Show ${{ count: folder.hiddenThreads.length }} more`,
                                          other: part`Show ${{ count: folder.hiddenThreads.length }} more`,
                                        },
                                      )}`
                                    : gt`Show less`}
                                </button>
                              </li>,
                            );
                          }
                        }
                        continue;
                      }
                      switch (item.marker) {
                        case "needs-input-header":
                          items.push(
                            <SidebarSectionHeader
                              key="needs-input-shelf-header"
                              marker="needs-input-header"
                              label={gt`Needs you`}
                              count={needsInputThreads.length}
                              toggle={{
                                expanded: needsInputExpanded,
                                onToggle: (all) => {
                                  if (all)
                                    folds.setOpen("needs-input-elsewhere", !needsInputExpanded);
                                  toggleNeedsInput();
                                },
                              }}
                              onOpenMenu={openNeedsYouHeadingMenu}
                            />,
                          );
                          break;
                        case "needs-input-elsewhere":
                        case "working-elsewhere": {
                          const marker = item.marker;
                          const needs = marker === "needs-input-elsewhere";
                          const keys = needs ? needsInputElsewhereKeys : workingElsewhereKeys;
                          const count = (needs ? needsInputThreads : workingThreads).filter(
                            (thread) => keys.has(threadShellKey(thread)),
                          ).length;
                          items.push(
                            <SidebarSectionHeader
                              count={count}
                              toggle={{
                                expanded: folds.isOpen(marker),
                                onToggle: () => folds.setOpen(marker, !folds.isOpen(marker)),
                              }}
                              key={item.marker}
                              marker={item.marker}
                              label={gt`Other Spaces`}
                            />,
                          );
                          break;
                        }
                        case "captains":
                          items.unshift(
                            <CaptainsSection
                              key="captains"
                              captains={captainThreads}
                              row={(thread) => renderThreadRow(thread, "captains")}
                            />,
                          );
                          break;
                        case "superpinned-header":
                          items.push(
                            <SidebarSectionHeader
                              key={item.marker}
                              marker={item.marker}
                              label="Superpinned"
                              count={superpins.count}
                              toggle={{ expanded: superpins.expanded, onToggle: superpins.toggle }}
                            />,
                          );
                          if (superpins.expanded)
                            items.push(
                              <SuperpinRows
                                key="superpins"
                                keys={superpins.rows.map(threadShellKey)}
                                onMove={(key, over) => {
                                  listMotionRef.current?.suspend();
                                  moveSuperpin(key, over);
                                }}
                              >
                                {superpins.rows.map((thread) =>
                                  renderThreadRow(
                                    thread,
                                    "pinned",
                                    undefined,
                                    undefined,
                                    undefined,
                                    true,
                                  ),
                                )}
                              </SuperpinRows>,
                            );
                          break;
                        case "pinned-header":
                          items.push(
                            <SidebarDragBoundary
                              key="pinned-header"
                              marker="pinned-header"
                              label={gt({ context: "sidebar section" })`Pinned`}
                              visible={from !== null}
                              // custom: also at rest, with a count (tkstang/pinned-only)
                              toggle={sectionToggle("pinned")}
                              count={labelsAtRest.pinned ? pinnedCount : undefined}
                              isDropTarget={dragTargetSection === "pinned"}
                              closesNeedsInput={
                                needsInputThreads.length > 0 && spaceVisitorKey === null
                              }
                            />,
                          );
                          break;
                        case "space-visitor":
                          items.push(
                            <SidebarSpaceVisitorMarker
                              key="space-visitor"
                              closesNeedsInput={needsInputThreads.length > 0}
                            />,
                          );
                          break;
                        case "pinned-divider":
                          items.push(
                            <SidebarDragBoundary
                              key="pinned-divider"
                              marker="pinned-divider"
                              label={gt({ context: "sidebar section" })`Active`}
                              visible={from !== null}
                              toggle={sectionToggle("active")}
                              count={labelsAtRest.active ? activeThreads.length : undefined}
                              isDropTarget={dragTargetSection === "active"}
                            />,
                          );
                          break;
                        case "active-placeholder":
                          items.push(
                            <SidebarSectionPlaceholder
                              key="active-placeholder"
                              marker="active-placeholder"
                              label={gt({ context: "sidebar section" })`Active`}
                              showHint={
                                from !== null &&
                                (activeRows.length === 0 ||
                                  (from === "active" &&
                                    activeRows.length === 1 &&
                                    dragTargetSection !== null &&
                                    dragTargetSection !== "active"))
                              }
                              isDropTarget={dragTargetSection === "active"}
                            />,
                          );
                          break;
                        case "working-header":
                          items.push(
                            <SidebarSectionHeader
                              key="working-shelf-header"
                              marker="working-header"
                              className="mt-auto"
                              label={gt({ context: "sidebar section" })`Working`}
                              count={workingThreads.length}
                              toggle={{
                                expanded: workingShelfExpanded,
                                onToggle: (all) => {
                                  if (all)
                                    folds.setOpen("working-elsewhere", !workingShelfExpanded);
                                  toggleWorkingShelf();
                                },
                              }}
                              onOpenMenu={
                                openThreadsAsSplit === null ? undefined : openWorkingHeadingMenu
                              }
                            />,
                          );
                          break;
                        case "snoozed-header":
                          items.push(
                            <SidebarSectionHeader
                              key="snoozed-shelf-header"
                              marker="snoozed-header"
                              className={cn(workingThreads.length === 0 && "mt-auto")}
                              label={gt({ context: "sidebar section" })`Snoozed`}
                              count={snoozedThreads.length}
                              toggle={{
                                expanded: snoozedShelfExpanded,
                                onToggle: (all) => {
                                  if (all)
                                    setShelfGroupsCollapsed(
                                      "snoozed",
                                      snoozedThreads,
                                      snoozedShelfExpanded,
                                    );
                                  toggleSnoozedShelf();
                                },
                              }}
                            />,
                          );
                          break;
                        case "settled-header":
                          items.push(
                            <SidebarSectionHeader
                              key="settled-shelf-header"
                              marker="settled-header"
                              className={cn(
                                workingThreads.length + snoozedThreads.length === 0 && "mt-auto",
                              )}
                              label={
                                checkOlder
                                  ? gt`Settled (loaded)`
                                  : gt({ context: "sidebar section" })`Settled`
                              }
                              count={settledCount}
                              canToggle={settledCount > 0 || checkOlder}
                              dragging={from !== null}
                              isDropTarget={dragTargetSection === "settled"}
                              toggle={{
                                expanded: settledShelfExpanded,
                                onToggle: (all) => {
                                  if (all)
                                    setShelfGroupsCollapsed(
                                      "settled",
                                      settledThreads,
                                      settledShelfExpanded,
                                    );
                                  toggleSettledShelf();
                                },
                              }}
                            />,
                          );
                          break;
                        case "settled-placeholder":
                          items.push(
                            <SidebarSectionPlaceholder
                              key="settled-placeholder"
                              marker="settled-placeholder"
                              label={gt({ context: "sidebar section" })`Settled`}
                              showHint={
                                from !== null &&
                                (renderedSettledThreads.length === 0 ||
                                  (from === "settled" &&
                                    renderedSettledThreads.length === 1 &&
                                    dragTargetSection !== null &&
                                    dragTargetSection !== "settled"))
                              }
                              isDropTarget={dragTargetSection === "settled"}
                            />,
                          );
                          break;
                      }
                    }
                    return items;
                  })()}
                  {settledShelfExpanded && (hiddenSettledCount > 0 || checkOlder) ? (
                    <li className="list-none">
                      <button
                        type="button"
                        data-sidebar-row="settled:more"
                        data-sidebar-parent="shelf:settled"
                        aria-disabled={olderSettledShelf.loading}
                        onClick={() => {
                          if (olderSettledShelf.loading) return;
                          olderSettledShelf.retry();
                          // A failed page was already counted when it was first asked for.
                          if (!olderPageFailed) {
                            if (pageOlder) olderSettledShelf.loadNext();
                            else showMoreSettled();
                          }
                        }}
                        className={REVEAL_ROW_CLASS_NAME}
                      >
                        {/* Plus means "add", so revealing more uses a chevron. */}
                        <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
                        {olderSettledShelf.loading
                          ? gt`Loading`
                          : olderPageFailed
                            ? gt`Could not load older threads. Retry`
                            : pageOlder
                              ? gt`Check older threads`
                              : gt`${plural(
                                  {
                                    count: Math.min(
                                      hiddenSettledCount,
                                      THREAD_LIST_SETTLED_PAGE_COUNT,
                                    ),
                                  },
                                  {
                                    one: part`Show ${{ count: Math.min(hiddenSettledCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more`,
                                    other: part`Show ${{ count: Math.min(hiddenSettledCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more`,
                                  },
                                )}`}
                      </button>
                    </li>
                  ) : null}
                </ul>
              </SidebarSortableContext>
            </DndContext>
          ) : null}
        </SidebarGroup>
      </SidebarContent>
      {/* custom: not in a Space window, which shows one Space (tkstang/space-dots) */}
      {sidebarHost?.fixedSpace ? null : <div ref={setSpaceDotsSlot} className="shrink-0" />}
      <SidebarChromeFooter
        isElectron={isElectron}
        // custom: not in a Space window, which shows one Space (tkstang/captains-list)
        inboxButton={
          sidebarHost?.fixedSpace
            ? null
            : inboxIcon({
                count: countInboxRequests(
                  // custom: hidden mates count on their captain (tkstang/captain-team)
                  (threads === allThreads
                    ? everySpace.searchableThreads
                    : filterVisibleThreadListThreads(
                        sidebarTeams.onCaptains(allThreads, hiddenMates),
                        { delegatedUnderParent },
                      )
                  ).filter((thread) => !hiddenMates.has(threadShellKey(thread))),
                  snoozeNow,
                ),
                onToggle: sidebarView.toggleInbox,
              })
        }
        captainsHat={
          !sidebarHost?.fixedSpace && (captains.threads.length > 0 || view === "captains")
            ? attentionIcon({
                id: "captains",
                name: "Captains",
                icon: <HatIcon />,
                needInput: captains.needInput,
                needApproval: captains.needApproval,
                onToggle: sidebarView.toggleCaptains,
              })
            : null
        }
        // custom: count the same machines as the hat, across Spaces (tkstang/superpin)
        superpinsButton={
          !sidebarHost?.fixedSpace && superpinsView.available
            ? attentionIcon({
                id: "superpins",
                name: "Superpins",
                icon: <SuperpinIcon />,
                ...superpinsView.waiting(
                  captainSource.needsInputThreads,
                  sidebarFilters.filteredKeys,
                ),
                onToggle: sidebarView.toggleSuperpins,
              })
            : null
        }
        metasButton={
          !sidebarHost?.fixedSpace && (metasView.configured || view === "metas")
            ? attentionIcon({
                id: "metas",
                name: "Metas",
                icon: <MetasIcon />,
                needInput: metasList.needInput,
                needApproval: metasList.needApproval,
                onToggle: sidebarView.toggleMetas,
              })
            : null
        }
      />
      {/* custom: outside the list, so a row that goes leaves it open (tkstang/sidebar-answer) */}
      <SidebarAnswerPopover onOpenThread={navigateToThread} />
    </SidebarFolderDrop>
  );
}
