import { dragKeysWithStandIns, type SidebarListItem } from "../../Sidebar.logic";

// Custom (tkstang/thread-nesting): what nested rows change about a drop. They are no items of the
// sortable list, so its planner does not see them, but they still hold places in their group.

type OrderKeys = ReadonlyMap<string, string | null | undefined>;

/**
 * The nested thread that keeps a group's place while its only listed row is dragged: the first
 * one under that row. Null when the group lists another row, or the row has none under it.
 */
export function resolveNestedHeir(
  items: readonly SidebarListItem[],
  movedKey: string,
  nested: readonly string[],
): string | null {
  const index = items.findIndex((item) => item.kind === "thread" && item.key === movedKey);
  const moved = items[index];
  if (moved?.kind !== "thread" || moved.group === undefined) return null;
  const alone = !items.some(
    (item) =>
      item.kind === "thread" &&
      item.key !== movedKey &&
      item.group === moved.group &&
      item.section === moved.section,
  );
  return alone ? (nested[0] ?? null) : null;
}

/** The list as the planner must see it: the heir is a member of the group, with no row of its own. */
export function withHeirListed(
  items: readonly SidebarListItem[],
  movedKey: string,
  heir: string | null,
): readonly SidebarListItem[] {
  if (heir === null) return items;
  return items.flatMap((item): SidebarListItem[] => {
    if (item.kind !== "thread" || item.key !== movedKey || item.group === undefined) return [item];
    const { section, group } = item;
    return [item, { kind: "thread", key: heir, section, group, hidden: true }];
  });
}

/** `rowKeys` with the heir after the dragged row, to compare with the planner's order. */
export const withHeirKey = (rowKeys: readonly string[], movedKey: string, heir: string | null) =>
  heir === null ? rowKeys : rowKeys.flatMap((key) => (key === movedKey ? [key, heir] : [key]));

/**
 * `dragKeysWithStandIns` with the heir among the listed rows, so it can stand in for its group.
 * Whether a member away holds the group's place is asked without it: when the heir itself sorts
 * before the dragged row it already holds that place, and must not take the dragged row's key.
 */
export function dragKeysWithHeir<
  T extends { readonly group?: { readonly id: string } | null | undefined },
>(
  input: Parameters<typeof dragKeysWithStandIns<T>>[0],
  heir: string | null,
): ReturnType<typeof dragKeysWithStandIns> {
  const drag = dragKeysWithStandIns(input);
  if (heir === null) return drag;
  const row = input.places.filter((place) => input.idOf(place) === heir);
  const { keysById } = dragKeysWithStandIns({
    ...input,
    listed: new Set([...input.listed, ...row]),
  });
  return { keysById, anchorAway: drag.anchorAway };
}

/**
 * Planning keys for a drop into a group. A listed row can stand in for a group whose first place
 * belongs to a row that is nested or away. That key places the group, not the row: a drop below
 * the row must sort after the row's own key, when it has one.
 */
export function keysInsideGroup(
  keysById: OrderKeys,
  ownKeys: OrderKeys,
  above: readonly string[] | undefined,
): OrderKeys {
  const own = (above ?? []).flatMap((key) => {
    const ownKey = ownKeys.get(key);
    return ownKey == null ? [] : [[key, ownKey] as const];
  });
  return own.length === 0 ? keysById : new Map([...keysById, ...own]);
}

/**
 * `order`, which names no nested row, with the rows a thread leaves behind where they will sort
 * once they are on their own: by their place among the rows of their group.
 */
export function withRowsLeftBehind(
  order: readonly string[],
  input: {
    /** The section's rows before the drag. */
    readonly rowKeys: readonly string[];
    readonly movedKey: string;
    readonly nested: readonly string[];
    /** The section in stored order, nested and away rows included. */
    readonly placeKeys: readonly string[];
    readonly groupOf: (key: string) => string | null;
    /** The row that takes the moved one's order key. */
    readonly heir: string | undefined;
  },
): string[] {
  const { groupOf, heir, movedKey, rowKeys } = input;
  const places = new Map(input.placeKeys.map((key, index) => [key, index]));
  const placeOf = (key: string) =>
    places.get(key === heir ? movedKey : key) ?? Number.POSITIVE_INFINITY;
  const result = [...order];
  for (const key of input.nested) {
    const peers = result.filter((other) => other !== movedKey && groupOf(other) === groupOf(key));
    const next = peers.find((other) => placeOf(other) > placeOf(key));
    const last = peers.at(-1);
    const previous = rowKeys[rowKeys.indexOf(movedKey) - 1];
    const at =
      next !== undefined
        ? result.indexOf(next)
        : last !== undefined
          ? result.indexOf(last) + 1
          : previous === undefined
            ? 0
            : result.indexOf(previous) + 1;
    result.splice(at, 0, key);
  }
  return result;
}
