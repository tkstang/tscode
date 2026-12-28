import { describe, expect, it } from "vite-plus/test";

import {
  canPutInside,
  decodeGroupLinks,
  lendToPinned,
  liveGroupLinks,
  nestGroups,
  withGroupLink,
  withKeysInPlace,
  withoutGroupLinkChange,
  withSiblingsReordered,
} from "./groupNesting.logic";

const t = (key: string, group?: string) => ({
  key,
  ...(group ? { group: { id: group, name: group } } : {}),
});
type Row = ReturnType<typeof t>;
const nest = (threads: Row[], away: Row[] = [], elsewhere: string[] = []) =>
  nestGroups({ threads, links: { models: "compute" }, away, elsewhere: new Set(elsewhere) });
const keys = (rows: readonly Row[]) => rows.map((row) => row.key);

describe("group links", () => {
  it("stay two levels deep", () => {
    const links = { models: "compute" };
    expect(canPutInside(links, "compute", "tools")).toBe(false);
    expect(canPutInside(links, "tools", "models")).toBe(false);
    expect(withGroupLink(links, "tools", "compute")).toEqual({
      models: "compute",
      tools: "compute",
    });
    expect(withGroupLink(links, "models", null)).toEqual({});
    // Another window or a damaged save can't make a third level or a circle.
    expect(decodeGroupLinks({ outer: { a: "b", b: "c", c: 3, d: "d" } })).toEqual({ b: "c" });
    expect(decodeGroupLinks({ outer: { a: "b", b: "a" } })).toEqual({});
  });
});

it("a dissolved group no longer keeps its outer one from going inside another", () => {
  const links = { gone: "compute" };
  const live = liveGroupLinks(links, new Set(["compute", "tools"]));
  expect(canPutInside(links, "compute", "tools")).toBe(false);
  expect(canPutInside(live, "compute", "tools")).toBe(true);
  // Should it come back, it lists by itself: never a third level.
  expect(withGroupLink(links, "compute", "tools")).toEqual({ compute: "tools" });
});

it("undoing a link brings back the ones it ended, and leaves later changes alone", () => {
  const before = { models: "compute" };
  const after = withGroupLink(before, "compute", "tools");
  const change = { groupId: "compute", before, after };
  expect(withoutGroupLinkChange(after, change)).toBe(before);
  // Taken out of compute, which has since gone inside tools: models can't go back in there.
  const out = { groupId: "models", before, after: withGroupLink(before, "models", null) };
  const later = withGroupLink(out.after, "compute", "tools");
  expect(withoutGroupLinkChange(later, out)).toBe(later);
});

describe("nestGroups", () => {
  it("lists an inner group right before its outer group's own threads, wherever it was", () => {
    const result = nest([
      t("c1", "compute"),
      t("c2", "compute"),
      t("o1", "other"),
      t("m1", "models"),
      t("x"),
    ]);
    expect(keys(result.threads)).toEqual(["m1", "c1", "c2", "o1", "x"]);
    expect(result.inner.get("compute")?.map(({ id }) => id)).toEqual(["models"]);
    expect(result.emptyOuter.size).toBe(0);
  });

  it("keeps it inside while the outer group's threads are all working", () => {
    const threads = [t("o1", "other"), t("m1", "models"), t("m2", "models")];
    const result = nest(threads, [t("c1", "compute")]);
    expect(keys(result.threads)).toEqual(["o1", "m1", "m2"]);
    expect([...result.emptyOuter].map(([row, group]) => [row.key, group.id])).toEqual([
      ["m1", "compute"],
    ]);
  });

  it("lists it by itself when the outer group isn't there, or lists in another section", () => {
    const threads = [t("m1", "models"), t("x")];
    expect(nest(threads).inner.size).toBe(0);
    expect(nest(threads, [t("c1", "compute")], ["compute"]).inner.size).toBe(0);
    expect(nest(threads).threads).toBe(threads);
  });
});

describe("lendToPinned", () => {
  const [c1, x, y, m1, o1] = [
    t("c1", "compute"),
    t("x"),
    t("y"),
    t("m1", "models"),
    t("o1", "other"),
  ];
  const lend = (pinned: Row[], away: Row[] = [], active = [o1, m1]) => {
    const result = lendToPinned({
      pinned,
      active,
      links: { models: "compute" },
      away,
      places: [x, c1, y],
    });
    return [keys(result.pinned), keys(result.active), keys(result.lent)];
  };

  it("lists a group where its outer one stands, also while that one's threads are away", () => {
    expect(lend([x, c1, y])).toEqual([["x", "c1", "y", "m1"], ["o1"], ["m1"]]);
    expect(lend([x, y], [c1])).toEqual([["x", "m1", "y"], ["o1"], ["m1"]]);
  });

  it("keeps pinned inner groups before lent ones while the outer one's threads are away", () => {
    const p1 = t("p1", "disks");
    const lendAll = (pinned: Row[], away: Row[]) =>
      keys(
        lendToPinned({
          pinned,
          active: [m1],
          links: { models: "compute", disks: "compute" },
          away,
          places: [x, c1, y, p1],
        }).pinned,
      );
    expect(lendAll([x, c1, y, p1], [])).toEqual(["x", "c1", "y", "p1", "m1"]);
    expect(lendAll([x, y, p1], [c1])).toEqual(["x", "p1", "m1", "y"]);
  });

  it("lists outer groups that are both away in their own order, not that of what they hold", () => {
    const s1 = t("s1", "site");
    const d1 = t("d1", "drafts");
    const result = lendToPinned({
      pinned: [x],
      active: [d1, m1],
      links: { models: "compute", drafts: "site" },
      away: [c1, s1],
      places: [c1, s1, x],
    });
    expect(keys(result.pinned)).toEqual(["m1", "d1", "x"]);
  });

  it("lists all of an unpinned group where the first pinned one inside it stands", () => {
    const [p1, d1] = [t("p1", "disks"), t("d1", "drafts")];
    const result = lendToPinned({
      pinned: [x, p1, y],
      active: [o1, c1, m1, d1],
      links: { models: "compute", disks: "compute", drafts: "gone" },
      away: [],
      places: [x, p1, y],
      isKnown: (id) => id === "compute",
    });
    expect(keys(result.pinned)).toEqual(["x", "c1", "p1", "y", "m1"]);
    expect(keys(result.active)).toEqual(["o1", "d1"]);
    expect(keys(result.lent)).toEqual(["c1", "m1"]);
    expect([...result.raised]).toEqual(["compute"]);
  });

  it("lends nothing when the outer group isn't in Pinned", () => {
    expect(lend([x, y])).toEqual([["x", "y"], ["o1", "m1"], []]);
    expect(lend([x, y], [], [c1, m1])).toEqual([["x", "y"], ["c1", "m1"], []]);
  });
});

it("reorders siblings in the places they hold", () => {
  expect(withSiblingsReordered(["a1", "x", "b1", "b2", "y"], ["b1", "b2", "a1"])).toEqual([
    "b1",
    "x",
    "b2",
    "a1",
    "y",
  ]);
});

it("keeps inner rows where they stand while another row moves", () => {
  const full = ["a", "m1", "m2", "b", "c"];
  expect(withKeysInPlace(["c", "a", "b"], full, new Set("c"))).toEqual(["c", "a", "m1", "m2", "b"]);
  // Not carried along by the rows they stand before, when those are the ones that move.
  expect(withKeysInPlace(["b", "a", "c"], full, new Set("b"))).toEqual(["b", "a", "m1", "m2", "c"]);
  expect(
    withKeysInPlace(["a", "c", "b1", "b2"], ["a", "m", "b1", "b2", "c"], new Set(["b1", "b2"])),
  ).toEqual(["a", "m", "c", "b1", "b2"]);
});
