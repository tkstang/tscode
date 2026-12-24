// Fork-only feature: English copy kept here so the fork never edits upstream's generated locale
// catalogs, which change in almost every release.

import { MAX_SPLIT_PANES } from "./splitPanes.logic";

export const SPLIT_COPY = {
  thread: "Thread",
  newThread: "New thread",
  notSent: "Not sent yet. Click to go on writing.",
  sendFirst: "Send this new thread first, then open another beside it.",
  focusPane: "Focus this pane",
  expandPane: "Expand pane",
  backToGrid: "Back to grid",
  collapseGrid: "Collapse grid",
  resumeGrid: "Resume grid",
  closePane: "Close pane",
  resizePanes: "Resize panes",
  splitPane: {
    left: "Split left",
    right: "Split right",
    top: "Split up",
    bottom: "Split down",
  },
  newColumn: "New column",
  newRow: "New row",
  showHere: "Show here",
  showHereNoRoom: "No room to split here: show instead",
  hiddenByFilter: "Hidden by the current filter.",
  hostUnreachable: "This thread's host is not connected to this app.",
  hostReconnecting: "Connecting to this thread’s host…",
  loadFailed: "Could not load this thread.",
  runFromFocusedPane:
    "Commands run in the focused pane's terminal. Focus this pane, then run it again.",
  noRoom: `No room for another pane. A split shows at most ${MAX_SPLIT_PANES}, and each needs some space.`,
  /** Says how many dropped threads were not added, and why. */
  droppedPartial: (dropped: number, added: number) =>
    `Opened ${added} of ${dropped} threads. A split shows at most ${MAX_SPLIT_PANES} panes.`,
  /** Custom (tkstang/open-as-split) */
  openAsSplit: (count: number) =>
    count > MAX_SPLIT_PANES
      ? `Open ${MAX_SPLIT_PANES} most recent as split`
      : `Open ${count} ${count === 1 ? "thread" : "threads"} as split`,
  openedMostRecent: (count: number) =>
    `Opened the ${MAX_SPLIT_PANES} most recent of ${count} threads. ${count - MAX_SPLIT_PANES} ${count - MAX_SPLIT_PANES === 1 ? "was" : "were"} left out.`,
  noLongerListed: (count: number) =>
    `${count} ${count === 1 ? "thread is" : "threads are"} no longer here, so ${count === 1 ? "it was" : "they were"} left out.`,
  showHereTakesOne: (count: number) =>
    `Only the first of ${count} threads was shown here; a pane shows one thread.`,
} as const;
