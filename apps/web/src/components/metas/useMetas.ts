// Custom (tkstang/metas-panels)
import type { ScopedThreadRef } from "@t3tools/contracts";
import { use, useEffect } from "react";
import { useStore } from "zustand";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { HiddenThreadContext } from "../chat/backgroundThread";
import { MINUTE, useReader, type Resource } from "./reader";
import { matchThread } from "./contract";

function usePolling(enabled: boolean, tick: () => void, repeat: boolean) {
  const view = useOwnerWindow();
  const hidden = use(HiddenThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Suspend network reads with the owning window or hidden chat.
  useEffect(() => {
    if (!enabled || hidden) return;
    const doc = view.document;
    const read = () => {
      if (doc.hidden) return;
      tick();
      if (!repeat) doc.removeEventListener("visibilitychange", read);
    };
    doc.addEventListener("visibilitychange", read);
    read();
    const timer = repeat ? view.setInterval(read, MINUTE) : undefined;
    return () => {
      view.clearInterval(timer);
      doc.removeEventListener("visibilitychange", read);
    };
  }, [enabled, hidden, view, tick, repeat]);
}

export function useMetasOnOpen(thread: ScopedThreadRef | null) {
  const { index, hasToken, refused } = useReader();
  const key = thread && JSON.stringify([thread.environmentId, thread.threadId]);
  usePolling(
    !!key && hasToken && !refused,
    () => {
      if (key) void index.load();
    },
    false,
  );
}

export function useAnswer<T>(resource: Resource<T>, enabled = true, revision?: number) {
  const answer = useStore(resource.store);
  usePolling(enabled, () => void resource.load(revision), !!answer.failure);
  return answer;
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
    visible && (panel || !!match) && reader.hasToken && !reader.refused,
    () => void reader.index.load(),
    true,
  );
  return { reader, index, match };
}
