import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { createMemoryStorage } from "../lib/storage";
import {
  panesOf,
  resumableSplit,
  RESUME_GRID_MS,
  sanitizeCollapsedSplits,
} from "./splitPanes.logic";
import { useSplitPanesStore } from "./splitPanesStore";
import { leaf } from "./splitTree";

const ref = (id: string) => scopeThreadRef("env-1" as EnvironmentId, ThreadId.make(id));
const [a, b, c, d] = [ref("a"), ref("b"), ref("c"), ref("d")];
const store = useSplitPanesStore.getState;

function expandAOf(...refs: ReadonlyArray<typeof a>) {
  useSplitPanesStore.setState({
    splits: [
      {
        id: "split",
        root: {
          kind: "branch",
          axis: "row",
          children: refs.map((pane) => ({ weight: 1 / refs.length, node: leaf(pane) })),
        },
      },
    ],
  });
  store().setExpanded(a);
}

afterEach(() =>
  useSplitPanesStore.setState({
    splits: [],
    expandedKey: null,
    routeForward: null,
    collapsed: [],
  }),
);

it("follows a second departing pane while Settings keeps the original route", () => {
  expandAOf(a, b, c, d);
  store().reconcile(a, { kind: "remove" }, true);
  store().reconcile(d, { kind: "remove" }, false);
  expect(store().routeForward).toEqual({ fromKey: scopedThreadKey(a), to: b });
  store().reconcile(b, { kind: "remove" }, false);
  expect(store().splits).toEqual([]);
  expect(store().routeForward).toEqual({ fromKey: scopedThreadKey(a), to: c });
});

it("follows a move of the pending destination before the route catches up", () => {
  expandAOf(a, b, c);
  store().reconcile(a, { kind: "remove" }, true);
  store().reconcile(b, { kind: "replace", to: d }, false);
  expect(store().routeForward).toEqual({ fromKey: scopedThreadKey(a), to: d });
});

it("a pane stays expanded while it is in a split, whatever leaves beside it", () => {
  expandAOf(a, b, c);
  store().reconcile(b, { kind: "remove" }, false);
  expect(store().expandedKey).toBe(scopedThreadKey(a));
  // The last other pane leaves, which ends the split: a later split must not open expanded.
  store().removeThread(c);
  expect(store().splits).toEqual([]);
  expect(store().expandedKey).toBeNull();
});

it("a thread that joins the split shows the grid", () => {
  expandAOf(a, b);
  store().place(a, [c], { mode: "half", path: [], side: "right" });
  expect(store().expandedKey).toBeNull();
  store().setExpanded(a);
  store().replacePane(b, d);
  expect(store().expandedKey).toBeNull();
});

const resumable = (kept: typeof a) => {
  const entry = resumableSplit(store(), store().collapsed, kept);
  return entry === null ? null : panesOf(entry.split);
};

it("a collapsed grid comes back without threads that joined another split", () => {
  expandAOf(a, b, c);
  store().collapseGrid("split", a);
  expect(store().splits).toEqual([]);
  expect(resumable(b)).toBeNull();
  store().place(d, [b], { mode: "half", path: [], side: "right" });
  expect(resumable(a)).toEqual([a, c]);
  store().resumeGrid(a);
  expect(store().splits.map(panesOf)).toEqual([
    [d, b],
    [a, c],
  ]);
  expect(store().collapsed).toEqual([]);
});

it("a collapsed grid is forgotten once its thread is in a new split, even after that one ends", () => {
  expandAOf(a, b, c);
  store().collapseGrid("split", a);
  store().place(a, [d], { mode: "half", path: [], side: "right" });
  store().removeThread(d);
  expect(store().splits).toEqual([]);
  expect(resumable(a)).toBeNull();
});

it("a collapsed grid follows its threads: archived ones leave it, a moved one is replaced", () => {
  expandAOf(a, b, c);
  store().collapseGrid("split", a);
  store().reconcileCollapsed(b, { kind: "remove" });
  store().reconcileCollapsed(a, { kind: "replace", to: d });
  expect(resumable(a)).toBeNull();
  expect(resumable(d)).toEqual([d, c]);
  store().reconcileCollapsed(c, { kind: "remove" });
  expect(store().collapsed).toEqual([]);
});

it("a collapsed grid no longer comes back once its time is up, and the next change drops it", () => {
  expandAOf(a, b);
  store().collapseGrid("split", a);
  useSplitPanesStore.setState({
    collapsed: store().collapsed.map((entry) => ({ ...entry, at: entry.at - RESUME_GRID_MS })),
  });
  store().resumeGrid(a);
  expect(store().splits).toEqual([]);
  store().place(c, [d], { mode: "half", path: [], side: "right" });
  expect(store().collapsed).toEqual([]);
});

it("a saved collapsed grid is read back until its time is up", () => {
  expandAOf(a, b);
  store().collapseGrid("split", a);
  const { collapsed } = store();
  const saved: unknown = JSON.parse(JSON.stringify({ collapsed }));
  const { at } = collapsed[0]!;
  expect(sanitizeCollapsedSplits(saved, at + RESUME_GRID_MS - 1)).toMatchObject([{ kept: a, at }]);
  expect(sanitizeCollapsedSplits(saved, at + RESUME_GRID_MS)).toEqual([]);
});

async function withTabs(check: (tab: () => Promise<typeof store>) => Promise<void>) {
  const localStorage = createMemoryStorage();
  vi.stubGlobal("window", { localStorage });
  const tab = async () => {
    vi.resetModules();
    return (await import("./splitPanesStore")).useSplitPanesStore.getState;
  };
  try {
    await check(tab);
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
}
it("a stale tab can expand and edit without erasing or reviving another tab’s grids", () =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b]);
    const other = await tab();
    expect(other().splits.map(panesOf)).toEqual([[a, b]]);
    main().openTogether([c, d]);
    other().setExpanded(a);
    expect((await tab())().splits.map(panesOf)).toEqual([
      [a, b],
      [c, d],
    ]);
    other().removeThread(b);
    expect((await tab())().splits.map(panesOf)).toEqual([[c, d]]);
    main().collapseGrid(main().splits.find((s) => panesOf(s)[0]?.threadId === c.threadId)!.id, c);
    const saved = (await tab())();
    expect(saved.splits).toEqual([]);
    expect(saved.collapsed.map((entry) => panesOf(entry.split))).toEqual([[c, d]]);
  }));

it.each([true, false])(
  "a stale close cannot remove a pane from a different grid (routed %s)",
  (routed) =>
    withTabs(async (tab) => {
      const main = await tab();
      main().openTogether([a, b]);
      const other = await tab();
      const id = other().splits[0]!.id;
      main().openTogether([b, c]);
      if (routed) other().reconcile(b, { kind: "remove" }, true, id);
      else other().removeThread(b, id);
      expect((await tab())().splits.map(panesOf)).toEqual([[b, c]]);
    }),
);

it("follows the pane that is left when another tab removed the open one first", () =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b]);
    const other = await tab();
    main().reconcile(a, { kind: "remove" }, false);
    other().reconcile(a, { kind: "remove" }, true);
    expect(other()).toMatchObject({
      splits: [],
      routeForward: { fromKey: scopedThreadKey(a), to: b },
    });
  }));

it("skips panes another tab removed as well when it follows the ones left", () =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b, c, d]);
    const other = await tab();
    main().removeThread(a);
    main().removeThread(b);
    other().reconcile(a, { kind: "remove" }, true);
    expect(other().routeForward).toEqual({ fromKey: scopedThreadKey(a), to: c });
  }));

it("ignores a collapse when the keeper has left the saved grid", () =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b, c]);
    const other = await tab();
    main().removeThread(a);
    other().collapseGrid(other().splits[0]!.id, a);
    expect((await tab())().splits.map(panesOf)).toEqual([[b, c]]);
  }));

it("applies a resize when only another grid changed", () =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b]);
    const other = await tab();
    const { id, root } = other().splits[0]!;
    if (root.kind !== "branch") throw new Error("Expected split");
    const resized = {
      ...root,
      children: root.children.map((child, index) => ({
        ...child,
        weight: index === 0 ? 0.25 : 0.75,
      })),
    };
    main().openTogether([c, d]);
    other().setRoot(id, root, resized);
    expect((await tab())().splits[0]!.root).toEqual(resized);
  }));

it.each(["place", "replace"])("ignores a drop onto a pane moved in another tab (%s)", (mode) =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b]);
    const other = await tab();
    main().openTogether([b, c]);
    if (mode === "place") other().place(b, [d], { mode: "half", path: [], side: "right" });
    else other().replacePane(b, d);
    expect((await tab())().splits.map(panesOf)).toEqual([[b, c]]);
  }),
);

it("accepts a resize after another tab round-trips fractional pane weights", () =>
  withTabs(async (tab) => {
    const main = await tab();
    main().openTogether([a, b, c]);
    const { id, root } = main().splits[0]!;
    const weighted = (weights: number[]) => ({
      kind: "branch" as const,
      axis: "row" as const,
      children: [a, b, c].map((pane, i) => ({ node: leaf(pane), weight: weights[i]! })),
    });
    const before = weighted([0.6, 0.2, 0.2]);
    main().setRoot(id, root, before);
    const other = await tab();
    other().openTogether([d, ref("e")]);
    main().setRoot(id, before, weighted([0.5, 0.25, 0.25]));
    expect((await tab())().splits[0]!.root).toEqual(weighted([0.5, 0.25, 0.25]));
  }));
