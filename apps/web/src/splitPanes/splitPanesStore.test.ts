import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { afterEach, expect, it } from "vite-plus/test";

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
