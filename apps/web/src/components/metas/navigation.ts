// Custom (tkstang/metas-panels)
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { useRightPanelStore } from "~/rightPanelStore";
import { useReader } from "./reader";

export type PanelKind = "meta-details" | "meta-files";
export interface PanelProps {
  threadRef: ScopedThreadRef;
  visible: boolean;
}
export type Part = "checkpoint" | "tasks" | "linked" | "rollup";
export interface Selection {
  id: string;
  back: string[];
  part?: Part | undefined;
  file?: { path: string; commit: string } | undefined;
}

const useSelections = create(() => new Map<string, Selection>());
useReader.subscribe(() => useSelections.setState(new Map(), true));

export function useSelection(ref: ScopedThreadRef | null | undefined) {
  return useSelections((state) => (ref ? state.get(scopedThreadKey(ref)) : undefined));
}

export function selectMeta(ref: ScopedThreadRef, selection: Selection) {
  useSelections.setState((state) => new Map(state).set(scopedThreadKey(ref), selection), true);
}

export function openMeta(
  ref: ScopedThreadRef,
  selection: Selection,
  kind: PanelKind = "meta-details",
) {
  selectMeta(ref, selection);
  useRightPanelStore.getState().open(ref, kind);
}

// A refresh can finish after the user has switched tabs, Metas, or files.
export function refreshSelection(ref: ScopedThreadRef, previous: Selection, commit: string) {
  const key = scopedThreadKey(ref);
  if (!previous.file || useSelections.getState().get(key) !== previous) return;
  const next = { ...previous, file: { ...previous.file, commit } };
  useSelections.setState((state) => new Map(state).set(key, next), true);
}

export function followMeta(ref: ScopedThreadRef, current: Selection, id: string) {
  openMeta(ref, { id, back: [...current.back, current.id] });
}
