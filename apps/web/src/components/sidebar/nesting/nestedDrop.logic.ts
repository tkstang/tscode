import type { resolveSidebarDropTarget } from "../../Sidebar.logic";

type SidebarDropTarget = NonNullable<ReturnType<typeof resolveSidebarDropTarget>>;

// Custom (tkstang/thread-nesting): what nested rows change about a drop. They are no items of the
// sortable list, so its planner does not see them, but they still hold places in their group.

/** `order` with the rows nested under a thread that left its place put back at that place. */
export function withRowsLeftBehind(
  order: readonly string[],
  input: {
    /** The section's rows before the drag. */
    readonly rowKeys: readonly string[];
    readonly movedKey: string;
    readonly nested: readonly string[];
  },
): string[] {
  const previous = input.rowKeys[input.rowKeys.indexOf(input.movedKey) - 1];
  const at = previous === undefined ? 0 : order.indexOf(previous) + 1;
  return [...order.slice(0, at), ...input.nested, ...order.slice(at)];
}

/**
 * A group sits at its first row. When that row leaves and only rows nested under it are left, the
 * first of those takes its place, as the next member does without nesting.
 */
export function withNestedHeir(
  target: SidebarDropTarget,
  input: {
    readonly movedKey: string;
    readonly section: string;
    readonly group: string | null;
    readonly rowKeys: readonly string[];
    readonly nested: readonly string[];
    readonly groupOf: (key: string) => string | null;
  },
): SidebarDropTarget {
  const { group, movedKey, rowKeys } = input;
  const heir = input.nested[0];
  if (
    heir === undefined ||
    target.heir !== undefined ||
    group === null ||
    target.group === group ||
    target.section !== input.section ||
    rowKeys.some((key) => key !== movedKey && input.groupOf(key) === group)
  ) {
    return target;
  }
  const order = (keys: readonly string[]) =>
    withRowsLeftBehind(keys, { rowKeys, movedKey, nested: [heir] });
  return target.section === "pinned"
    ? { ...target, heir, pinnedOrder: order(target.pinnedOrder) }
    : { ...target, heir, activeOrder: order(target.activeOrder) };
}

/**
 * Planning keys for a drop into a group. A listed row can stand in for a group whose first place
 * belongs to a row that is nested or away. That key places the group, not the row: a drop below
 * the row must sort after the row's own key.
 */
export function keysInsideGroup(
  keysById: ReadonlyMap<string, string | null | undefined>,
  ownKeys: ReadonlyMap<string, string | null | undefined>,
  above: readonly string[] | undefined,
): ReadonlyMap<string, string | null | undefined> {
  return above === undefined || above.length === 0
    ? keysById
    : new Map([...keysById, ...above.map((key) => [key, ownKeys.get(key)] as const)]);
}
