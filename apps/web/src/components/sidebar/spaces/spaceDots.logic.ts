/**
 * Custom (tkstang/space-dots): what a Space looks like, temporary Spaces, the groups a permanent
 * Space took, and which dots show. See fork/features/space-dots.md.
 */
import { settleTakes, withoutSpace } from "@tscode/shared/mobile-spaces/spaceMembership";
import { ProjectIconOverride } from "@t3tools/contracts/project";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  sanitizeSidebarSpacesState,
  type GroupTake,
  type SidebarSpace,
} from "./sidebarSpaces.logic";

export { settleTakes, withoutSpace };

export const SPACE_ICONS = ["🏡", "💼", "⚡", "🔌", "🧪", "📚", "🎬", "💪"] as const;
export const SPACE_COLORS = [
  { name: "Purple", value: "#8b7cf6" },
  { name: "Blue", value: "#4c8dff" },
  { name: "Teal", value: "#34b3a0" },
  { name: "Sky", value: "#5bb0d8" },
  { name: "Yellow", value: "#d4a017" },
  { name: "Orange", value: "#f0883e" },
  { name: "Pink", value: "#e0569b" },
] as const;

/** All, Automations and Unspaced, until Unspaced is given a color of its own. */
export const NEUTRAL_SPACE_COLOR = "#8d95a3";

/** Gives each Space without a color the least used one, so new ones tell apart. */
export function withSpaceColors(spaces: ReadonlyArray<SidebarSpace>): ReadonlyArray<SidebarSpace> {
  const uses = new Map<string, number>(SPACE_COLORS.map(({ value }) => [value, 0]));
  const use = (color: string) => uses.set(color, (uses.get(color) ?? 0) + 1);
  for (const { color } of spaces) if (color !== undefined) use(color);
  return spaces.map((space) => {
    if (space.color !== undefined || space.rest) return space;
    const [color] = [...uses].reduce((least, entry) => (entry[1] < least[1] ? entry : least));
    use(color);
    return { ...space, color };
  });
}

export interface SpaceDotSettings {
  /** The open Space's dot: its icon or color, or a plain larger dot. */
  readonly openDot: "icon" | "plain";
  /** Temporary Spaces: a dot while open or waiting on the user, or always. */
  readonly temporaryDots: "needed" | "always";
}

export const DEFAULT_SPACE_DOT_SETTINGS: SpaceDotSettings = {
  openDot: "icon",
  temporaryDots: "needed",
};

/** The dots shown, in order. Swipes and Ctrl+Alt keys follow the same two lists, joined. */
export function resolveShownDots(input: {
  readonly spaces: ReadonlyArray<SidebarSpace>;
  readonly automations: boolean;
  readonly activeId: string | null;
  readonly needsInput: ReadonlyMap<string, number>;
  readonly temporaryDots: SpaceDotSettings["temporaryDots"];
}): { readonly permanent: readonly string[]; readonly temporary: readonly string[] } {
  const temporary = input.spaces.filter(
    (space) =>
      space.temporary &&
      (input.temporaryDots === "always" ||
        space.keepDot ||
        space.id === input.activeId ||
        (input.needsInput.get(space.id) ?? 0) > 0),
  );
  return {
    permanent: [
      ALL_SPACE_ID,
      ...input.spaces.filter((space) => !space.temporary).map((space) => space.id),
      ...(input.automations ? [AUTOMATIONS_SPACE_ID] : []),
    ],
    temporary: temporary.map((space) => space.id),
  };
}

/** Spaces with one swapped a place left or right, or null at the end of its own kind. */
export function moveSpaceBy(
  spaces: ReadonlyArray<SidebarSpace>,
  id: string,
  direction: -1 | 1,
): SidebarSpace[] | null {
  const index = spaces.findIndex((space) => space.id === id);
  const space = spaces[index];
  const other = spaces[index + direction];
  if (!space || !other || !!space.temporary !== !!other.temporary) return null;
  const next = [...spaces];
  next[index] = other;
  next[index + direction] = space;
  return next;
}

/** Spaces with one placed before another of its own kind, or last of its kind for null. */
export function placeSpace(
  spaces: ReadonlyArray<SidebarSpace>,
  id: string,
  beforeId: string | null,
): ReadonlyArray<SidebarSpace> {
  const space = spaces.find((candidate) => candidate.id === id);
  const before = spaces.find((candidate) => candidate.id === beforeId);
  if (!space || space === before || (before && !before.temporary !== !space.temporary)) {
    return spaces;
  }
  const others = spaces.filter((candidate) => candidate !== space);
  const index = before ? others.indexOf(before) : others.length;
  return orderSpaces([...others.slice(0, index), space, ...others.slice(index)]);
}

/** Permanent Spaces first, then temporary ones: the order of the list and of the dots. */
export function orderSpaces(spaces: ReadonlyArray<SidebarSpace>): SidebarSpace[] {
  return [
    ...spaces.filter((space) => !space.temporary),
    ...spaces.filter((space) => space.temporary),
  ];
}

export type TakenGroup = Pick<GroupTake, "groupId" | "projectRefs">;

/**
 * Move groups into a permanent Space. The Spaces that list the group itself stop doing so and are
 * remembered; a Space that lists its project leaves it out through `spaceMembership`.
 */
export function takeGroups(
  spaces: ReadonlyArray<SidebarSpace>,
  ownerId: string,
  groups: ReadonlyArray<TakenGroup>,
): ReadonlyArray<SidebarSpace> {
  const owner = spaces.find((space) => space.id === ownerId);
  if (!owner || owner.rest || owner.temporary || groups.length === 0) return spaces;
  const ids = new Set(groups.map((group) => group.groupId));
  const loses = (space: SidebarSpace) => space.id !== ownerId && !space.temporary;
  const takes = groups.map(({ groupId, projectRefs }): GroupTake => {
    const had =
      owner.groupIds?.includes(groupId) && owner.takes?.find((t) => t.groupId === groupId);
    const from = spaces
      .filter((space) => loses(space) && space.groupIds?.includes(groupId))
      .map((space) => space.id);
    return { groupId, projectRefs, from: [...new Set([...(had ? had.from : []), ...from])] };
  });
  const moved = spaces.map((space) => {
    if (space.id === ownerId) {
      return {
        ...space,
        groupIds: [...new Set([...(space.groupIds ?? []), ...ids])],
        takes: [...(space.takes ?? []).filter((take) => !ids.has(take.groupId)), ...takes],
      };
    }
    if (!loses(space) || !space.groupIds?.some((id) => ids.has(id))) return space;
    return { ...space, groupIds: space.groupIds.filter((id) => !ids.has(id)) };
  });
  // Settled as a restart would. Otherwise what is stored and what it reads back differ from then on.
  return settleTakes(moved);
}

export interface StoredSpaceDots extends SpaceDotSettings {
  /** What each permanent Space's own record can't hold, by Space id. */
  readonly spaces: Readonly<Record<string, Pick<SidebarSpace, "icon" | "color" | "takes">>>;
  /**
   * Temporary Spaces are stored whole here, not with the others: a build that doesn't know them
   * would list them as permanent Spaces that claim their groups.
   */
  readonly temporary: ReadonlyArray<SidebarSpace>;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((entry) => typeof entry === "string" && entry !== ""))]
    : [];

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const decodeIcon = Schema.decodeUnknownOption(ProjectIconOverride);

function decodeLook(value: Record<string, unknown>): Pick<SidebarSpace, "icon" | "color"> {
  const { color } = value;
  // The first build stored an emoji by itself.
  const icon = Option.getOrUndefined(
    decodeIcon(typeof value.icon === "string" ? { kind: "emoji", emoji: value.icon } : value.icon),
  );
  return {
    ...(icon === undefined ? {} : { icon }),
    ...(typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {}),
  };
}

function decodeTakes(value: unknown): GroupTake[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap((entry): GroupTake[] => {
    const { groupId, from, projectRefs } = record(entry);
    if (typeof groupId !== "string" || groupId === "" || seen.has(groupId)) return [];
    seen.add(groupId);
    return [{ groupId, from: strings(from), projectRefs: strings(projectRefs) }];
  });
}

/** Read stored dots leniently: a bad entry drops alone. */
export function decodeSpaceDots(value: unknown): StoredSpaceDots {
  const raw = record(value);
  const spaces = Object.entries(record(raw.spaces)).map(([id, entry]) => {
    const takes = decodeTakes(record(entry).takes);
    return [id, { ...decodeLook(record(entry)), ...(takes.length > 0 ? { takes } : {}) }] as const;
  });
  // The same rules as any stored Space, then what only a temporary one has.
  const listed = sanitizeSidebarSpacesState({ spaces: raw.temporary }).spaces;
  const rawTemporary = Array.isArray(raw.temporary) ? raw.temporary.map(record) : [];
  return {
    spaces: Object.fromEntries(spaces),
    temporary: listed
      .filter((space) => !space.rest)
      .map((space) => {
        const entry = rawTemporary.find(
          (other) => typeof other.id === "string" && other.id.trim() === space.id,
        )!;
        return {
          ...space,
          ...decodeLook(entry),
          temporary: true,
          ...(entry.keepDot === true ? { keepDot: true } : {}),
        };
      }),
    openDot: raw.openDot === "plain" ? "plain" : "icon",
    temporaryDots: raw.temporaryDots === "always" ? "always" : "needed",
  };
}

/** Temporary Spaces and the open one, as a restart reads them back. */
export function readBackOwn(own: { readonly temporary: unknown; readonly selection: unknown }) {
  const { temporary } = decodeSpaceDots({ temporary: own.temporary });
  const open = record(own.selection).spaceId;
  const { selection } = sanitizeSidebarSpacesState(
    { selection: own.selection },
    typeof open === "string" ? [open] : [],
  );
  return { temporary, selection };
}

/**
 * The Spaces from both stored keys. An older build edits only the first: a Space it removed gives
 * its groups back here, and one it left alone keeps its look and its groups.
 */
export function joinStoredSpaces(
  permanent: ReadonlyArray<SidebarSpace>,
  dots: Pick<StoredSpaceDots, "spaces" | "temporary">,
): ReadonlyArray<SidebarSpace> {
  const ids = new Set(permanent.map((space) => space.id));
  let spaces: ReadonlyArray<SidebarSpace> = [
    ...permanent.map((space) => ({ ...space, ...dots.spaces[space.id] })),
    ...dots.temporary.filter((space) => !ids.has(space.id)),
  ];
  for (const [id, { takes }] of Object.entries(dots.spaces)) {
    if (!ids.has(id) && takes) spaces = withoutSpace(spaces, id, takes);
  }
  // A Space gone without a take of its own is owed nothing, even if its id is used again.
  const known = new Set(spaces.map((space) => space.id));
  spaces = withSpaceColors(spaces);
  return settleTakes(
    spaces.map((space) =>
      space.takes
        ? {
            ...space,
            takes: space.takes.map((take) => ({
              ...take,
              from: take.from.filter((id) => known.has(id)),
            })),
          }
        : space,
    ),
  );
}

/** What each stored key holds. The first keeps the shape older builds read and write. */
export function splitStoredSpaces(spaces: ReadonlyArray<SidebarSpace>): {
  readonly permanent: ReadonlyArray<SidebarSpace>;
  readonly dots: Pick<StoredSpaceDots, "spaces" | "temporary">;
} {
  const looks: Record<string, Pick<SidebarSpace, "icon" | "color" | "takes">> = {};
  const permanent: SidebarSpace[] = [];
  for (const space of spaces) {
    if (space.temporary) continue;
    const { icon, color, takes, temporary: _temporary, keepDot: _keepDot, ...stored } = space;
    permanent.push(stored);
    const look = {
      ...(icon === undefined ? {} : { icon }),
      ...(color === undefined ? {} : { color }),
      ...(takes?.length ? { takes } : {}),
    };
    if (Object.keys(look).length > 0) looks[space.id] = look;
  }
  return { permanent, dots: { spaces: looks, temporary: spaces.filter((s) => s.temporary) } };
}
