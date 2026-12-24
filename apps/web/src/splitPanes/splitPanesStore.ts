import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";
import {
  canStillResume,
  type CollapsedSplit,
  collapseSplit,
  EMPTY_SPLIT_PANES_STATE,
  findSplitForThread,
  panesOf,
  reconcileCollapsed,
  reconcileSplits,
  resumableSplit,
  routeSurvivor,
  type PaneLifecycleVerdict,
  placeThreads,
  removeThreadFromSplits,
  replacePane,
  sanitizeCollapsedSplits,
  sanitizeSplitPanesState,
  setSplitRoot,
  splitKeepsRoute,
  splitOfThreads,
  type SplitPanesState,
  stillCollapsed,
} from "./splitPanes.logic";
import type { PaneNode, Placement } from "./splitTree";

/** Where the route goes after its pane left the split: the thread it was showing, and the survivor. */
export interface RouteForward {
  readonly fromKey: string;
  readonly to: ScopedThreadRef;
}

interface SplitPanesStore extends SplitPanesState {
  /** Not persisted: set when the routed pane departs, so the route follows its survivor. */
  readonly routeForward: RouteForward | null;
  /**
   * Not persisted: the pane shown alone over its split, which stays saved. It counts while its
   * thread is the routed one. It ends when another pane of the split takes the route, when the
   * split takes in a thread, and when the pane is no longer in a split.
   */
  readonly expandedKey: string | null;
  /** Grids the user collapsed to one thread, which that thread can bring back for a while. */
  readonly collapsed: ReadonlyArray<CollapsedSplit>;
  /** Not persisted: where the draft that opens next goes, beside which thread. */
  readonly beside: { readonly anchor: ScopedThreadRef; readonly placement: Placement } | null;
  setBeside: (beside: SplitPanesStore["beside"]) => void;
  setExpanded: (ref: ScopedThreadRef | null) => void;
  /**
   * Applies one pane's lifecycle verdict. When that pane is the routed one, also records where the
   * route goes next, in the same write, so no render sees the route outside the split.
   */
  reconcile: (ref: ScopedThreadRef, verdict: PaneLifecycleVerdict, routed: boolean) => void;
  /** The same for grids that are collapsed. Apart, since closing a pane also uses `reconcile`. */
  reconcileCollapsed: (ref: ScopedThreadRef, verdict: PaneLifecycleVerdict) => void;
  clearRouteForward: () => void;
  /** Opens the dropped threads around `anchor`, and returns how many got a pane there. */
  place: (
    anchor: ScopedThreadRef,
    dropped: ReadonlyArray<ScopedThreadRef>,
    placement: Placement,
  ) => number;
  /** Custom (tkstang/open-as-split): shows these threads, 2 to the cap, as one split's grid. */
  openTogether: (refs: ReadonlyArray<ScopedThreadRef>) => void;
  replacePane: (target: ScopedThreadRef, dropped: ScopedThreadRef) => void;
  removeThread: (ref: ScopedThreadRef) => void;
  /** Saves a resize of `from`; ignored once the split no longer has that layout. */
  setRoot: (splitId: string, from: PaneNode, root: PaneNode) => void;
  /** Ends the split, which leaves `kept`, the routed thread, on its own. */
  collapseGrid: (splitId: string, kept: ScopedThreadRef) => void;
  /** Brings back the grid that was collapsed to `kept`. */
  resumeGrid: (kept: ScopedThreadRef) => void;
}

/** `expandedKey` while its pane is still in one of `splits`. */
const keptExpansion = (expandedKey: string | null, splits: SplitPanesState["splits"]) =>
  splits.some((split) => panesOf(split).some((pane) => scopedThreadKey(pane) === expandedKey))
    ? expandedKey
    : null;

/** Saved splits, per browser profile. Client-only: nothing here reaches the server. */
export const useSplitPanesStore = create<SplitPanesStore>()(
  persist(
    (set, get) => ({
      ...EMPTY_SPLIT_PANES_STATE,
      routeForward: null,
      expandedKey: null,
      collapsed: [],
      beside: null,
      setBeside: (beside) => {
        if (get().beside !== beside) set({ beside });
      },
      setExpanded: (ref) => {
        const expandedKey = ref === null ? null : scopedThreadKey(ref);
        if (get().expandedKey !== expandedKey) set({ expandedKey });
      },
      reconcile: (ref, verdict, routed) => {
        const state = get();
        const key = scopedThreadKey(ref);
        const verdicts = new Map([[key, verdict]]);
        const split = routed ? findSplitForThread(state, ref) : null;
        const survivor = split === null ? null : routeSurvivor(split, ref, verdicts);
        const next = reconcileSplits(state, verdicts);
        if (next === state && survivor === null) return;
        set({
          splits: next.splits,
          expandedKey: keptExpansion(state.expandedKey, next.splits),
          ...(survivor === null ? {} : { routeForward: { fromKey: key, to: survivor } }),
        });
      },
      reconcileCollapsed: (ref, verdict) => {
        const collapsed = reconcileCollapsed(get().collapsed, ref, verdict);
        if (collapsed !== get().collapsed) set({ collapsed });
      },
      clearRouteForward: () => {
        if (get().routeForward !== null) set({ routeForward: null });
      },
      place: (anchor, dropped, placement) => {
        const { state, placed } = placeThreads(get(), anchor, dropped, placement, randomUUID);
        // Back to the grid, where the new panes are.
        if (placed > 0) set({ splits: state.splits, expandedKey: null });
        return placed;
      },
      openTogether: (refs) =>
        set({ splits: splitOfThreads(get(), refs, randomUUID).splits, expandedKey: null }),
      replacePane: (target, dropped) =>
        set({ splits: replacePane(get(), target, dropped).splits, expandedKey: null }),
      removeThread: (ref) => {
        const { splits } = removeThreadFromSplits(get(), ref);
        set({ splits, expandedKey: keptExpansion(get().expandedKey, splits) });
      },
      setRoot: (splitId, from, root) =>
        set({ splits: setSplitRoot(get(), splitId, from, root).splits }),
      collapseGrid: (splitId, kept) =>
        set({
          ...collapseSplit(get(), get().collapsed, splitId, kept, Date.now()),
          expandedKey: null,
        }),
      resumeGrid: (kept) => {
        const { splits, collapsed } = get();
        const entry = resumableSplit({ splits }, collapsed, kept);
        if (entry === null || !canStillResume(entry.at, Date.now())) return;
        set({ splits: [...splits, entry.split], expandedKey: null });
      },
    }),
    {
      name: "t3code-fork:split-panes:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      version: 1,
      partialize: ({ splits, collapsed }) => ({ splits, collapsed }),
      merge: (persisted, current) => ({
        ...current,
        ...sanitizeSplitPanesState(persisted),
        collapsed: sanitizeCollapsedSplits(persisted, Date.now()),
      }),
    },
  ),
);

// Here and not in each action: any way a kept thread gets into a split makes its old grid moot.
useSplitPanesStore.subscribe((state, previous) => {
  if (state.splits === previous.splits) return;
  const collapsed = stillCollapsed(state.collapsed, state, Date.now());
  if (collapsed !== state.collapsed) useSplitPanesStore.setState({ collapsed });
});

/**
 * For upstream's archive and delete: whether a saved split takes the route when `ref`, the routed
 * thread, leaves (with `alsoLeaving`). When it does, the split forwards the route to a pane that
 * stays, and the thread action must not also open a draft or the sidebar's fallback thread.
 */
export function splitTakesRouteOnRemoval(
  ref: ScopedThreadRef,
  alsoLeaving: Iterable<ScopedThreadRef> = [],
): boolean {
  return splitKeepsRoute(useSplitPanesStore.getState(), ref, alsoLeaving);
}
