/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg } from "gt-react";
import { FolderOpenIcon } from "lucide-react";
import { useStore } from "zustand";
import { lazyPanel } from "~/lib/lazyPanel";
import { MetasIcon } from "./MetasIcon";
import { useReader } from "./reader";
import { matchThread } from "./contract";
import { useMetasOnce } from "./useMetas";
import { openMeta, useSelection, type PanelProps } from "./navigation";

export const MetaDetails = lazyPanel<PanelProps>(() => import("./MetaDetails"));
export const MetaFiles = lazyPanel<PanelProps>(() => import("./MetaFiles"));
export type MetasRef = ScopedThreadRef | null | undefined;

export function useMetasActions(ref: MetasRef) {
  const reader = useReader();
  const { data: index, failure } = useStore(reader.index.store);
  const selected = useSelection(ref);
  useMetasOnce(!!ref);
  if (!ref || !reader.hasToken) return [];
  const match = matchThread(index, ref);
  const target = selected && index?.has(selected.id) ? selected : null;
  return (
    [
      {
        kind: "meta-details",
        label: msg("Meta Details"),
        icon: MetasIcon,
        shortcut: "I",
        onPreload: MetaDetails.preload,
      },
      {
        kind: "meta-files",
        label: msg("Meta Files"),
        icon: FolderOpenIcon,
        shortcut: "E",
        onPreload: MetaFiles.preload,
      },
    ] as const
  ).map((action) => ({
    ...action,
    available: !!match,
    disabledReason: reader.refused
      ? "Metas refused the reader token."
      : failure
        ? "Metas isn't answering."
        : index
          ? index.incomplete
            ? "Part of Metas' answer couldn't be read."
            : "This thread has no open Meta."
          : "Reading Metas…",
    onClick: () => {
      if (match) openMeta(ref, target ?? { id: match.meta.id, back: [] }, action.kind);
    },
  }));
}
