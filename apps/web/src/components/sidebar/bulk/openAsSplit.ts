// Custom (tkstang/open-as-split): opens several sidebar threads as one split. See
// fork/features/open-as-split.md.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { SPLIT_COPY } from "~/splitPanes/copy";
import { MAX_SPLIT_PANES } from "~/splitPanes/splitPanes.logic";
import { useSplitPanesStore } from "~/splitPanes/splitPanesStore";
import { toastManager } from "../../ui/toast";
import { recentActivityAt } from "../sort/sidebarSort.logic";

/** The most recently active threads that fit in a split, in the order they were given. */
export function threadsForSplit<T extends Parameters<typeof recentActivityAt>[0]>(
  threads: ReadonlyArray<T>,
): ReadonlyArray<T> {
  if (threads.length <= MAX_SPLIT_PANES) return threads;
  const recent = new Set(
    threads.toSorted((a, b) => recentActivityAt(b) - recentActivityAt(a)).slice(0, MAX_SPLIT_PANES),
  );
  return threads.filter((thread) => recent.has(thread));
}

/** Opens the split, and returns the thread to show: the open one if it is in there, or the first. */
export function openAsSplit(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  openKey: string | null,
): ScopedThreadRef | null {
  const refs = threadsForSplit(threads).map((thread) =>
    scopeThreadRef(thread.environmentId, thread.id),
  );
  if (refs.length < 2) return null;
  useSplitPanesStore.getState().openTogether(refs);
  if (threads.length > refs.length) {
    toastManager.add({ type: "info", title: SPLIT_COPY.openedMostRecent(threads.length) });
  }
  return refs.find((ref) => scopedThreadKey(ref) === openKey) ?? refs[0]!;
}
