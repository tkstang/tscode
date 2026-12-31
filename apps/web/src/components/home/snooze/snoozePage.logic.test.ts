import type { SnoozePreview } from "@tscode/shared/mobile-spaces/bulkSnooze";
import type { SnoozeNode } from "@tscode/shared/mobile-spaces/snoozeView.logic";
import { expect, it } from "vite-plus/test";

import { canApply, cell, previewText, snoozedRows, visibleRows } from "./snoozePage.logic";

const awake = { total: 1, quiet: 0, until: null, by: null };
const held = { total: 1, quiet: 1, until: 100, by: "own" } as const;
const thread: SnoozeNode = {
  key: "north/fern",
  name: "Fern",
  kind: "thread",
  scope: { kind: "threads", ids: new Set(["desk:fern"]) },
  threadKey: "desk:fern",
  waits: "approval",
  needs: held,
  threads: awake,
  alsoIn: ["south"],
  outside: 0,
  hidden: 0,
  children: [],
};
const north: SnoozeNode = {
  ...thread,
  key: "north",
  name: "North",
  kind: "space",
  scope: { kind: "space", id: "north" },
  threadKey: null,
  waits: null,
  needs: awake,
  threads: null,
  alsoIn: [],
  children: [thread],
};
const preview: SnoozePreview = {
  action: "hold",
  until: "2027-03-19T09:00:00.000Z",
  threads: 1,
  requests: 1,
  approvals: 1,
  kept: 1,
  skipped: [],
  unread: 0,
  stillShown: [],
  refusal: null,
  run: async () => undefined,
};
const none = new Set<string>();

it("keeps both paths to a held thread, counting it once and folding each copy independently", () => {
  const group: SnoozeNode = {
    ...north,
    key: "north/garden",
    kind: "group",
    scope: { kind: "groups", ids: new Set(["garden"]) },
    name: "Garden",
    needs: { total: 7, quiet: 2, until: 100, by: null },
    outside: 2,
  };
  const spaces = [
    { ...north, children: [group] },
    {
      ...north,
      key: "south",
      name: "South",
      scope: { kind: "space" as const, id: "south" },
      needs: held,
      children: [
        { ...thread, key: "south/fern" },
        {
          ...thread,
          key: "south/moss",
          threadKey: "desk:moss",
          alsoIn: [],
          needs: { ...held, by: "space" as const },
        },
      ],
    },
  ];
  const { count, keys } = snoozedRows(spaces);
  expect(count).toBe(2);
  const rows = visibleRows(spaces, none, none, keys);
  expect(rows.map((r) => r.node.key)).toEqual([
    "north",
    "north/garden",
    "north/fern",
    "south",
    "south/fern",
    "south/moss",
  ]);
  expect(
    visibleRows(spaces, new Set(["north/garden"]), none, keys).map((r) => r.node.key),
  ).not.toContain("north/fern");
  expect(cell(rows[1]!, "needs", () => "Friday")).toEqual({
    label: "2 of 7 · first until Friday",
    action: "hold",
  });
  expect(cell(rows[2]!, "needs", String).action).toBe("release");
  expect(cell(rows[2]!, "threads", String).action).toBeNull();
  expect(cell(rows[3]!, "threads", String).action).toBeNull();
  expect(cell(rows[5]!, "needs", String).label).toContain("With South");
  const release = { ...preview, action: "release" as const, until: null };
  expect(previewText(rows[5]!, release, new Map()).detail).toContain(
    "New requests from these threads",
  );
  expect(previewText(rows[5]!, { ...release, refusal: "" }, new Map()).detail).not.toContain(
    "New requests from these threads",
  );
});

it("limits loose rows after filtering without cutting a group's members", () => {
  const children = Array.from({ length: 12 }, (_, i) => ({
    ...thread,
    key: String(i),
    threadKey: "desk:" + i,
    needs: i === 0 ? awake : held,
  }));
  const group: SnoozeNode = {
    ...north,
    key: "group",
    kind: "group",
    children: children.map((t) => ({ ...t, key: "g/" + t.key })),
  };
  const spaces = [{ ...north, children: [group, ...children] }];
  const { keys } = snoozedRows(spaces);
  const rows = visibleRows(spaces, none, none, keys);
  expect(rows.filter((r) => r.depth === 2)).toHaveLength(11);
  expect(rows.at(-1)).toMatchObject({ node: { key: "10" }, more: { key: "north", count: 1 } });
  expect(visibleRows(spaces, none, new Set(["north"]), keys).at(-1)?.node.key).toBe("11");
});

it("names overlapping threads, approvals and skips including filtered titles", () => {
  const row = { node: { ...north, hidden: 1 }, expanded: true, depth: 0, space: "North" };
  const text = previewText(
    row,
    {
      ...preview,
      unread: 2,
      stillShown: ["Private", "Aster", "Beech", "Cedar", "Dill"].map((title) => ({
        title,
        key: title,
      })),
      skipped: [
        { title: "Private", key: "Private", reason: "offline" },
        { title: "Lilac", key: "lilac", reason: "approval" },
      ],
    },
    new Map(),
  );
  expect(text.detail).toContain("1 approval");
  expect(text.detail).toContain("1 existing end time kept");
  expect(text.detail).toContain("1 hidden by your filters");
  expect(text.detail).toContain("last reply of 2 threads");
  expect(text.detail).toContain("Private, Aster, Beech, and 2 more.");
  expect(text.skips.map((s) => s.text)).toEqual([
    "Private · machine isn’t connected",
    "Lilac · waiting for approval",
  ]);
});

it("refuses a silent refusal and an elapsed choice even before the clock redraws", () => {
  const end = Date.parse(preview.until!);
  expect(canApply(preview, false, end - 1)).toBe(true);
  expect(canApply(preview, false, end)).toBe(false);
  expect(canApply({ ...preview, refusal: "" }, true, end - 1)).toBe(false);
  expect(canApply({ ...preview, refusal: "" }, false, end - 1)).toBe(true);
  expect(canApply({ ...preview, refusal: "", requests: 0, threads: 0 }, false, end - 1)).toBe(
    false,
  );
  expect(canApply({ ...preview, action: "release", until: null }, false, end)).toBe(true);
});
