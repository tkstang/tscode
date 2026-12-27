// Custom (tkstang/metas-panels)
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { use, useEffect } from "react";
import { useStore } from "zustand";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { HiddenThreadContext } from "../chat/backgroundThread";
import { MINUTE, useReader, type Resource } from "./reader";
import { matchThread } from "./contract";

function usePolling<T>(
  resource: Resource<T>,
  enabled: boolean,
  repeat: boolean,
  revision?: number,
  openingThread?: string | null,
) {
  const view = useOwnerWindow();
  const hidden = use(HiddenThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Suspend network reads with the owning window or hidden chat.
  useEffect(() => {
    if (!enabled || hidden) return;
    const doc = view.document;
    let timer: number | undefined;
    let stopped = false;
    // During an outage a read is often still too early; wait for its turn instead of dropping it.
    const failing = revision === undefined && resource.store.getState().failure === "away";
    const openingDelay = openingThread || failing ? resource.waitMs() : 0;
    const firstReadAt = Date.now() + openingDelay;
    const read = async () => {
      view.clearTimeout(timer);
      if (doc.hidden) return;
      // A recent index may predate this thread's attachment. Give it one fresh read.
      const wait = firstReadAt - Date.now();
      if (wait > 0) {
        timer = view.setTimeout(read, wait);
        return;
      }
      await resource.load(revision);
      if (stopped || doc.hidden) return;
      view.clearTimeout(timer);
      if (repeat) timer = view.setTimeout(read, MINUTE);
      // After an outage, coming back to the window tries again. Only Metas on screen polls.
      else if (resource.store.getState().failure !== "away")
        doc.removeEventListener("visibilitychange", read);
    };
    doc.addEventListener("visibilitychange", read);
    void read();
    return () => {
      stopped = true;
      view.clearTimeout(timer);
      doc.removeEventListener("visibilitychange", read);
    };
  }, [enabled, hidden, view, resource, repeat, revision, openingThread]);
}

export function useMetasOnOpen(thread: ScopedThreadRef | null) {
  const { index, hasToken, refused } = useReader();
  const key = thread && JSON.stringify([thread.environmentId, thread.threadId]);
  usePolling(index, !!key && hasToken && !refused, false, undefined, key);
}

/** One read, for a launcher that just opened. */
export function useMetasOnce(enabled: boolean) {
  const { index, hasToken, refused } = useReader();
  usePolling(index, enabled && hasToken && !refused, false);
}

export function useAnswer<T>(resource: Resource<T>, enabled = true, revision?: number) {
  const answer = useStore(resource.store);
  usePolling(resource, enabled, answer.failure === "away", revision);
  return answer;
}

/** The index for a list of Metas, read again each minute while it shows. */
export function useMetasIndex(visible: boolean) {
  const reader = useReader();
  const index = useStore(reader.index.store);
  usePolling(reader.index, visible && reader.hasToken && !reader.refused, true);
  return { reader, index };
}

export function useThreadMeta(
  thread: ScopedThreadRef | undefined | null,
  panel = false,
  visible = true,
) {
  const reader = useReader();
  const index = useStore(reader.index.store);
  const match = thread ? matchThread(index.data, thread) : undefined;
  usePolling(
    reader.index,
    visible && (panel || !!match || index.failure === "away") && reader.hasToken && !reader.refused,
    true,
  );
  return { reader, index, match };
}
