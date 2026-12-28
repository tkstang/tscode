// Custom (tkstang/needs-you-panel): the threads a server said were deleted, since this page loaded.
// Its record of one reads like that of a thread it never had, so the event is the only proof.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { scopedThreadKey } from "../environment/scoped.ts";

const deleted = new Set<string>();
const listeners = new Set<() => void>();

export function noteThreadDeleted(ref: ScopedThreadRef): void {
  deleted.add(scopedThreadKey(ref));
  for (const listener of listeners) listener();
}

export const wasThreadDeleted = (threadKey: string): boolean => deleted.has(threadKey);

export function subscribeThreadDeletions(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
