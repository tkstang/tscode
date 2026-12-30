/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useNavigate } from "@tanstack/react-router";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ChevronDownIcon, ChevronLeftIcon, FunnelIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { useUiStateStore } from "~/uiStateStore";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import { Button } from "../../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { SidebarSortMenu } from "../sort/SidebarSortMenu";
import { useMetasViewStore } from "../metas/metasViewStore";
import { useHideMates } from "../captains/useSidebarTeams";
import { returnToThreads, useSidebarViewStore } from "../sidebarViewStore";
import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  countSpaceNeedsInput,
  isEmptySpaceKey,
  isHeldSpaceEmpty,
  planSpaceSync,
  resolveActiveSpaceId,
  resolveHeldSelection,
  resolveSpaceRowMembership,
  spaceSelectionKeys,
  stepSpace,
} from "./sidebarSpaces.logic";
import { setBlockedThreadsShown, useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { type SidebarFilterKey, useSidebarSpacesStore } from "./sidebarSpacesStore";
import { createSpace } from "./spaceActions";
import { resolveShownDots } from "./spaceDots.logic";
import { SpaceDots, type SpaceDotItem } from "./SpaceDots";
import { SpaceDotsPage, SpaceListPage, SpaceOptionsPage, type SpaceMenuPage } from "./SpaceMenu";
import { resolveListedHeldSpace } from "./spaceNarrowing.logic";
import { useSpaceSwitchGestures } from "./useSpaceSwitchGestures";

const SpaceIconDialog = lazy(() => import("./SpaceIconDialog"));

const LIST_PAGE: SpaceMenuPage = { kind: "list" };
const SPACE_NAME_CLASS_NAME =
  "flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-sm font-semibold text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-sidebar-row-hover";

/**
 * Personal customization: the open Space's name with its drop-down, the Filters button, and the
 * row of dots it draws above the footer (tkstang/space-dots). Selecting a Space writes the project scope through `onSetProjectScopeKeys`,
 * the same path the project filter menu uses, and records the selection, which holds until
 * the filter changes by other means.
 */
export function SidebarSpaceBar(props: {
  readonly inboxSpaceId: string | null;
  readonly inboxFilters: ReactNode;
  readonly scopeGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly projectScopeKeys: ReadonlyArray<string>;
  readonly onSetProjectScopeKeys: (keys: readonly string[]) => void;
  readonly gestureContainerRef: RefObject<HTMLElement | null>;
  /** Where the dots go. They are drawn from here so switching, syncing and swipes mount once. */
  readonly dotsSlot: HTMLElement | null;
  /** Threads in Needs Input across every Space, for each Space's dot and badge. */
  readonly needsInputThreads: readonly EnvironmentThreadShell[];
  /** Rows the filters leave out of every Space. */
  readonly filteredKeys: ReadonlySet<string>;
  /** Every automation thread, for the Automations dot. */
  readonly automationKeys: ReadonlySet<string>;
  /** What each Filters toggle would bring back. */
  readonly hiddenProjectCount: number;
  readonly hiddenThreadCount: number;
  readonly automationCount: number;
  /** Folds or unfolds every group heading listed (tkstang/bulk-send). */
  readonly onSetGroupsCollapsed: (collapsed: boolean) => void;
  /** Custom (tkstang/thread-nesting): null while no listed thread has any under it. */
  readonly onSetNestsFolded: ((folded: boolean) => void) | null;
}) {
  const navigate = useNavigate();
  const store = useSidebarSpacesStore();
  const view = useSidebarViewStore((state) => state.view);
  const captainsOpen = view === "captains";
  const metasOpen = view === "metas";
  const metasGroups = useMetasViewStore((state) => state.arrangement !== "metas");
  const [menuOpen, setMenuOpen] = useState(false);
  const [iconSpaceId, setIconSpaceId] = useState<string | null>(null);
  const [page, setPage] = useState<SpaceMenuPage>(LIST_PAGE);
  // The dot or + the drop-down opened from; null is its own button.
  const [menuAnchor, setMenuAnchor] = useState<{ getBoundingClientRect: () => DOMRect } | null>(
    null,
  );
  const persistedScopeKeys = useUiStateStore((ui) => ui.sidebarProjectScopeKeys);
  const setPersistedScopeKeys = useUiStateStore((ui) => ui.setSidebarProjectScopeKeys);
  const pickableKeys = props.scopeGroups.map((group) => group.projectKey);
  const inbox = props.inboxSpaceId !== null;
  const viewName = inbox
    ? "Inbox"
    : metasOpen
      ? "Metas"
      : view === "superpins"
        ? "Superpins"
        : null;
  const activeId = props.inboxSpaceId ?? resolveActiveSpaceId(store, persistedScopeKeys);
  const membersByGroupKey = new Map(
    props.scopeGroups.map((group) => [
      group.projectKey,
      group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
    ]),
  );
  const needsInputBySpace = countSpaceNeedsInput({
    spaces: store.spaces,
    pickableKeys,
    memberProjectKeys: (key) => membersByGroupKey.get(key) ?? [],
    threads: props.needsInputThreads.map((thread) => ({
      key: scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      id: thread.id,
      environmentId: thread.environmentId,
      projectId: thread.projectId,
      group: thread.group,
    })),
    hiddenKeys: props.filteredKeys,
    automationKeys: store.automationsSpaceEnabled ? props.automationKeys : undefined,
  });
  const activeSpace = store.spaces.find((space) => space.id === activeId) ?? null;
  const held = resolveHeldSelection(store, persistedScopeKeys);
  const activeSpaceIsEmpty = isHeldSpaceEmpty(held);
  // The drop-down's button marks a narrowing made from the header dropdown.
  const narrowing = inbox
    ? null
    : (resolveListedHeldSpace(store, persistedScopeKeys)?.narrowing ?? null);
  const narrowedSpaceId = narrowing?.spaceId ?? null;
  // An empty Space's placeholder is no project, so it is never saved into a Space.
  const savableScopeKeys = props.projectScopeKeys.filter((key) => !isEmptySpaceKey(key));

  // A held Space follows its projects as hosts connect and projects are added or claimed. Inbox
  // lists every machine, so its projects are not the ones the thread list would hold.
  const syncKeys = inbox ? null : planSpaceSync(store, persistedScopeKeys, pickableKeys);
  const syncKey = syncKeys === null ? null : JSON.stringify(syncKeys);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rewrites the persisted project scope when the selected Space's live membership changes
  useEffect(() => {
    if (syncKey === null) return;
    const state = useSidebarSpacesStore.getState();
    if (state.selection === null) return;
    const keys = JSON.parse(syncKey) as string[];
    state.setSelection({ spaceId: state.selection.spaceId, appliedKeys: keys });
    setPersistedScopeKeys(keys);
  }, [syncKey, setPersistedScopeKeys]);

  const selectSpace = (id: string): boolean => {
    // Picking any Space, the held one included, lists the whole Space again.
    if (id !== AUTOMATIONS_SPACE_ID || store.automationsSpaceEnabled) store.setNarrowing(null);
    if (id === ALL_SPACE_ID) {
      store.setSelection(null);
      props.onSetProjectScopeKeys([]);
      return true;
    }
    // Automations lists every project, so it holds the All scope with its own selection.
    if (id === AUTOMATIONS_SPACE_ID) {
      if (!store.automationsSpaceEnabled) return false;
      store.setSelection({ spaceId: AUTOMATIONS_SPACE_ID, appliedKeys: [] });
      props.onSetProjectScopeKeys([]);
      return true;
    }
    const state = useSidebarSpacesStore.getState();
    const space = state.spaces.find((candidate) => candidate.id === id);
    if (!space) return false;
    const keys = spaceSelectionKeys(space, state.spaces, pickableKeys);
    state.setSelection({ spaceId: space.id, appliedKeys: keys });
    props.onSetProjectScopeKeys(keys);
    return true;
  };

  const dots = resolveShownDots({
    spaces: store.spaces,
    automations: store.automationsSpaceEnabled,
    activeId,
    needsInput: needsInputBySpace,
    temporaryDots: store.temporaryDots,
  });
  const dotOrder = [...dots.permanent, ...dots.temporary];

  useSpaceSwitchGestures({
    containerRef: props.gestureContainerRef,
    swipeEnabled: store.swipeEnabled && (store.spaces.length > 0 || store.automationsSpaceEnabled),
    onStep: (direction) => {
      const next = stepSpace(dotOrder, activeId, direction);
      return next !== null && selectSpace(next);
    },
    onPick: (index) => {
      const id = dotOrder[index];
      return id !== undefined && selectSpace(id);
    },
  });

  const itemOf = (id: string): SpaceDotItem => {
    const space = store.spaces.find((candidate) => candidate.id === id);
    return {
      id,
      space,
      name: space?.name ?? (id === AUTOMATIONS_SPACE_ID ? `Automations` : `All`),
      needsInput:
        inbox && id === ALL_SPACE_ID
          ? props.needsInputThreads.length
          : (needsInputBySpace.get(id) ?? 0),
    };
  };
  const openMenu = (next: SpaceMenuPage, anchor: Element | null) => {
    setPage(next);
    // Where the dot was: its options can move or remove the dot itself, which would hide them.
    const place = anchor?.getBoundingClientRect();
    setMenuAnchor(place ? { getBoundingClientRect: () => place } : null);
    setMenuOpen(true);
  };
  const activeName = activeId === null ? `Custom` : itemOf(activeId).name;
  const listsThread = (thread: EnvironmentThreadShell): boolean => {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (activeId === AUTOMATIONS_SPACE_ID) return props.automationKeys.has(key);
    if (props.filteredKeys.has(key)) return false;
    if (activeId === ALL_SPACE_ID) return true;
    const memberProjectKeys = (group: string) => membersByGroupKey.get(group) ?? [];
    if (activeSpace === null) {
      const project = `${thread.environmentId}:${thread.projectId}`;
      return props.projectScopeKeys.some((group) => memberProjectKeys(group).includes(project));
    }
    return resolveSpaceRowMembership({
      space: activeSpace,
      spaces: store.spaces,
      pickableKeys,
      memberProjectKeys,
    })(thread);
  };

  // custom: also in Settings and on the Needs you heading, which goes away with its last row
  // (tkstang/reply-asks)
  const blockedShown = useReplyAsksStore((state) => state.shown);
  // custom: (tkstang/captain-team)
  const hideMates = useHideMates();
  const filtersOn =
    store.showHiddenProjects ||
    store.showHiddenThreads ||
    store.showAutomations ||
    store.needsInputEverySpace ||
    store.blockedEverySpace ||
    store.workingEverySpace ||
    !blockedShown ||
    hideMates?.hidden === true;
  const filterSwitch = (filter: SidebarFilterKey, label: string, count?: number) => (
    <MenuCheckboxItem
      variant="switch"
      checked={store[filter]}
      onCheckedChange={(checked) => store.setFilter(filter, checked === true)}
    >
      <span className="flex items-center gap-2">
        {label}
        {count === undefined ? null : (
          <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
        )}
      </span>
    </MenuCheckboxItem>
  );

  const optionsSpace =
    page.kind === "space" ? store.spaces.find((space) => space.id === page.id) : undefined;
  const iconSpace = store.spaces.find((space) => space.id === iconSpaceId);
  const closeMenu = () => setMenuOpen(false);
  const pageContent = () => {
    if (page.kind === "dots") return <SpaceDotsPage key="dots" onBack={() => setPage(LIST_PAGE)} />;
    if (page.kind === "space" && optionsSpace !== undefined) {
      return (
        <SpaceOptionsPage
          key={optionsSpace.id}
          space={optionsSpace}
          naming={page.naming === true}
          onSaveFilter={
            activeId === null && !optionsSpace.rest && savableScopeKeys.length > 0
              ? () => store.updateSpaceKeys(optionsSpace.id, savableScopeKeys)
              : null
          }
          onMoreIcons={() => {
            closeMenu();
            setIconSpaceId(optionsSpace.id);
          }}
          onBack={() => setPage(LIST_PAGE)}
          onClose={closeMenu}
        />
      );
    }
    return (
      <SpaceListPage
        key="list"
        inbox={inbox}
        items={[
          ALL_SPACE_ID,
          ...store.spaces.filter((space) => !space.temporary).map((space) => space.id),
          ...(store.automationsSpaceEnabled ? [AUTOMATIONS_SPACE_ID] : []),
          ...store.spaces.filter((space) => space.temporary).map((space) => space.id),
        ].map(itemOf)}
        activeId={activeId}
        // While narrowed, the filter the sidebar lists is only part of the Space.
        canSaveFilter={!inbox && savableScopeKeys.length > 0 && narrowedSpaceId === null}
        onSelect={(id) => {
          closeMenu();
          selectSpace(id);
        }}
        onPage={setPage}
        onNew={() => {
          const id = createSpace();
          if (id !== null) setPage({ kind: "space", id, naming: true });
        }}
        onSaveFilter={() => {
          const id = createSpace({ projectKeys: savableScopeKeys });
          if (id !== null) setPage({ kind: "space", id, naming: true });
        }}
        onAddUnspaced={() => {
          closeMenu();
          const id = store.addUnspaced();
          if (id !== null) selectSpace(id);
        }}
        onManage={() => {
          closeMenu();
          void navigate({ to: "/settings/spaces" });
        }}
      />
    );
  };

  return (
    <div className="@container flex items-center gap-1 px-1 pt-1" data-custom="sidebar-space-bar">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {viewName ? (
          <button
            type="button"
            aria-label={`Back to threads from ${viewName}`}
            className={cn(
              SPACE_NAME_CLASS_NAME,
              "shrink-0 @max-[14.5rem]:gap-0.5 @max-[14.5rem]:px-0.5 @max-[14.5rem]:text-xs",
            )}
            onClick={returnToThreads}
          >
            <ChevronLeftIcon aria-hidden className="size-3.5 shrink-0" />
            {viewName}
          </button>
        ) : null}
        <Popover
          open={menuOpen}
          onOpenChange={(open) => (open ? openMenu(LIST_PAGE, null) : closeMenu())}
        >
          {/* custom: Captains takes the drop-down's place, and this is its way back (tkstang/captains-list) */}
          {captainsOpen ? (
            <button
              type="button"
              aria-label="Back to threads from Captains"
              onClick={returnToThreads}
              className={SPACE_NAME_CLASS_NAME}
            >
              <ChevronLeftIcon aria-hidden className="size-3.5 shrink-0" />
              Captains
            </button>
          ) : (
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label={`Spaces, ${activeName}${narrowedSpaceId === null ? "" : `, narrowed`}`}
                  className={cn(
                    SPACE_NAME_CLASS_NAME,
                    viewName &&
                      "text-xs font-medium text-sidebar-muted-foreground @max-[14.5rem]:gap-0.5 @max-[14.5rem]:px-0.5",
                  )}
                />
              }
            >
              <span className="min-w-0 truncate" dir="auto">
                {activeName}
              </span>
              {narrowedSpaceId !== null ? (
                <span
                  aria-hidden
                  data-custom="sidebar-space-narrowed"
                  className="size-1.5 shrink-0 rounded-full bg-current opacity-60"
                />
              ) : null}
              <ChevronDownIcon
                aria-hidden
                className="size-3.5 shrink-0 text-sidebar-muted-foreground"
              />
            </PopoverTrigger>
          )}
          <PopoverPopup
            aria-label="Spaces"
            align={menuAnchor === null ? "start" : "center"}
            side={menuAnchor === null ? "bottom" : "top"}
            anchor={menuAnchor ?? undefined}
            padding="none"
          >
            {pageContent()}
          </PopoverPopup>
        </Popover>
        {/* custom: what Show only left, and the way back (tkstang/bulk-send) */}
        {narrowing?.shownOnly !== undefined && !captainsOpen ? (
          <Button
            size="micro"
            variant="secondary"
            aria-label={`Only ${narrowing.shownOnly}, show all`}
            onClick={() => store.setNarrowing(null)}
          >
            <span className="min-w-0 truncate" dir="auto">{`Only ${narrowing.shownOnly}`}</span>
            <XIcon />
          </Button>
        ) : null}
        {activeSpaceIsEmpty && !inbox && !captainsOpen && view !== "superpins" ? (
          <span className="shrink-0 px-1 text-2xs text-sidebar-muted-foreground">{`No projects`}</span>
        ) : null}
      </div>
      {/* custom: the list's order, and folding every group (tkstang/sidebar-sort) */}
      {inbox ? (
        props.inboxFilters
      ) : (
        <>
          {/* custom: the tree of Metas has its own order and folds (tkstang/metas-view) */}
          {metasOpen && !metasGroups ? null : (
            <SidebarSortMenu
              keepsGroups={metasOpen && metasGroups}
              onSetGroupsCollapsed={props.onSetGroupsCollapsed}
              onSetNestsFolded={props.onSetNestsFolded}
            />
          )}
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label={filtersOn ? `Filters, some on` : `Filters`}
                  data-custom="sidebar-filters-button"
                  className={cn(
                    "relative grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                    filtersOn ? "text-sidebar-foreground" : "text-sidebar-muted-foreground",
                  )}
                />
              }
            >
              <FunnelIcon className="size-3" />
              {filtersOn ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute end-0 top-0 size-1.5 rounded-full ring-1 ring-sidebar",
                    NEEDS_INPUT_INDIGO.dot,
                  )}
                />
              ) : null}
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuGroup>
                <MenuGroupLabel>{`Filters`}</MenuGroupLabel>
                {filterSwitch(
                  "showHiddenProjects",
                  `Show hidden projects`,
                  props.hiddenProjectCount,
                )}
                {filterSwitch("showHiddenThreads", `Show hidden threads`, props.hiddenThreadCount)}
                {filterSwitch("showAutomations", `Show automations`, props.automationCount)}
                <MenuCheckboxItem
                  variant="switch"
                  checked={blockedShown}
                  onCheckedChange={(checked) => setBlockedThreadsShown(checked === true)}
                >
                  {`Show blocked in Needs you`}
                </MenuCheckboxItem>
                {hideMates ? (
                  <MenuCheckboxItem
                    variant="switch"
                    checked={hideMates.hidden}
                    onCheckedChange={(checked) => hideMates.setHidden(checked === true)}
                  >
                    {`Hide captains’ mates`}
                  </MenuCheckboxItem>
                ) : null}
              </MenuGroup>
              <MenuSeparator />
              {/* custom: rows from other Spaces join the held one (tkstang/every-space) */}
              <MenuGroup>
                <MenuGroupLabel>{`Every Space`}</MenuGroupLabel>
                {filterSwitch("needsInputEverySpace", `Needs you from all Spaces`)}
                {blockedShown ? filterSwitch("blockedEverySpace", `Blocked from all Spaces`) : null}
                {filterSwitch("workingEverySpace", `Working from all Spaces`)}
              </MenuGroup>
              <MenuSeparator />
              <MenuItem
                onClick={() => void navigate({ to: "/settings/sidebar", hash: "hidden-threads" })}
              >
                <MenuItemLabel>{`Edit hidden rules…`}</MenuItemLabel>
              </MenuItem>
            </MenuPopup>
          </Menu>
        </>
      )}
      {iconSpace ? (
        <Suspense fallback={null}>
          <SpaceIconDialog
            space={iconSpace}
            onPick={(icon) => store.setSpaceLook(iconSpace.id, { ...iconSpace, icon })}
            onClose={() => setIconSpaceId(null)}
          />
        </Suspense>
      ) : null}
      {props.dotsSlot === null
        ? null
        : createPortal(
            <SpaceDots
              permanent={dots.permanent.map(itemOf)}
              temporary={dots.temporary.map(itemOf)}
              // Captains is no Space, so no dot reads as open.
              activeId={captainsOpen ? null : activeId}
              openDot={store.openDot}
              onSelect={selectSpace}
              onOptions={(id, anchor) =>
                openMenu(
                  store.spaces.some((space) => space.id === id) ? { kind: "space", id } : LIST_PAGE,
                  anchor,
                )
              }
              onCreated={(id, anchor) => openMenu({ kind: "space", id, naming: true }, anchor)}
              listsThread={listsThread}
            />,
            props.dotsSlot,
          )}
    </div>
  );
}
