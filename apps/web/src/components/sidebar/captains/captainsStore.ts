// Custom (tkstang/captains-list): whether the sidebar lists captains in place of its threads. The
// footer's hat, the Space bar and the list read it, so none of them re-renders another. Never
// stored: a reload shows the normal list.
import { create } from "zustand";

export const useCaptainsStore = create<{
  readonly open: boolean;
  /** Where the thread list was scrolled to. Null once there is nothing to return to. */
  readonly listTop: number | null;
}>(() => ({ open: false, listTop: null }));

export function openCaptains(listTop: number) {
  if (!useCaptainsStore.getState().open) useCaptainsStore.setState({ open: true, listTop });
}

/** Back to the list as it was. */
export function closeCaptains() {
  useCaptainsStore.setState({ open: false });
}

/** On to another list, such as a picked Space's, which starts at its top. */
export function leaveCaptains() {
  useCaptainsStore.setState({ open: false, listTop: null });
}
