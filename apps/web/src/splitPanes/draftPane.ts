// Custom (tkstang/new-beside): a thread that is not sent yet as a split pane. Its draft already has
// the id the thread will get, so the pane needs no change once it is sent.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useLayoutEffect } from "react";

import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import type { ThreadRouteTarget } from "../threadRoutes";
import { findSplitForThread, panesOf } from "./splitPanes.logic";
import { useSplitPanesStore } from "./splitPanesStore";
import { pathOf } from "./splitTree";

/** The draft in a pane, until it is sent. */
export function useDraftIdOfPane(ref: ScopedThreadRef | null): DraftId | null {
  return useComposerDraftStore((store) => (ref === null ? null : store.getDraftIdByRef(ref)));
}

/** How the route shows a pane's thread: by its draft until it is sent. */
export function paneTarget(ref: ScopedThreadRef): ThreadRouteTarget {
  const draftId = useComposerDraftStore.getState().getDraftIdByRef(ref);
  return draftId === null ? { kind: "server", threadRef: ref } : { kind: "draft", draftId };
}

/** The thread a draft route is or has just become. */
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
  return environmentId !== null && threadId !== null
    ? scopeThreadRef(environmentId, threadId)
    : sent;
}

/** Keeps the split in step with a routed draft: opens it beside its thread, follows a new machine. */
export function useDraftPane(draftRef: ScopedThreadRef | null) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the draft's id is only known once its route is there; before paint, so it never shows alone first
  useLayoutEffect(() => {
    if (draftRef === null) return;
    const store = useSplitPanesStore.getState();
    if (store.beside !== null) {
      const { anchor, placement } = store.beside;
      store.setBeside(null);
      const split = findSplitForThread(store, anchor);
      if (split === null || pathOf(split.root, draftRef) === null) {
        store.place(anchor, [draftRef], placement);
      }
      return;
    }
    // Choosing another machine for the draft changes where its thread will be, not its id.
    const old = store.splits
      .flatMap(panesOf)
      .find(
        (pane) =>
          pane.threadId === draftRef.threadId && pane.environmentId !== draftRef.environmentId,
      );
    if (old !== undefined) store.reconcile(old, { kind: "replace", to: draftRef }, false);
  }, [draftRef]);
}
