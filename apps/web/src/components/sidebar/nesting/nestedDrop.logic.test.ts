import { describe, expect, it } from "vite-plus/test";

import {
  dragKeysWithStandIns,
  planSidebarThreadDrop,
  resolveSidebarDropTarget,
  type SidebarListItem,
} from "../../Sidebar.logic";
import { keysInsideGroup, withNestedHeir, withRowsLeftBehind } from "./nestedDrop.logic";

interface Row {
  readonly id: string;
  readonly key: string | null;
  readonly group?: { readonly id: string };
  readonly nestedIn?: string;
}

/** The writes for one drop, as `planDrop` in Sidebar.tsx puts these functions together. */
function drop(section: "pinned" | "active", rows: readonly Row[], movedKey: string, over: string) {
  const top = rows.filter((row) => row.nestedIn === undefined);
  const items: SidebarListItem[] = [{ kind: "marker", marker: "pinned-header" }];
  const list = (listed: readonly Row[], in_: "pinned" | "active") => {
    let heading: string | undefined;
    for (const { id, group } of listed) {
      if (group && group.id !== heading)
        items.push({ kind: "group", key: `heading:${group.id}`, group: group.id, section: in_ });
      heading = group?.id;
      items.push({ kind: "thread", key: id, section: in_, ...(group ? { group: group.id } : {}) });
    }
  };
  if (section === "pinned") list(top, "pinned");
  items.push({ kind: "marker", marker: "pinned-divider" });
  if (section === "active") list(top, "active");
  const ownKeys = new Map(rows.map((row) => [row.id, row.key]));
  const rowKeys = top.map((row) => row.id);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const listed = resolveSidebarDropTarget(items, movedKey, over)!;
  const target = withNestedHeir(listed, {
    movedKey,
    section,
    group: byId.get(movedKey)?.group?.id ?? null,
    rowKeys,
    nested: rows.filter((row) => row.nestedIn === movedKey).map((row) => row.id),
    groupOf: (key) => byId.get(key)?.group?.id ?? null,
  });
  const drag = dragKeysWithStandIns({
    places: rows,
    listed: new Set(top),
    baseKeys: ownKeys,
    idOf: (row) => row.id,
    movedId: movedKey,
  });
  const keys = keysInsideGroup(drag.keysById, ownKeys, target.above);
  const { heir: _heir, ...targetWithoutHeir } = target;
  const plan = planSidebarThreadDrop({
    activeKey: movedKey,
    activeSection: section,
    target: drag.anchorAway ? targetWithoutHeir : target,
    pinnedOrder: section === "pinned" ? rowKeys : [],
    pinnedKeysById: section === "pinned" ? keys : new Map(),
    activeOrder: section === "active" ? rowKeys : [],
    activeKeysById: section === "active" ? keys : new Map(),
    reorderableKeys: new Set(rows.map((row) => row.id)),
  });
  const written = new Map(
    "assignments" in plan ? plan.assignments.map(({ id, orderKey }) => [id, orderKey]) : [],
  );
  return { written, keyOf: (id: string) => written.get(id) ?? ownKeys.get(id) ?? "" };
}

const g = { id: "g" };

describe("a drop beside nested rows", () => {
  it.each(["pinned", "active"] as const)(
    "leaves a group's place in %s to a nested row when its only other row goes",
    (section) => {
      const rows: Row[] = [
        { id: "a", key: "zc" },
        { id: "starter", key: "zg", group: g },
        { id: "nested", key: section === "pinned" ? null : "zh", group: g, nestedIn: "starter" },
        { id: "b", key: "zm" },
      ];
      // Groups list before loose rows in Active, so there the group is first.
      const listed = section === "pinned" ? rows : [rows[1]!, rows[2]!, rows[0]!, rows[3]!];
      const { written, keyOf } = drop(section, listed, "starter", "b");
      expect(written.get("nested")).toBe("zg");
      expect(keyOf("starter") > keyOf("b")).toBe(true);
    },
  );

  it("sorts a row dropped below a starter after the starter, also when a nested row leads the group", () => {
    const rows: Row[] = [
      { id: "nested", key: "zc", group: g, nestedIn: "starter" },
      { id: "starter", key: "zk", group: g },
      { id: "next", key: "zr", group: g },
      { id: "moved", key: "zt", group: g },
    ];
    const { keyOf } = drop("active", rows, "moved", "next");
    expect(keyOf("moved") > "zk" && keyOf("moved") < "zr").toBe(true);
    const down = drop("active", rows, "starter", "next");
    expect(down.keyOf("starter") > "zr").toBe(true);
  });
});

it("puts the rows a thread leaves behind back at its old place", () => {
  const input = { rowKeys: ["a", "p", "b"], movedKey: "p", nested: ["c"] };
  expect(withRowsLeftBehind(["a", "b", "p"], input)).toEqual(["a", "c", "b", "p"]);
  expect(withRowsLeftBehind(["p", "a", "b"], input)).toEqual(["p", "a", "c", "b"]);
});
