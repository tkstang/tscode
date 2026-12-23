// Custom (tkstang/bulk-send): the thread groups selected in the sidebar. Beside
// `threadSelectionStore`: one of the two holds a selection at a time.
import { create } from "zustand";

import { useThreadSelectionStore } from "./threadSelectionStore";

interface SelectedGroup {
  readonly id: string;
  readonly name: string;
}

const NONE: ReadonlyMap<string, SelectedGroup> = new Map();

export const useGroupSelectionStore = create<{
  readonly groups: ReadonlyMap<string, SelectedGroup>;
}>(() => ({ groups: NONE }));

function clearGroups() {
  if (useGroupSelectionStore.getState().groups.size > 0) {
    useGroupSelectionStore.setState({ groups: NONE });
  }
}

export function toggleGroupSelection(group: SelectedGroup) {
  const groups = new Map(useGroupSelectionStore.getState().groups);
  if (!groups.delete(group.id)) groups.set(group.id, { id: group.id, name: group.name });
  useThreadSelectionStore.getState().clearSelection();
  useGroupSelectionStore.setState({ groups });
}

/** Clears selected threads and selected groups. */
export function clearSidebarSelection() {
  clearGroups();
  useThreadSelectionStore.getState().clearSelection();
}

useThreadSelectionStore.subscribe((state) => {
  if (state.selectedThreadKeys.size > 0) clearGroups();
});
