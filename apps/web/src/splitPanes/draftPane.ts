// Custom (tkstang/new-beside): a thread that is not sent yet as a split pane. Its draft already has
// the id the thread will get, so the pane needs no change once it is sent.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useLayoutEffect, useState } from "react";

import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import type { ThreadRouteTarget } from "../threadRoutes";
import { findSplitForThread, panesOf } from "./splitPanes.logic";
import { useSplitPanesStore } from "./splitPanesStore";
import { leaf, pathOf, type Side } from "./splitTree";

/** The draft in a pane, until it is sent. */
export function useDraftIdOfPane(ref: ScopedThreadRef | null): DraftId | null {
  return useComposerDraftStore((store) => (ref === null ? null : store.getDraftIdByRef(ref)));
}

/** How the route shows a pane's thread: by its draft until it is sent. */
export function paneTarget(ref: ScopedThreadRef): ThreadRouteTarget {
  const draftId = useComposerDraftStore.getState().getDraftIdByRef(ref);
  return draftId === null ? { kind: "server", threadRef: ref } : { kind: "draft", draftId };
}

/** The thread a draft route is or has just become. A discarded draft keeps its last one. */
export function useDraftRouteRef(draftId: DraftId | null): ScopedThreadRef | null {
  const environmentId = useComposerDraftStore((store) =>
    draftId === null ? null : (store.getDraftSession(draftId)?.environmentId ?? null),
  );
  const threadId = useComposerDraftStore((store) =>
    draftId === null ? null : (store.getDraftSession(draftId)?.threadId ?? null),
  );
  const sent = useComposerDraftStore((store) =>
    draftId === null ? null : store.getPromotedDraftRedirect(draftId),
  );
  const current =
    environmentId !== null && threadId !== null ? scopeThreadRef(environmentId, threadId) : sent;
  // The split needs it to know which pane left, and so where the route goes.
  const [last, setLast] = useState({ draftId, ref: current });
  if (current !== null && (last.draftId !== draftId || !sameRef(last.ref, current))) {
    setLast({ draftId, ref: current });
  }
  return current ?? (last.draftId === draftId ? last.ref : null);
}

const sameRef = (a: ScopedThreadRef | null, b: ScopedThreadRef) =>
  a !== null && scopedThreadKey(a) === scopedThreadKey(b);

/** A new thread on its way to a pane at `side` of `anchor`. Its draft shows once it has the route. */
interface OpeningBeside {
  readonly anchor: ScopedThreadRef;
  readonly side: Side;
  readonly projectId: ProjectId;
  readonly groupId: string | undefined;
}
// Not in the split store: each write there saves this window's splits over another window's.
let opening: OpeningBeside | null = null;

/** Returns how to call it off, for when no draft came. */
export function openNextDraftBeside(next: OpeningBeside): () => void {
  opening = next;
  return () => {
    if (opening === next) opening = null;
  };
}

/** Whether `draftRef` is the draft that was asked for, and not another one opened meanwhile. */
function takeOpening(draftRef: ScopedThreadRef): OpeningBeside | null {
  const draft = useComposerDraftStore.getState().getDraftThreadByRef(draftRef);
  if (
    opening === null ||
    draft === null ||
    draft.environmentId !== opening.anchor.environmentId ||
    draft.projectId !== opening.projectId ||
    draft.group?.id !== opening.groupId
  ) {
    return null;
  }
  const taken = opening;
  opening = null;
  return taken;
}

/** The draft on the main window's route, also under Settings, whose URL then hides it. */
let routedDraft: ScopedThreadRef | null = null;

/** Keeps the split in step with a routed draft: opens it beside its thread, follows a new machine. */
export function useDraftPane(draftRef: ScopedThreadRef | null) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells a discard, which runs outside React, whether the route is on that draft
  useLayoutEffect(() => {
    routedDraft = draftRef;
    return () => {
      routedDraft = null;
    };
  }, [draftRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the draft's id is only known once its route is there; before paint, so it never shows alone first
  useLayoutEffect(() => {
    if (draftRef === null) return;
    const store = useSplitPanesStore.getState();
    const taken = takeOpening(draftRef);
    if (taken !== null) {
      const { anchor, side } = taken;
      const root = findSplitForThread(store, anchor)?.root ?? leaf(anchor);
      const path = pathOf(root, anchor);
      if (path !== null && pathOf(root, draftRef) === null) {
        store.place(anchor, [draftRef], { mode: "half", path, side });
      }
      return;
    }
    // Choosing another machine for the draft changes where its thread will be, not its id.
    const old = [...store.splits, ...store.collapsed.map((entry) => entry.split)]
      .flatMap(panesOf)
      .find(
        (pane) =>
          pane.threadId === draftRef.threadId && pane.environmentId !== draftRef.environmentId,
      );
    if (old === undefined) return;
    store.reconcile(old, { kind: "replace", to: draftRef }, false);
    store.reconcileCollapsed(old, { kind: "replace", to: draftRef });
  }, [draftRef]);
}

/** Closes a draft's pane as it is discarded. With the route on it, that goes on to the next pane. */
export function closeDraftPane(draftId: DraftId) {
  const draft = useComposerDraftStore.getState().getDraftSession(draftId);
  if (draft === null) return;
  const ref = scopeThreadRef(draft.environmentId, draft.threadId);
  const { reconcile, reconcileCollapsed } = useSplitPanesStore.getState();
  reconcile(ref, { kind: "remove" }, sameRef(routedDraft, ref));
  reconcileCollapsed(ref, { kind: "remove" });
}
