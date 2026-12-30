import { setSpaceSnooze, useNeedSnoozes } from "./needSnoozeStore";
import { randomUUID } from "~/lib/utils";
import { useUiStateStore } from "~/uiStateStore";
import * as Equal from "effect/Equal";
import { create, type StateCreator } from "zustand";
import type { SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import { changeMembership, hiddenKeys } from "@tscode/shared/mobile-spaces/spaceMembership";
import type { SpaceTakeover } from "@tscode/shared/mobile-spaces/spaceEditing";

import {
  AUTOMATIONS_SPACE_ID,
  resolveHeldSelection,
  sanitizeSidebarSpacesState,
  type HiddenRule,
  type SidebarSpace,
  type SidebarSpaceSelection,
  type SidebarSpacesState,
} from "./sidebarSpaces.logic";
import {
  decodeSpaceDots,
  joinStoredSpaces,
  moveSpaceBy,
  orderSpaces,
  placeSpace,
  readBackOwn,
  settleTakes,
  splitStoredSpaces,
  takeGroups,
  withoutSpace,
  withSpaceColors,
  type SpaceDotSettings,
  type StoredSpaceDots,
  type TakenGroup,
} from "./spaceDots.logic";
import { refuseFollowedEdit, useSpaceFollow } from "./spaceFollow";
import {
  narrowingAfterStoredChange,
  pruneSpaceNarrowing,
  retainHeldNarrowing,
  type SpaceNarrowing,
} from "./spaceNarrowing.logic";

/**
 * Device-local, like the project filter it builds on (`t3code:ui-state:v1`). Kept in its own
 * key, not ClientSettings: the official desktop decodes client settings with the upstream
 * schema, which would drop fields a custom frontend adds.
 */
const SIDEBAR_SPACES_STORAGE_KEY = "t3code:custom:sidebar-spaces:v1";
/**
 * Custom (tkstang/space-dots): what older builds don't know, apart because they drop unknown
 * fields from the key above whenever they write it.
 */
const SPACE_DOTS_STORAGE_KEY = "t3code:custom:space-dots:v1";

function readKey(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function readSpaceSources() {
  return {
    sidebar: readKey(SIDEBAR_SPACES_STORAGE_KEY),
    dots: readKey(SPACE_DOTS_STORAGE_KEY),
  };
}

function read() {
  const sources = readSpaceSources();
  const { openDot, temporaryDots, ...dots } = decodeSpaceDots(sources.dots);
  const state = sanitizeSidebarSpacesState(
    sources.sidebar,
    dots.temporary.map((space) => space.id),
  );
  const removedLast =
    !!sources.sidebar &&
    typeof sources.sidebar === "object" &&
    "removedLast" in sources.sidebar &&
    sources.sidebar.removedLast === true &&
    !state.spaces.length;
  return {
    ...state,
    spaces: joinStoredSpaces(state.spaces, dots),
    openDot,
    temporaryDots,
    removedLast,
  };
}

function write(state: SidebarSpacesStore, previous: SidebarSpacesStore) {
  if (typeof window === "undefined") return;
  const view = {
    selection: state.selection,
    swipeEnabled: state.swipeEnabled,
    environmentNicknames: state.environmentNicknames,
    showHiddenThreads: state.showHiddenThreads,
    showHiddenProjects: state.showHiddenProjects,
    showAutomations: state.showAutomations,
    needsInputEverySpace: state.needsInputEverySpace,
    blockedEverySpace: state.blockedEverySpace,
    workingEverySpace: state.workingEverySpace,
  };
  const dotSettings = { openDot: state.openDot, temporaryDots: state.temporaryDots };
  try {
    // Switching views (including automatic selection repair at startup) must not
    // rewrite a damaged definition from the sidebar's lenient in-memory copy.
    if (
      state.spaces === previous.spaces &&
      state.hiddenRules === previous.hiddenRules &&
      state.hiddenProjectKeys === previous.hiddenProjectKeys &&
      state.hiddenThreadKeys === previous.hiddenThreadKeys &&
      state.automationsSpaceEnabled === previous.automationsSpaceEnabled
    ) {
      const raw = window.localStorage.getItem(SIDEBAR_SPACES_STORAGE_KEY);
      if (raw !== null) {
        const sidebar: unknown = JSON.parse(raw);
        if (!sidebar || typeof sidebar !== "object" || Array.isArray(sidebar)) return;
        window.localStorage.setItem(
          SIDEBAR_SPACES_STORAGE_KEY,
          JSON.stringify({ ...sidebar, ...view }),
        );
        if (state.openDot !== previous.openDot || state.temporaryDots !== previous.temporaryDots) {
          const dots: unknown = JSON.parse(
            window.localStorage.getItem(SPACE_DOTS_STORAGE_KEY) ?? '{"spaces":{},"temporary":[]}',
          );
          if (!dots || typeof dots !== "object" || Array.isArray(dots)) return;
          window.localStorage.setItem(
            SPACE_DOTS_STORAGE_KEY,
            JSON.stringify({ ...dots, ...dotSettings }),
          );
        }
        return;
      }
      if (window.localStorage.getItem(SPACE_DOTS_STORAGE_KEY) !== null) return;
    }

    const { permanent, dots } = splitStoredSpaces(state.spaces);
    // A failed second write must remain recognizable after a restart.
    const revision = randomUUID();
    window.localStorage.setItem(
      SIDEBAR_SPACES_STORAGE_KEY,
      JSON.stringify({
        revision,
        removedLast: state.removedLast && !permanent.length,
        spaces: permanent,
        hiddenRules: state.hiddenRules,
        hiddenProjectKeys: state.hiddenProjectKeys,
        hiddenThreadKeys: state.hiddenThreadKeys,
        automationsSpaceEnabled: state.automationsSpaceEnabled,
        ...view,
      } satisfies SidebarSpacesState & { revision: string; removedLast: boolean }),
    );
    window.localStorage.setItem(
      SPACE_DOTS_STORAGE_KEY,
      JSON.stringify({
        revision,
        ...dots,
        ...dotSettings,
      } satisfies StoredSpaceDots & { revision: string }),
    );
  } catch {}
}

export type SidebarFilterKey =
  | "showHiddenThreads"
  | "showHiddenProjects"
  | "showAutomations"
  | "needsInputEverySpace"
  | "blockedEverySpace"
  | "workingEverySpace";

interface SidebarSpacesStore extends SidebarSpacesState, SpaceDotSettings {
  readonly removedLast: boolean;
  addSpace: (
    name: string,
    projectKeys: ReadonlyArray<string>,
    groupIds?: readonly string[],
    temporary?: boolean,
    threadKeys?: readonly string[],
  ) => string | null;
  addUnspaced: () => string | null;
  toggleMember: (id: string, field: "groupIds" | "projectKeys" | "threadKeys", key: string) => void;
  updateSpaceKeys: (id: string, projectKeys: ReadonlyArray<string>) => void;
  /** Custom (tkstang/space-proposals): all Spaces at once, for an applied proposal or its undo. */
  replaceSpaces: (spaces: ReadonlyArray<SidebarSpace>) => void;
  renameSpace: (id: string, name: string) => void;
  removeSpace: (id: string) => void;
  setSpaceLook: (
    id: string,
    look: { [Key in "icon" | "color"]?: SidebarSpace[Key] | undefined },
  ) => void;
  setKeepDot: (id: string, keepDot: boolean) => void;
  setDotSettings: (settings: Partial<SpaceDotSettings>) => void;
  /** Move groups into a permanent Space, out of the others (`takeGroups`). */
  takeGroups: (id: string, groups: ReadonlyArray<TakenGroup>) => void;
  /** Make a temporary Space permanent, or undo that; its groups then stay in their own Space. */
  setTemporary: (id: string, temporary: boolean, reason?: "undo-promotion") => void;
  /** Record the picked Space and the scope keys written for it; null for All or a manual filter. */
  setSelection: (selection: SidebarSpaceSelection | null) => void;
  moveSpace: (id: string, direction: -1 | 1) => void;
  /** Place a Space before another of its kind, or last for null (`placeSpace`). */
  placeSpace: (id: string, beforeId: string | null) => void;
  setSwipeEnabled: (value: boolean) => void;
  setFilter: (filter: SidebarFilterKey, value: boolean) => void;
  setAutomationsSpaceEnabled: (value: boolean) => void;
  /** Adds an enabled rule and returns its id. */
  addHiddenRule: (rule?: Partial<Omit<HiddenRule, "id">>) => string;
  updateHiddenRule: (id: string, patch: Partial<Omit<HiddenRule, "id">>) => void;
  removeHiddenRule: (id: string) => void;
  /** Hide or unhide a project's member checkouts (`${environmentId}:${projectId}`). */
  setProjectsHidden: (projectKeys: ReadonlyArray<string>, hidden: boolean) => void;
  setThreadHidden: (threadKey: string, hidden: boolean) => void;
  /** Not persisted: the rule Settings scrolls to and edits first, such as one made from the sidebar. */
  focusedRuleId: string | null;
  setFocusedRuleId: (id: string | null) => void;
  /** A blank nickname removes the entry, so the sidebar shows the real name again. */
  setEnvironmentNickname: (environmentId: string, nickname: string) => void;
  /**
   * Not persisted, and per window: the members of the held Space the sidebar is narrowed to from
   * the split header dropdown. Picking a Space (even the same one) or leaving it clears it.
   */
  narrowing: SpaceNarrowing | null;
  setNarrowing: (narrowing: SpaceNarrowing | null) => void;
}

/** The part of the store another Mac's published copy replaces (tkstang/follow-spaces). */
function editsFollowed(state: SidebarSpacesStore, next: Partial<SidebarSpacesStore>) {
  const permanent = (spaces: ReadonlyArray<SidebarSpace>) =>
    spaces.filter((space) => !space.temporary);
  return (
    (next.spaces !== undefined &&
      next.spaces !== state.spaces &&
      !Equal.equals(permanent(next.spaces), permanent(state.spaces))) ||
    (
      ["hiddenRules", "hiddenProjectKeys", "hiddenThreadKeys", "automationsSpaceEnabled"] as const
    ).some((field) => next[field] !== undefined && next[field] !== state[field])
  );
}

/** Every edit the store makes. A followed or another window's copy arrives through `setState`. */
const refusingFollowedEdits =
  (creator: StateCreator<SidebarSpacesStore>): StateCreator<SidebarSpacesStore> =>
  (set, get, api) =>
    creator(
      (edit) =>
        set((state) => {
          const next = typeof edit === "function" ? edit(state) : edit;
          const own = !editsFollowed(state, next);
          if (own && (next.spaces === undefined || next.spaces === state.spaces)) return next;
          if (refuseFollowedEdit(own)) return state;
          // Only a local removal proves intent. A companion can arrive before its Space.
          if (!own && next.spaces) {
            const { active, document } = useNeedSnoozes.getState();
            for (const { id, temporary } of state.spaces) {
              if (
                !temporary &&
                active.has(id) &&
                !next.spaces.some((s) => s.id === id && !s.temporary)
              )
                setSpaceSnooze(id, null, document.entries["space:" + id]);
            }
          }
          return next;
        }),
      get,
      api,
    );

const createStore: StateCreator<SidebarSpacesStore> = (set, get) => ({
  ...read(),
  addSpace: (name, projectKeys, groupIds, temporary, threadKeys) => {
    const trimmed = name.trim();
    if (trimmed === "" || refuseFollowedEdit(temporary)) return null;
    // Never made from the name: an old Undo or open dialog must not hit a later Space called the same.
    const id = `${temporary ? "temporary:" : ""}${randomUUID()}`;
    const space: SidebarSpace = {
      id,
      name: trimmed,
      projectKeys: [...projectKeys],
      ...(groupIds?.length ? { groupIds } : {}),
      ...(threadKeys?.length ? { threadKeys } : {}),
      ...(temporary ? { temporary } : {}),
    };
    set((state) => ({
      spaces: withSpaceColors(orderSpaces([...state.spaces, space])).map((colored) =>
        // Giving an older Space its first color is an edit too, which a followed copy can't take.
        useSpaceFollow.getState().following && !colored.temporary
          ? (state.spaces.find((current) => current.id === colored.id) ?? colored)
          : colored,
      ),
      removedLast: !!temporary && state.removedLast,
    }));
    return id;
  },
  addUnspaced: () => {
    const { spaces } = get();
    // Keep an existing "everything else" Space, including its name and position.
    const existing = spaces.find((space) => space.rest);
    if (existing) return existing.id;
    if (refuseFollowedEdit()) return null;
    const names = new Set(spaces.map((space) => space.name.toLowerCase()));
    let name = "Unspaced";
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `Unspaced ${n}`;
    const id = randomUUID();
    set({ spaces: [{ id, name, projectKeys: [], rest: true }, ...spaces], removedLast: false });
    return id;
  },
  toggleMember: (id, field, key) =>
    set((state) => {
      const spaces = changeMembership(state.spaces, id, { field, key }, "toggle");
      // A member taken out of the Space leaves the narrowing too, so re-adding it doesn't narrow.
      return { spaces, narrowing: pruneSpaceNarrowing(state.narrowing, spaces) };
    }),
  updateSpaceKeys: (id, projectKeys) =>
    set((state) => {
      const spaces = state.spaces.map((space) =>
        space.id === id ? { ...space, projectKeys: [...projectKeys] } : space,
      );
      return { spaces, narrowing: pruneSpaceNarrowing(state.narrowing, spaces) };
    }),
  replaceSpaces: (spaces) => {
    const kept = new Set(spaces.map((space) => space.id));
    const gone = new Set(
      get()
        .spaces.map((space) => space.id)
        .filter((id) => !kept.has(id)),
    );
    const ui = useUiStateStore.getState();
    const held = resolveHeldSelection(get(), ui.sidebarProjectScopeKeys)?.space.id;
    // Leave a Space that goes away for All, as removeSpace does.
    if (held !== undefined && gone.has(held)) ui.setSidebarProjectScopeKeys([]);
    set((state) => ({
      spaces,
      removedLast:
        !spaces.some((space) => !space.temporary) &&
        (state.removedLast || state.spaces.some((space) => !space.temporary)),
      selection: state.selection && gone.has(state.selection.spaceId) ? null : state.selection,
      narrowing: pruneSpaceNarrowing(state.narrowing, spaces),
    }));
  },
  renameSpace: (id, name) =>
    set((state) => ({
      spaces: state.spaces.map((space) =>
        space.id === id && name.trim() !== "" ? { ...space, name: name.trim() } : space,
      ),
    })),
  removeSpace: (id) => {
    // Before the filter below leaves the Space.
    if (refuseFollowedEdit(get().spaces.find((space) => space.id === id)?.temporary)) return;
    const ui = useUiStateStore.getState();
    if (resolveHeldSelection(get(), ui.sidebarProjectScopeKeys)?.space.id === id) {
      ui.setSidebarProjectScopeKeys([]);
    }
    set((state) => ({
      spaces: withoutSpace(state.spaces, id),
      removedLast: state.spaces.some((space) => !space.temporary)
        ? state.spaces.every((space) => space.temporary || space.id === id)
        : state.removedLast,
      selection: state.selection?.spaceId === id ? null : state.selection,
      narrowing: state.narrowing?.spaceId === id ? null : state.narrowing,
    }));
  },
  setSpaceLook: (id, { icon, color }) =>
    set((state) => ({
      spaces: state.spaces.map((space) => {
        if (space.id !== id) return space;
        const { icon: _icon, color: _color, ...rest } = space;
        return { ...rest, ...(icon ? { icon } : {}), ...(color ? { color } : {}) };
      }),
    })),
  setKeepDot: (id, keepDot) =>
    set((state) => ({
      spaces: state.spaces.map((space) =>
        space.id === id && space.temporary ? { ...space, keepDot } : space,
      ),
    })),
  setDotSettings: (settings) => set(settings),
  takeGroups: (id, groups) =>
    set((state) => {
      const spaces = takeGroups(state.spaces, id, groups);
      return { spaces, narrowing: pruneSpaceNarrowing(state.narrowing, spaces) };
    }),
  setTemporary: (id, temporary, reason) =>
    set((state) => {
      const space = state.spaces.find((candidate) => candidate.id === id);
      if (!space || space.rest || !!space.temporary === temporary) return state;
      const { temporary: _temporary, keepDot: _keepDot, ...rest } = space;
      return {
        removedLast:
          temporary &&
          reason === "undo-promotion" &&
          state.spaces.every((other) => other.temporary || other.id === id),
        spaces: settleTakes(
          orderSpaces([
            ...state.spaces.filter((candidate) => candidate.id !== id),
            // A group it took may list in a later owner by now; a temporary Space shows it anyway.
            temporary
              ? {
                  ...rest,
                  temporary,
                  groupIds: [
                    ...new Set([
                      ...(rest.groupIds ?? []),
                      ...(rest.takes ?? []).map((take) => take.groupId),
                    ]),
                  ],
                }
              : rest,
          ]),
        ),
      };
    }),
  // A sync of the held Space's keys keeps its narrowing; a different Space (or none) drops it.
  setSelection: (selection) =>
    set((state) => ({
      selection,
      narrowing: selection?.spaceId === state.narrowing?.spaceId ? state.narrowing : null,
    })),
  placeSpace: (id, beforeId) =>
    set((state) => ({ spaces: placeSpace(state.spaces, id, beforeId) })),
  moveSpace: (id, direction) =>
    set((state) => {
      const spaces = moveSpaceBy(state.spaces, id, direction);
      return spaces === null ? state : { spaces };
    }),
  setSwipeEnabled: (swipeEnabled) => set({ swipeEnabled }),
  setFilter: (filter, value) => set({ [filter]: value }),
  setAutomationsSpaceEnabled: (automationsSpaceEnabled) =>
    set((state) => ({
      automationsSpaceEnabled,
      // Switching the Space off also leaves it, so switching it back on does not reselect it.
      selection:
        !automationsSpaceEnabled && state.selection?.spaceId === AUTOMATIONS_SPACE_ID
          ? null
          : state.selection,
    })),
  addHiddenRule: (rule) => {
    const id = randomUUID();
    set((state) => ({
      hiddenRules: [
        ...state.hiddenRules,
        {
          target: "thread",
          pattern: "",
          caseSensitive: false,
          enabled: true,
          action: "hide",
          ...rule,
          id,
        },
      ],
    }));
    return id;
  },
  updateHiddenRule: (id, patch) =>
    set((state) => ({
      hiddenRules: state.hiddenRules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)),
    })),
  removeHiddenRule: (id) =>
    set((state) => ({ hiddenRules: state.hiddenRules.filter((rule) => rule.id !== id) })),
  setProjectsHidden: (projectKeys, hidden) =>
    set((state) => ({
      hiddenProjectKeys: hiddenKeys(state.hiddenProjectKeys, projectKeys, hidden),
    })),
  setThreadHidden: (threadKey, hidden) =>
    set((state) => ({
      hiddenThreadKeys: hiddenKeys(state.hiddenThreadKeys, [threadKey], hidden),
    })),
  focusedRuleId: null,
  setFocusedRuleId: (focusedRuleId) => set({ focusedRuleId }),
  narrowing: null,
  setNarrowing: (narrowing) => set({ narrowing }),
  setEnvironmentNickname: (environmentId, nickname) =>
    set((state) => {
      const rest = Object.fromEntries(
        Object.entries(state.environmentNicknames).filter(([id]) => id !== environmentId),
      );
      const trimmed = nickname.trim();
      return {
        environmentNicknames: trimmed === "" ? rest : { ...rest, [environmentId]: trimmed },
      };
    }),
});

export const useSidebarSpacesStore = create(refusingFollowedEdits(createStore));

/** What stays this Mac's own beside another Mac's Spaces: the temporary ones and the open one. */
export function ownBeside(snapshot: SpaceSnapshot): SpaceTakeover["own"] {
  const { spaces, selection } = useSidebarSpacesStore.getState();
  const ids = new Set(snapshot.spaces.map((space) => space.id));
  const temporary = spaces.filter((space) => space.temporary);
  // Undoing "is permanent" leaves a temporary Space with the id the other Mac still has.
  const renamed = new Map(
    temporary
      .filter((space) => ids.has(space.id))
      .map((space) => [space.id, `temporary:${randomUUID()}`]),
  );
  const open = selection && (renamed.get(selection.spaceId) ?? selection.spaceId);
  const stays =
    open === AUTOMATIONS_SPACE_ID
      ? snapshot.automationsSpaceEnabled
      : [...snapshot.spaces, ...temporary].some(
          (space) => (renamed.get(space.id) ?? space.id) === open,
        );
  return readBackOwn({
    temporary: temporary.map((space) => ({ ...space, id: renamed.get(space.id) ?? space.id })),
    selection: selection && open && stays ? { ...selection, spaceId: open } : null,
  });
}

/** Takes over another Mac's published Spaces. Temporary Spaces and the view stay this Mac's own. */
export function adoptFollowedSpaces(snapshot: SpaceSnapshot, own = ownBeside(snapshot)) {
  const state = useSidebarSpacesStore.getState();
  const {
    hiddenRules,
    hiddenProjectKeys,
    hiddenThreadKeys,
    automationsSpaceEnabled,
    spaces: permanent,
  } = snapshot;
  const next = {
    spaces: [...permanent, ...own.temporary],
    hiddenRules,
    hiddenProjectKeys,
    hiddenThreadKeys,
    automationsSpaceEnabled,
  };
  const ui = useUiStateStore.getState();
  const held = resolveHeldSelection(state, ui.sidebarProjectScopeKeys)?.space.id;
  if (held !== undefined && own.selection === null) ui.setSidebarProjectScopeKeys([]);
  useSidebarSpacesStore.setState({
    ...next,
    removedLast: permanent.length === 0,
    selection: own.selection,
    narrowing: pruneSpaceNarrowing(state.narrowing, next.spaces),
  });
}

// Set while taking over another window's change, which is stored already. Writing it back between
// the two keys' events would store half of that change.
let adoptingStored = false;
useSidebarSpacesStore.subscribe((state, previous) => {
  if (!adoptingStored) write(state, previous);
});

// Leaving the held Space by any path (Show all projects, a filter change, another window) ends
// its narrowing. Checked on filter writes only: a held Space's sync records the new keys first.
useUiStateStore.subscribe((ui, previous) => {
  if (ui.sidebarProjectScopeKeys === previous.sidebarProjectScopeKeys) return;
  const state = useSidebarSpacesStore.getState();
  const narrowing = retainHeldNarrowing(state, ui.sidebarProjectScopeKeys);
  if (narrowing !== state.narrowing) useSidebarSpacesStore.setState({ narrowing });
});

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  // Another window (a pop-out) changed Spaces.
  window.addEventListener("storage", (event) => {
    if (event.key !== SIDEBAR_SPACES_STORAGE_KEY && event.key !== SPACE_DOTS_STORAGE_KEY) return;
    const next = read();
    adoptingStored = true;
    useSidebarSpacesStore.setState((state) => ({
      ...next,
      narrowing: narrowingAfterStoredChange(state.narrowing, next),
    }));
    adoptingStored = false;
  });
}
