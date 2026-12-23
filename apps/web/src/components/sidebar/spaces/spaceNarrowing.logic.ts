/* oxlint-disable t3code/no-untranslated-copy -- personal English-only customization */
/**
 * Custom (not upstream): inside a held user Space the header dropdown is split. Its "In" rows
 * narrow what the sidebar lists to some of the Space's members without touching the project
 * filter, so the Space stays held; its "Add" rows and the hover × edit the Space's membership.
 * All, Unspaced, Automations and a Custom filter keep upstream's plain project filter.
 */

import {
  ALL_SPACE_ID,
  resolveHeldSelection,
  spaceSelectionKeys,
  type SidebarSpace,
  type SidebarSpacesState,
} from "./sidebarSpaces.logic";

export type SpaceMemberField = "projectKeys" | "groupIds";

/** The members of one Space the sidebar is narrowed to. Device-local and not persisted. */
export interface SpaceNarrowing {
  readonly spaceId: string;
  readonly projectKeys: ReadonlyArray<string>;
  readonly groupIds: ReadonlyArray<string>;
  /**
   * Custom (tkstang/bulk-send): set by Show only, with what it says is shown. Its groups are ones
   * the list showed, which the Space needn't hold by id, and it also works in All and Unspaced.
   */
  readonly shownOnly?: string;
}

type HeldState = Pick<SidebarSpacesState, "spaces" | "selection">;
type NarrowingState = HeldState & { readonly narrowing: SpaceNarrowing | null };

/**
 * The Space whose header dropdown is split: a held Space other than Unspaced. Null for All,
 * Automations (neither is a listed Space), Unspaced (computed, so nothing to edit) and Custom.
 */
export function resolveSplitScopeSpace(
  state: HeldState,
  persistedScopeKeys: ReadonlyArray<string>,
): SidebarSpace | null {
  const held = resolveHeldSelection(state, persistedScopeKeys);
  return held === null || held.space.rest ? null : held.space;
}

function memberCount(narrowing: Pick<SpaceNarrowing, "projectKeys" | "groupIds">): number {
  return narrowing.projectKeys.length + narrowing.groupIds.length;
}

/**
 * The narrowing that applies to a Space: its own, limited to the members it still has. Null when
 * it names another Space or nothing is left, which reads as "All of <Space>".
 */
export function resolveSpaceNarrowing(
  space: SidebarSpace,
  narrowing: SpaceNarrowing | null,
): SpaceNarrowing | null {
  if (narrowing === null || narrowing.spaceId !== space.id) return null;
  if (narrowing.shownOnly !== undefined) return narrowing;
  if (space.rest) return null;
  const projects = new Set(space.projectKeys);
  const groups = new Set(space.groupIds ?? []);
  const resolved = {
    spaceId: space.id,
    projectKeys: narrowing.projectKeys.filter((key) => projects.has(key)),
    groupIds: narrowing.groupIds.filter((id) => groups.has(id)),
  };
  return memberCount(resolved) === 0 ? null : resolved;
}

/**
 * The narrowing after a click on an "In" row: `only` narrows to that member alone (upstream's
 * click), `toggle` adds or removes it (upstream's Shift-click). Removing the last member returns
 * to the whole Space, never to All. A key the Space doesn't hold changes nothing.
 */
export function nextSpaceNarrowing(
  space: SidebarSpace,
  narrowing: SpaceNarrowing | null,
  field: SpaceMemberField,
  key: string,
  mode: "only" | "toggle",
): SpaceNarrowing | null {
  const current = resolveSpaceNarrowing(space, narrowing);
  if (space.rest || !(space[field] ?? []).includes(key)) return current;
  if (mode === "only") {
    return {
      spaceId: space.id,
      projectKeys: field === "projectKeys" ? [key] : [],
      groupIds: field === "groupIds" ? [key] : [],
    };
  }
  const base =
    current === null || current.shownOnly !== undefined
      ? { spaceId: space.id, projectKeys: [], groupIds: [] }
      : current;
  const keys = base[field];
  const next = {
    ...base,
    [field]: keys.includes(key) ? keys.filter((candidate) => candidate !== key) : [...keys, key],
  };
  return memberCount(next) === 0 ? null : next;
}

/**
 * Drop members a Space no longer holds after a membership edit, and the narrowing itself once its
 * Space is gone or nothing is left. Returns the same object when nothing changed.
 */
export function pruneSpaceNarrowing(
  narrowing: SpaceNarrowing | null,
  spaces: ReadonlyArray<SidebarSpace>,
): SpaceNarrowing | null {
  if (narrowing === null || narrowing.spaceId === ALL_SPACE_ID) return narrowing;
  const space = spaces.find((candidate) => candidate.id === narrowing.spaceId);
  const pruned = space === undefined ? null : resolveSpaceNarrowing(space, narrowing);
  return pruned !== null && memberCount(pruned) === memberCount(narrowing) ? narrowing : pruned;
}

/**
 * Keep the narrowing only while the project filter still holds its Space. Once the held selection
 * ends (the filter was cleared or changed by other means), it is dropped so it can't come back.
 */
export function retainHeldNarrowing(
  state: NarrowingState,
  persistedScopeKeys: ReadonlyArray<string>,
): SpaceNarrowing | null {
  if (state.narrowing === null) return null;
  const held = narrowableSpace(state, persistedScopeKeys);
  return held?.space.id === state.narrowing.spaceId ? state.narrowing : null;
}

/**
 * This window's narrowing after another window rewrote the stored Spaces: kept, minus removed
 * members, only while the stored selection still names its Space.
 */
export function narrowingAfterStoredChange(
  narrowing: SpaceNarrowing | null,
  next: HeldState,
): SpaceNarrowing | null {
  if (narrowing === null) return null;
  if ((next.selection?.spaceId ?? ALL_SPACE_ID) !== narrowing.spaceId) return null;
  return pruneSpaceNarrowing(narrowing, next.spaces);
}

const ALL_AS_SPACE: SidebarSpace = { id: ALL_SPACE_ID, name: "All", projectKeys: [] };

/** The Space a narrowing can apply to: the held one, or All. Null for Automations and Custom. */
function narrowableSpace(state: HeldState, persistedScopeKeys: ReadonlyArray<string>) {
  const held = resolveHeldSelection(state, persistedScopeKeys);
  if (held !== null || state.selection !== null || persistedScopeKeys.length > 0) return held;
  return { space: ALL_AS_SPACE, appliedKeys: [] };
}

/** Custom (tkstang/bulk-send): the narrowing that shows only these groups, or null where none can. */
export function narrowToGroups(
  state: HeldState,
  persistedScopeKeys: ReadonlyArray<string>,
  groups: ReadonlyArray<{ readonly id: string; readonly name: string }>,
): SpaceNarrowing | null {
  const held = narrowableSpace(state, persistedScopeKeys);
  if (held === null || groups.length === 0) return null;
  return {
    spaceId: held.space.id,
    projectKeys: [],
    groupIds: groups.map((group) => group.id),
    shownOnly: groupsLabel(groups),
  };
}

export function groupsLabel(groups: ReadonlyArray<{ readonly name: string }>): string {
  return groups.length === 1 ? groups[0]!.name : `${groups.length} groups`;
}

/** The groups of loaded, unarchived threads, by name, for the dropdown's group rows. */
export function threadGroupChoices(
  threads: ReadonlyArray<{
    readonly group?: { readonly id: string; readonly name: string } | null | undefined;
    readonly archivedAt: string | null;
  }>,
): SpaceScopeChoice[] {
  const names = new Map<string, string>();
  for (const thread of threads) {
    if (thread.group && thread.archivedAt === null) names.set(thread.group.id, thread.group.name);
  }
  return [...names]
    .map(([key, label]) => ({ key, label }))
    .toSorted((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}

/** The Space limited to its narrowed members, which the sidebar lists in its place. */
export function narrowedSpace(space: SidebarSpace, narrowing: SpaceNarrowing): SidebarSpace {
  // Narrowing names projects and groups only, so a narrowed Space lists no single threads.
  // Unspaced is computed without the groups others hold, so narrowed to some it lists as itself no more.
  const { groupIds: _groupIds, threadKeys: _threadKeys, rest: _rest, ...kept } = space;
  return {
    ...kept,
    projectKeys: [...narrowing.projectKeys],
    ...(narrowing.groupIds.length > 0 ? { groupIds: [...narrowing.groupIds] } : {}),
  };
}

/**
 * The held Space as the sidebar lists it: narrowed to its narrowed members, with the scope keys
 * those select (a placeholder when only groups are left, as for a Space with no projects).
 * Null when no Space is held.
 */
export function resolveListedHeldSpace(
  state: NarrowingState,
  persistedScopeKeys: ReadonlyArray<string>,
): {
  readonly space: SidebarSpace;
  readonly appliedKeys: ReadonlyArray<string>;
  readonly narrowing: SpaceNarrowing | null;
} | null {
  const held = narrowableSpace(state, persistedScopeKeys);
  if (held === null) return null;
  const narrowing = resolveSpaceNarrowing(held.space, state.narrowing);
  // All is held by nothing until Show only narrows it.
  if (narrowing === null) return held.space === ALL_AS_SPACE ? null : { ...held, narrowing: null };
  const space = narrowedSpace(held.space, narrowing);
  // A listed Space's keys don't depend on what has loaded, so no pickable keys are needed.
  return { space, appliedKeys: spaceSelectionKeys(space, state.spaces, []), narrowing };
}

/**
 * The project filter keys the sidebar resolves its scope from: the narrowed Space's while one is
 * narrowed, else the stored keys themselves. The stored filter is never rewritten for narrowing.
 */
export function resolveListedScopeKeys(
  state: NarrowingState,
  persistedScopeKeys: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const listed = resolveListedHeldSpace(state, persistedScopeKeys);
  return listed?.narrowing ? listed.appliedKeys : persistedScopeKeys;
}

export const SPACE_SCOPE_ALL_ITEM = "space:all";

export type SpaceScopeSection = "in" | "add";

export interface SpaceScopeItem {
  readonly section: SpaceScopeSection;
  readonly field: SpaceMemberField;
  readonly key: string;
}

/** Item values for the split dropdown. A project key may itself contain colons. */
export function spaceScopeItemValue(item: SpaceScopeItem): string {
  return `${item.section}:${item.field === "projectKeys" ? "project" : "group"}:${item.key}`;
}

export function parseSpaceScopeItemValue(value: string): SpaceScopeItem | null {
  const match = /^(in|add):(project|group):(.+)$/s.exec(value);
  if (match === null) return null;
  return {
    section: match[1] as SpaceScopeSection,
    field: match[2] === "project" ? "projectKeys" : "groupIds",
    key: match[3]!,
  };
}

export interface SpaceScopeChoice {
  readonly key: string;
  readonly label: string;
}

export interface SpaceScopeMenuModel {
  /** "All of <Space>": hidden while searching, like upstream's "All projects". */
  readonly showAll: boolean;
  readonly inItems: ReadonlyArray<string>;
  readonly addItems: ReadonlyArray<string>;
  readonly labelOf: (value: string) => string;
}

/**
 * The split dropdown's rows. "In" lists the Space's projects (in the picker's order, then any not
 * loaded) and groups; "Add" lists the other pickable projects and the groups of loaded threads.
 * An unlabeled member reads `Unavailable · <key>`; `hideUnavailable` omits it (a filtered-out
 * environment's member is unlabeled too and must not offer its ×). Search filters both.
 */
export function buildSpaceScopeMenu(input: {
  readonly space: SidebarSpace;
  /** Pickable projects, in the picker's order. */
  readonly projects: ReadonlyArray<SpaceScopeChoice>;
  /** Groups of loaded, unarchived threads. */
  readonly groups: ReadonlyArray<SpaceScopeChoice>;
  readonly query: string;
  readonly matches?: (label: string, query: string) => boolean;
  readonly hideUnavailable?: boolean;
}): SpaceScopeMenuModel {
  const query = input.query.trim();
  const matches =
    input.matches ??
    ((label: string, text: string) => label.toLowerCase().includes(text.toLowerCase()));
  const labels = new Map<string, string>();
  const item = (section: SpaceScopeSection, field: SpaceMemberField, choice: SpaceScopeChoice) => {
    const value = spaceScopeItemValue({ section, field, key: choice.key });
    labels.set(value, choice.label);
    return { value, label: choice.label };
  };
  const unavailable = (key: string): SpaceScopeChoice => ({ key, label: `Unavailable · ${key}` });
  const byLabel = (a: SpaceScopeChoice, b: SpaceScopeChoice) => a.label.localeCompare(b.label);

  const memberProjects = new Set(input.space.projectKeys);
  const memberGroups = new Set(input.space.groupIds ?? []);
  const projectByKey = new Map(input.projects.map((choice) => [choice.key, choice]));
  const groupById = new Map(input.groups.map((choice) => [choice.key, choice]));

  const inRows = [
    ...input.projects
      .filter((choice) => memberProjects.has(choice.key))
      .map((choice) => item("in", "projectKeys", choice)),
    ...(input.hideUnavailable ? [] : input.space.projectKeys)
      .filter((key) => !projectByKey.has(key))
      .map((key) => item("in", "projectKeys", unavailable(key))),
    ...[...memberGroups]
      .flatMap((id) => {
        const choice = groupById.get(id);
        if (choice) return [choice];
        return input.hideUnavailable ? [] : [unavailable(id)];
      })
      .toSorted(byLabel)
      .map((choice) => item("in", "groupIds", choice)),
  ];
  const addRows = [
    ...input.projects
      .filter((choice) => !memberProjects.has(choice.key))
      .map((choice) => item("add", "projectKeys", choice)),
    ...input.groups
      .filter((choice) => !memberGroups.has(choice.key))
      .toSorted(byLabel)
      .map((choice) => item("add", "groupIds", choice)),
  ];
  const visible = (rows: ReadonlyArray<{ value: string; label: string }>) =>
    rows.filter((row) => query === "" || matches(row.label, query)).map((row) => row.value);
  return {
    showAll: query === "",
    inItems: visible(inRows),
    addItems: visible(addRows),
    labelOf: (value) => labels.get(value) ?? value,
  };
}
