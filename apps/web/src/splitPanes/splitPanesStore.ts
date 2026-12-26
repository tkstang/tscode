import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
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
  setExpanded: (ref: ScopedThreadRef | null) => void;
  /**
   * Applies one pane's lifecycle verdict. When that pane is the routed one, also records where the
   * route goes next, in the same write, so no render sees the route outside the split.
   */
  reconcile: (
    ref: ScopedThreadRef,
    verdict: PaneLifecycleVerdict,
    routed: boolean,
    displayedSplitId?: string,
  ) => void;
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
  replacePane: (target: ScopedThreadRef, dropped: ScopedThreadRef) => boolean;
  removeThread: (ref: ScopedThreadRef, displayedSplitId?: string) => void;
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

// Reading a grid normalizes pane weights, which can round their last digit.
function sameLayout(a: PaneNode, b: PaneNode): boolean {
  if (a.kind === "leaf" || b.kind === "leaf")
    return (
      a.kind === "leaf" && b.kind === "leaf" && scopedThreadKey(a.ref) === scopedThreadKey(b.ref)
    );
  return (
    a.axis === b.axis &&
    a.children.length === b.children.length &&
    a.children.every((child, index) => {
      const other = b.children[index]!;
      return Math.abs(child.weight - other.weight) < 1e-12 && sameLayout(child.node, other.node);
    })
  );
}

const storageKey = "t3code-fork:split-panes:v1";
const storage = resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
let lastRead: string | null = null;

// Each tab owns a store. Apply edits to the latest saved grids, including deletions in other tabs.
function currentGrids(): SplitPanesStore {
  if (storage.getItem(storageKey) !== lastRead) void useSplitPanesStore.persist.rehydrate();
  return useSplitPanesStore.getState();
}

/** A drop targets the layout the user saw. Do not move panes out of a newer grid. */
function gridsForDrop(refs: readonly ScopedThreadRef[]): SplitPanesStore | null {
  const shown = useSplitPanesStore.getState();
  const current = currentGrids();
  if (shown === current) return current;
  return refs.every((ref) => findSplitForThread(shown, ref) === findSplitForThread(current, ref))
    ? current
    : null;
}

/** Saved splits, per browser profile. Client-only: nothing here reaches the server. */
export const useSplitPanesStore = create<SplitPanesStore>()(
  persist(
    (set, get) => ({
      ...EMPTY_SPLIT_PANES_STATE,
      routeForward: null,
      expandedKey: null,
      collapsed: [],
      setExpanded: (ref) => {
        const expandedKey = ref === null ? null : scopedThreadKey(ref);
        if (get().expandedKey !== expandedKey) set({ expandedKey });
      },
      reconcile: (ref, verdict, routed, displayedSplitId) => {
        const shown = get();
        const state = currentGrids();
        if (
          displayedSplitId !== undefined &&
          findSplitForThread(state, ref)?.id !== displayedSplitId
        )
          return;
        const key = scopedThreadKey(ref);
        const verdicts = new Map([[key, verdict]]);
        // Settings can keep the original route while its replacement leaves too.
        const pending = state.routeForward;
        const follows = !routed && pending !== null && scopedThreadKey(pending.to) === key;
        // Another tab may have saved the split without this pane. The one shown still has its place.
        const split =
          routed || follows
            ? (findSplitForThread(state, ref) ?? findSplitForThread(shown, ref))
            : null;
        const saved = state.splits.find(({ id }) => id === split?.id);
        const left = new Set(saved && panesOf(saved).map(scopedThreadKey));
        const gone = saved && split ? panesOf(split).map(scopedThreadKey) : [];
        const survivor =
          split === null
            ? null
            : routeSurvivor(
                split,
                ref,
                new Map([
                  ...gone
                    .filter((pane) => !left.has(pane))
                    .map((pane) => [pane, { kind: "remove" }] as const),
                  ...verdicts,
                ]),
              );
        const next = reconcileSplits(state, verdicts);
        if (next === state && survivor === null) return;
        set({
          splits: next.splits,
          expandedKey: keptExpansion(state.expandedKey, next.splits),
          ...(survivor === null
            ? {}
            : { routeForward: { fromKey: follows ? pending.fromKey : key, to: survivor } }),
        });
      },
      reconcileCollapsed: (ref, verdict) => {
        const collapsed = reconcileCollapsed(currentGrids().collapsed, ref, verdict);
        if (collapsed !== get().collapsed) set({ collapsed });
      },
      clearRouteForward: () => {
        if (get().routeForward !== null) set({ routeForward: null });
      },
      place: (anchor, dropped, placement) => {
        const grids = gridsForDrop([anchor, ...dropped]);
        if (!grids) return 0;
        const { state, placed } = placeThreads(grids, anchor, dropped, placement, randomUUID);
        // Back to the grid, where the new panes are.
        if (placed > 0) set({ splits: state.splits, expandedKey: null });
        return placed;
      },
      openTogether: (refs) =>
        set({ splits: splitOfThreads(currentGrids(), refs, randomUUID).splits, expandedKey: null }),
      replacePane: (target, dropped) => {
        const grids = gridsForDrop([target, dropped]);
        if (!grids) return false;
        set({ splits: replacePane(grids, target, dropped).splits, expandedKey: null });
        return true;
      },
      removeThread: (ref, displayedSplitId) => {
        const state = currentGrids();
        if (
          displayedSplitId !== undefined &&
          findSplitForThread(state, ref)?.id !== displayedSplitId
        )
          return;
        const { splits } = removeThreadFromSplits(state, ref);
        set({ splits, expandedKey: keptExpansion(get().expandedKey, splits) });
      },
      setRoot: (splitId, from, root) =>
        set({ splits: setSplitRoot(currentGrids(), splitId, from, root).splits }),
      collapseGrid: (splitId, kept) => {
        const state = currentGrids();
        if (findSplitForThread(state, kept)?.id !== splitId) return;
        set({
          ...collapseSplit(state, state.collapsed, splitId, kept, Date.now()),
          expandedKey: null,
        });
      },
      resumeGrid: (kept) => {
        const { splits, collapsed } = currentGrids();
        const entry = resumableSplit({ splits }, collapsed, kept);
        if (entry === null || !canStillResume(entry.at, Date.now())) return;
        set({ splits: [...splits, entry.split], expandedKey: null });
      },
    }),
    {
      name: storageKey,
      storage: createJSONStorage(() => ({
        ...storage,
        getItem(name) {
          const value = storage.getItem(name);
          if (typeof value === "string" || value === null) lastRead = value;
          return value;
        },
        setItem(name, value) {
          // Zustand also persists transient expansion and route changes.
          if (value === lastRead || storage.getItem(name) !== lastRead) return;
          storage.setItem(name, value);
          lastRead = value;
        },
      })),
      version: 1,
      partialize: ({ splits, collapsed }) => ({ splits, collapsed }),
      merge: (persisted, current) => {
        // A resize checks the root it began with by identity.
        const existing = new Map(current.splits.map((split) => [split.id, split]));
        const splits = sanitizeSplitPanesState(persisted).splits.map((split) => {
          const prior = existing.get(split.id);
          return prior && sameLayout(prior.root, split.root) ? prior : split;
        });
        return {
          ...current,
          splits,
          expandedKey: keptExpansion(current.expandedKey, splits),
          collapsed: sanitizeCollapsedSplits(persisted, Date.now()),
        };
      },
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
