// Custom (tkstang/sidebar-icons): the order of the footer's icons and which ones are in More. See
// sidebar-icons.md in the maintainer docs.

/** The default order. A new icon goes in the place it should have for people who never arranged any. */
export const SIDEBAR_ICON_IDS = [
  "home",
  "inbox",
  "automations",
  "captains",
  "metas",
  "superpins",
  "voice",
  "settings",
  "pullRequests",
  "issues",
  "usage",
  "wrapped",
] as const;
export type SidebarIconId = (typeof SIDEBAR_ICON_IDS)[number];

export interface SidebarIconArrangement {
  readonly bar: readonly SidebarIconId[];
  readonly more: readonly SidebarIconId[];
}

/** The line between the bar and More in the settings list. */
export const MORE_DIVIDER = "more-divider";
export type SidebarIconListItem = SidebarIconId | typeof MORE_DIVIDER;

const isIconId = (id: string): id is SidebarIconId =>
  (SIDEBAR_ICON_IDS as readonly string[]).includes(id);

/** Drops unknown and repeated IDs. A missing icon joins the bar after its nearest default neighbour. */
export function readArrangement(saved: {
  readonly bar: readonly string[];
  readonly more: readonly string[];
}): SidebarIconArrangement {
  const bar = [...new Set(saved.bar.filter(isIconId))];
  const more = [...new Set(saved.more.filter(isIconId))].filter((id) => !bar.includes(id));
  for (const [index, id] of SIDEBAR_ICON_IDS.entries()) {
    if (bar.includes(id) || more.includes(id)) continue;
    const before = SIDEBAR_ICON_IDS.slice(0, index).findLast((other) => bar.includes(other));
    bar.splice(before === undefined ? 0 : bar.indexOf(before) + 1, 0, id);
  }
  return { bar, more };
}

export const isDefaultArrangement = ({ bar, more }: SidebarIconArrangement) =>
  more.length === 0 && bar.every((id, index) => id === SIDEBAR_ICON_IDS[index]);

export const arrangementList = ({
  bar,
  more,
}: SidebarIconArrangement): readonly SidebarIconListItem[] => [...bar, MORE_DIVIDER, ...more];

/** Puts `id` where `over` is, as a drop in the settings list does. */
export function moveIcon(
  arrangement: SidebarIconArrangement,
  id: string,
  over: string,
): SidebarIconArrangement {
  const list = [...arrangementList(arrangement)];
  const from = list.findIndex((item) => item === id);
  const to = list.findIndex((item) => item === over);
  if (from === -1 || to === -1 || !isIconId(id)) return arrangement;
  list.splice(from, 1);
  list.splice(to, 0, id);
  const divider = list.indexOf(MORE_DIVIDER);
  return {
    bar: list.slice(0, divider).filter(isIconId),
    more: list.slice(divider + 1).filter(isIconId),
  };
}

/** Moves an icon to the end of More, or back to the end of the bar. */
export function toggleInMore(
  { bar, more }: SidebarIconArrangement,
  id: SidebarIconId,
): SidebarIconArrangement {
  const without = (ids: readonly SidebarIconId[]) => ids.filter((other) => other !== id);
  return bar.includes(id)
    ? { bar: without(bar), more: [...more, id] }
    : { bar: [...bar, id], more: without(more) };
}

/** The most buttons the narrowest sidebar has room for beside a warning and the update button. */
const NARROW_BUTTONS = 8;

/** The icons to draw now. At the narrowest, what doesn't fit moves to the top of More. */
export function placeIcons(
  { bar, more }: SidebarIconArrangement,
  shown: ReadonlySet<SidebarIconId>,
  narrow: boolean,
): SidebarIconArrangement {
  const inBar = bar.filter((id) => shown.has(id));
  const inMore = more.filter((id) => shown.has(id));
  const buttons = inBar.length + (inMore.length > 0 ? 1 : 0);
  if (!narrow || buttons <= NARROW_BUTTONS) return { bar: inBar, more: inMore };
  const kept = NARROW_BUTTONS - 1;
  return { bar: inBar.slice(0, kept), more: [...inBar.slice(kept), ...inMore] };
}
