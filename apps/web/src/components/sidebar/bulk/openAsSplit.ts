// Custom (tkstang/open-as-split): opens several sidebar threads as one split. See
// fork/features/open-as-split.md.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";

import { SPLIT_COPY } from "~/splitPanes/copy";
import { MAX_SPLIT_PANES } from "~/splitPanes/splitPanes.logic";
import { useSplitPanesStore } from "~/splitPanes/splitPanesStore";
import { toastManager } from "../../ui/toast";
import { recentActivityAt } from "@tscode/shared/mobile-spaces/listOrder";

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

/** Custom (tkstang/section-split): what the Needs you and Working headings' menus share. */
export interface SectionMenu {
  readonly items: ReadonlyArray<ContextMenuItem<string>>;
  readonly handle: (id: string | null) => void;
}

/** Opens a section's threads as a split. Without `open`, where splits don't show, it is empty. */
export function sectionSplitMenu(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  open: ((threads: ReadonlyArray<EnvironmentThreadShell>) => void) | null,
): SectionMenu {
  if (open === null) return { items: [], handle: () => {} };
  return {
    items: [
      {
        id: "open-section-as-split",
        label: SPLIT_COPY.openAsSplit(threads.length),
        disabled: threads.length < 2,
      },
    ],
    handle: (id) => {
      if (id === "open-section-as-split") open(threads);
    },
  };
}

/**
 * Opens the split, and returns the thread to show: the open one if it is in there, or the first.
 * `gone` counts threads the menu offered that were archived or deleted before the click.
 */
export function openAsSplit(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  openKey: string | null,
  gone: number,
): ScopedThreadRef | null {
  if (gone > 0) toastManager.add({ type: "info", title: SPLIT_COPY.noLongerListed(gone) });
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
