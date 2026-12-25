import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useLayoutEffect } from "react";

import { useQuietThreadShell } from "../state/entities";
import { useConnectedEnvironmentIds } from "../state/environments";
import { environmentUnreachableAtom } from "../state/presentation";
import { useEnvironmentShellStatus } from "../state/shell";
import { useEnvironmentThread } from "../state/threads";
import {
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
  type ThreadRouteRenderState,
} from "../threadRoutes";
import { useDraftIdOfPane } from "./draftPane";
import { panesOf, type PaneLifecycleVerdict } from "./splitPanes.logic";
import { useSplitPanesStore } from "./splitPanesStore";

export interface PaneLifecycle {
  /** Upstream's own reading of the thread, the same one the routed view acts on. */
  readonly renderState: ThreadRouteRenderState;
  /** Non-null once authoritative state says the pane must leave or follow its thread. */
  readonly verdict: PaneLifecycleVerdict | null;
}

/**
 * Reads one pane's thread the way `ThreadRouteView` does, from the same atoms, so a split and the
 * routed view never disagree within a render. A thread is judged only from a live shell snapshot
 * (or its own detail once the snapshot no longer lists it), never while its host is unreachable.
 */
export function usePaneLifecycle(ref: ScopedThreadRef | null): PaneLifecycle {
  const shell = useQuietThreadShell(ref);
  const shellStatus = useEnvironmentShellStatus(ref?.environmentId ?? null);
  const environmentUnreachable = useAtomValue(
    environmentUnreachableAtom(ref?.environmentId ?? null),
  );
  const connected = useConnectedEnvironmentIds();
  // custom: a thread that is not sent yet is only here (tkstang/new-beside)
  const isDraft = useDraftIdOfPane(ref) !== null;
  const readsDetail = shell === null && ref !== null && !isDraft;
  // Only an unlisted thread (archived, deleted, or not yet listed) needs its own detail read.
  const unlistedDetail = useEnvironmentThread(
    readsDetail ? ref.environmentId : null,
    readsDetail ? ref.threadId : null,
  );
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete: isThreadRouteSnapshotAuthoritative(shellStatus),
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail: unlistedDetail,
    draftThreadExists: isDraft,
    environmentUnreachable,
  });
  const handoff = shell?.handoff;
  // A thread moved to a host this client is connected to continues there, in the same pane. One
  // moved to a host reachable only over a link stays: the routed view follows it out of the split.
  if (handoff?.state === "departed" && connected.includes(handoff.environmentId)) {
    return {
      renderState,
      verdict: { kind: "replace", to: scopeThreadRef(handoff.environmentId, handoff.threadId) },
    };
  }
  const gone = ref !== null && renderState === "missing";
  return { renderState, verdict: gone ? { kind: "remove" } : null };
}

/**
 * Keeps every saved split in step with authoritative lifecycle state: an archived or deleted
 * thread leaves its split, and a thread moved to a connected host is swapped in place for the
 * thread it continues as. Covers all saved splits and collapsed grids, not only the one on screen,
 * whenever a thread route is shown.
 */
export function SplitLifecycleReconciler(props: { readonly routeKey: string | null }) {
  const splits = useSplitPanesStore((state) => state.splits);
  const collapsed = useSplitPanesStore((state) => state.collapsed);
  const panes = new Map(
    [...splits, ...collapsed.map((entry) => entry.split)]
      .flatMap(panesOf)
      .map((pane) => [scopedThreadKey(pane), pane]),
  );
  return [...panes].map(([key, pane]) => (
    <PaneLifecycleProbe key={key} paneRef={pane} routed={key === props.routeKey} />
  ));
}

function PaneLifecycleProbe(props: {
  readonly paneRef: ScopedThreadRef;
  readonly routed: boolean;
}) {
  const { paneRef, routed } = props;
  const { verdict } = usePaneLifecycle(paneRef);
  const reconcile = useSplitPanesStore((state) => state.reconcile);
  const reconcileCollapsed = useSplitPanesStore((state) => state.reconcileCollapsed);
  // Layout phase: the store changes before any passive effect, such as upstream's handoff
  // follower or its navigate-home on a missing thread, can move the route. Reapplying a verdict
  // is a no-op once the pane has left, so the effect need not tell verdicts apart.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies an authoritative archive, delete or move to the saved split
  useLayoutEffect(() => {
    if (verdict === null) return;
    reconcile(paneRef, verdict, routed);
    reconcileCollapsed(paneRef, verdict);
  }, [paneRef, reconcile, reconcileCollapsed, routed, verdict]);
  return null;
}
