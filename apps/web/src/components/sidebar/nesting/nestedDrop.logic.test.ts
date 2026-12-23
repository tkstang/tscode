import { describe, expect, it } from "vite-plus/test";

import {
  planSidebarThreadDrop,
  resolveSidebarDropTarget,
  type SidebarListItem,
  sidebarListItemId,
} from "../../Sidebar.logic";
import {
  dragKeysWithHeir,
  keysInsideGroup,
  resolveNestedHeir,
  withHeirKey,
  withHeirListed,
  withRowsLeftBehind,
} from "./nestedDrop.logic";

type Section = "pinned" | "active";
interface Row {
  readonly id: string;
  readonly key: string | null;
  readonly group: string | null;
  /** The row that started it. It nests while both are in the same group. */
  readonly by?: string;
}

/** The section as the sidebar lists it: units at their first row, groups before loose rows in Active. */
function sorted(section: Section, rows: readonly Row[]): Row[] {
  const byKey = rows.toSorted((a, b) =>
    a.key === b.key ? 0 : a.key === null ? 1 : b.key === null ? -1 : a.key < b.key ? -1 : 1,
  );
  const units = new Map<string, Row[]>();
  for (const row of byKey) {
    const unit = row.group ?? `loose:${row.id}`;
    units.set(unit, [...(units.get(unit) ?? []), row]);
  }
  const lists = [...units.values()];
  return section === "pinned"
    ? lists.flat()
    : [
        ...lists.filter(([first]) => first!.group !== null),
        ...lists.filter(([first]) => first!.group === null),
      ].flat();
}

/** The groups and loose rows in order, but for the moved row and the loose ones not `shown`. */
const unitsBeside = (list: readonly Row[], movedKey: string, shown: readonly string[]) => [
  ...new Set(
    list
      .filter((row) => row.id !== movedKey && (row.group !== null || shown.includes(row.id)))
      .map((row) => row.group ?? row.id),
  ),
];

const isNested = (rows: readonly Row[], row: Row) =>
  rows.some((other) => other.id === row.by && other.group === row.group);

function listItems(section: Section, top: readonly Row[]): SidebarListItem[] {
  const listed = top.flatMap((row, index): SidebarListItem[] => {
    const group = row.group === null ? {} : { group: row.group };
    const item: SidebarListItem = { kind: "thread", key: row.id, section, ...group };
    return row.group !== null && row.group !== top[index - 1]?.group
      ? [{ kind: "group", key: `heading:${row.group}`, group: row.group, section }, item]
      : [item];
  });
  const divider: SidebarListItem = { kind: "marker", marker: "pinned-divider" };
  return section === "pinned"
    ? [{ kind: "marker", marker: "pinned-header" }, ...listed, divider]
    : [{ kind: "marker", marker: "pinned-header" }, divider, ...listed];
}

/** One drop, planned as `planDrop` in Sidebar.tsx does. Null when the drop is refused. */
function drop(section: Section, unsorted: readonly Row[], movedKey: string, over: string) {
  const rows = sorted(section, unsorted);
  const top = rows.filter((row) => !isNested(rows, row));
  const items = listItems(section, top);
  const rowKeys = top.map((row) => row.id);
  const nested = rows
    .filter((row) => row.by === movedKey && isNested(rows, row))
    .map((row) => row.id);
  const heir = resolveNestedHeir(items, movedKey, nested);
  const target = resolveSidebarDropTarget(withHeirListed(items, movedKey, heir), movedKey, over);
  if (target === null || target.section !== section) return null;
  const ownKeys = new Map(rows.map((row) => [row.id, row.key]));
  const places = rows.map((row) => ({ id: row.id, group: row.group ? { id: row.group } : null }));
  const keys = dragKeysWithHeir(
    {
      places,
      listed: new Set(places.filter((place) => rowKeys.includes(place.id))),
      baseKeys: ownKeys,
      idOf: (row) => row.id,
      movedId: movedKey,
    },
    heir,
  );
  const { heir: _heir, ...withoutHeir } = target;
  const planned = keysInsideGroup(keys.keysById, ownKeys, target.above);
  const order = withHeirKey(rowKeys, movedKey, heir);
  const plan = planSidebarThreadDrop({
    activeKey: movedKey,
    activeSection: section,
    target: keys.anchorAway ? withoutHeir : target,
    pinnedOrder: section === "pinned" ? order : [],
    pinnedKeysById: section === "pinned" ? planned : new Map(),
    activeOrder: section === "active" ? order : [],
    activeKeysById: section === "active" ? planned : new Map(),
    reorderableKeys: new Set(rows.map((row) => row.id)),
  });
  if (!("assignments" in plan)) return null;
  const written = new Map(plan.assignments.map(({ id, orderKey }) => [id, orderKey]));
  const after = sorted(
    section,
    rows.map((row) => ({
      ...row,
      key: written.get(row.id) ?? row.key,
      group: row.id === movedKey ? target.group : row.group,
    })),
  );
  return {
    written,
    target,
    /** What the list shows once the server has the keys, nested rows aside. */
    confirmed: after.filter((row) => !isNested(after, row)).map((row) => row.id),
    unitsBefore: unitsBeside(rows, movedKey, rowKeys),
    unitsAfter: unitsBeside(after, movedKey, rowKeys),
    planned: section === "pinned" ? target.pinnedOrder : target.activeOrder,
  };
}

const row = (id: string, key: string | null, group: string | null = null, by?: string): Row => ({
  id,
  key,
  group,
  ...(by === undefined ? {} : { by }),
});

describe("a drop beside nested rows", () => {
  it("keeps a group in place when its only listed row goes, also onto the next group's heading", () => {
    const active = [
      row("starter", "zg", "g"),
      row("nested", "zj", "g", "starter"),
      row("h1", "zm", "h"),
      row("loose", "zr"),
    ];
    for (const over of ["loose", "heading:h", "h1"]) {
      const result = drop("active", active, "starter", over)!;
      expect(result.written.get("nested"), over).toBe("zg");
      expect(result.confirmed[0], over).toBe("nested");
    }
    // A nested row that sorts first already holds the place, and keeps its key.
    const leading = active.map((entry) =>
      entry.id === "nested" ? { ...entry, key: "zc" } : entry,
    );
    const result = drop("active", leading, "starter", "heading:h")!;
    expect(result.written.has("nested")).toBe(false);
    expect(result.confirmed[0]).toBe("nested");
    // In Pinned the key also pins it, so the group stays pinned.
    const pinned = [row("a", "zc"), row("starter", "zg", "g"), row("nested", null, "g", "starter")];
    expect(drop("pinned", [...pinned, row("b", "zm")], "starter", "b")?.written.get("nested")).toBe(
      "zg",
    );
  });

  it("sorts a row dropped below a starter after it, also when a nested row leads the group", () => {
    const rows = [
      row("nested", "zc", "g", "starter"),
      row("starter", "zk", "g"),
      row("next", "zr", "g"),
      row("moved", "zt", "g"),
    ];
    expect(drop("active", rows, "moved", "next")?.confirmed).toEqual(["starter", "moved", "next"]);
    expect(drop("active", rows, "starter", "next")?.confirmed).toEqual([
      "next",
      "starter",
      "moved",
    ]);
  });

  it("shows what was dropped once the server has it, over many lists", () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    let checked = 0;
    for (let run = 0; run < 3000; run++) {
      const section = random(2) === 0 ? "pinned" : "active";
      const rows: Row[] = [];
      for (let index = 0; index < 3 + random(6); index++) {
        const group = [null, "g", "h", "k"][random(4)]!;
        const peers = rows.filter((other) => other.group === group && other.by === undefined);
        const starter = random(2) === 0 ? peers[random(peers.length || 1)] : undefined;
        const key = `z${"cdefghijklmnopqrstuvwx"[random(22)]!}${"cgkosv"[random(6)]!}`;
        if (rows.some((other) => other.key === key)) continue;
        rows.push(row(`t${index}`, key, group, starter?.id));
      }
      const listed = sorted(section, rows);
      const top = listed.filter((entry) => !isNested(listed, entry));
      const moved = top[random(top.length)]!;
      for (const item of listItems(section, top)) {
        if (item.kind === "marker") continue;
        const result = drop(section, rows, moved.id, sidebarListItemId(item));
        if (result === null) continue;
        checked += 1;
        const planned = new Set(result.planned);
        const label = JSON.stringify({
          section,
          rows,
          moved: moved.id,
          over: sidebarListItemId(item),
        });
        expect(
          result.confirmed.filter((key) => planned.has(key)),
          label,
        ).toEqual(result.planned);
        // Nothing else moves: every other group and loose row keeps its place.
        expect(result.unitsAfter, label).toEqual(result.unitsBefore);
      }
    }
    expect(checked).toBeGreaterThan(2000);
  });
});

it("holds the rows a thread leaves behind where they will sort", () => {
  const input = {
    rowKeys: ["starter", "other", "loose"],
    movedKey: "starter",
    nested: ["nested"],
    placeKeys: ["starter", "other", "nested", "loose"],
    groupOf: (key: string) => (key === "loose" ? null : "g"),
  };
  // `other` takes the starter's key, so the nested row stays below it.
  expect(withRowsLeftBehind(["other", "starter", "loose"], { ...input, heir: "other" })).toEqual([
    "other",
    "nested",
    "starter",
    "loose",
  ]);
  expect(
    withRowsLeftBehind(["starter", "loose"], {
      ...input,
      rowKeys: ["starter", "loose"],
      heir: "nested",
    }),
  ).toEqual(["nested", "starter", "loose"]);
});
