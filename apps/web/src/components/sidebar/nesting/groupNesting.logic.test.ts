import { nestGroups, pinnedHeadings } from "@t3tools/client-runtime/state/group-nesting";
import { describe, expect, it } from "vite-plus/test";

import {
  canPutInside,
  decodeGroupLinks,
  liveGroupLinks,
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
const nest = (threads: Row[], away: Row[] = []) =>
  nestGroups({ threads, links: { models: "compute" }, away });
const keys = (rows: readonly Row[]) => rows.map((row) => row.key);

describe("group links", () => {
  it("keeps every link at capacity while allowing a move or removal", () => {
    const full = Object.fromEntries(Array.from({ length: 200 }, (_, i) => ["group-" + i, "outer"]));
    expect(withGroupLink(full, "extra", "outer")).toBe(full);
    expect(withGroupLink(full, "group-0", "next")).toEqual({ ...full, "group-0": "next" });
    const freed = withGroupLink(full, "group-0", null);
    expect(withGroupLink(freed, "extra", "outer").extra).toBe("outer");
  });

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

  it("lists it by itself when the outer group isn't there", () => {
    const threads = [t("m1", "models"), t("x")];
    expect(nest(threads).inner.size).toBe(0);
    expect(nest(threads).threads).toBe(threads);
  });
});

it("keeps an outer group in its place in Pinned while its own threads are away", () => {
  const [c1, x, m1, m2, y] = [
    t("c1", "compute"),
    t("x"),
    t("m1", "models"),
    t("m2", "models"),
    t("y"),
  ];
  const listed = (places: Row[]) =>
    keys(
      nestGroups({
        threads: places.filter((thread) => thread !== c1),
        links: { models: "compute" },
        away: [c1],
        places,
      }).threads,
    );
  expect(listed([c1, x, m1, m2, y])).toEqual(["m1", "m2", "x", "y"]);
  expect(listed([m1, m2, x, c1, y])).toEqual(["x", "m1", "m2", "y"]);
  expect(listed([m1, m2, x, c1])).toEqual(["x", "m1", "m2"]);
});

it("keeps outer groups whose threads are away in their order, before a plain row of a subgroup", () => {
  const [a1, b1, a, b, s1, x] = [
    t("a1", "a"),
    t("b1", "b"),
    t("a-sub", "sub-a"),
    t("b-sub", "sub-b"),
    t("s1", "storage"),
    t("x"),
  ];
  const result = nestGroups({
    threads: [b, a, s1, x],
    links: { "sub-a": "a", "sub-b": "b", storage: "a" },
    away: [a1, b1],
    places: [b, a, a1, b1, s1, x],
    hasHeading: (id) => id !== "storage",
  });
  expect(keys(result.threads)).toEqual(["a-sub", "b-sub", "s1", "x"]);
});

it("in Pinned, only a group with several pinned threads has a heading, inside its outer one", () => {
  const [c1, m1, m2, o1, x] = [
    t("c1", "compute"),
    t("m1", "models"),
    t("m2", "models"),
    t("o1", "other"),
    t("x"),
  ];
  const links = { models: "compute" };
  expect([...pinnedHeadings([c1, m1, o1, x], links)]).toEqual([]);
  const headings = pinnedHeadings([x, o1, m1, m2, c1], links);
  expect([...headings].toSorted()).toEqual(["compute", "models"]);
  const result = nestGroups({
    threads: [x, o1, m1, m2, c1],
    links: { ...links, other: "compute" },
    away: [],
    hasHeading: (id) => headings.has(id),
  });
  expect(keys(result.threads)).toEqual(["x", "o1", "m1", "m2", "c1"]);
  expect(result.inner.get("compute")?.map(({ id }) => id)).toEqual(["models"]);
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
