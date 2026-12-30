import { expect, it } from "vite-plus/test";
import { activeSpaceSnoozes, mergeNeedSnoozes, parseNeedSnoozes } from "./needSnoozes.ts";
import { heldNeeds } from "./sidebarSpaces.logic.ts";

it("preserves unfamiliar choices and resolves simultaneous edits in either order", () => {
  const future = { at: 4, by: "other", choice: { awake: true } };
  const a = parseNeedSnoozes({
    version: 1,
    entries: { "space:a": { at: 2, by: "a", choice: 20 }, "future:e:x": future },
  })!;
  const b = parseNeedSnoozes({
    version: 1,
    entries: { "space:a": { at: 2, by: "b", choice: null } },
  })!;
  const merged = mergeNeedSnoozes(a, b);
  expect(merged).toEqual(mergeNeedSnoozes(b, a));
  expect(merged.entries).toEqual({
    "space:a": { at: 2, by: "b", choice: null },
    "future:e:x": future,
  });
});

it("holds new members only outside every owning Space, ignoring temporary views and expiring offline", () => {
  const spaces = [
    { id: "a", name: "Garden", projectKeys: ["plants"] },
    { id: "b", name: "Orders", projectKeys: [], groupIds: ["orders"] },
    { id: "r", name: "Rest", projectKeys: [], rest: true },
    { id: "t", name: "Today", projectKeys: ["plants"], temporary: true },
  ];
  const row = { environmentId: "e", projectId: "p" };
  const other = { environmentId: "e", projectId: "q" };
  const groups = [
    { projectKey: "plants", memberProjectRefs: [row] },
    { projectKey: "pots", memberProjectRefs: [other] },
  ];
  const active = (now: number) =>
    activeSpaceSnoozes(
      {
        version: 1,
        entries: {
          "space:a": { at: 1, by: "one", choice: 10 },
          "space:r": { at: 1, by: "one", choice: 15 },
        },
      },
      now,
    );
  const outside = heldNeeds(spaces, groups, active(2))!;
  expect(outside(row)).toBe(true);
  const afterWake = (at: number) =>
    heldNeeds(spaces, groups, active(2), undefined, (t) => (t.projectId === "p" ? 3 : undefined), {
      "space:a": { at },
    })!;
  expect(afterWake(1)(row)).toBe(false);
  expect(afterWake(1)(other)).toBe(true);
  expect(afterWake(4)(row)).toBe(true);
  expect(outside({ ...row, group: { id: "orders" } })).toBe(false);
  expect(outside(other)).toBe(true);
  expect(heldNeeds(spaces, groups, active(2), "a")!(row)).toBe(false);
  expect(heldNeeds(spaces, groups, active(2), "t")!(row)).toBe(true);
  expect(heldNeeds(spaces, groups, active(10))!(row)).toBe(false);
  expect(heldNeeds(spaces, groups, active(15))).toBeNull();
});
