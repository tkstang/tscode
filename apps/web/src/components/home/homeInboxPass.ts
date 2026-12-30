// Custom (tkstang/inbox-list): the Inbox's list for this window. It outlives the page, so opening a
// thread or another Home page and coming back finds it as it was.
import { create } from "zustand";

import {
  needsAnswer,
  type InboxRow,
  type LiveInbox,
  type SideId,
  type WorkGroup,
} from "./homeInbox.logic";
import * as Pass from "./homeInboxPass.logic";

const DONE_UNFOLDED_KEY = "tkstang:home:done-unfolded";

export const useInboxPass = create<Pass.InboxPass>(() => Pass.EMPTY_PASS);

/** Whether rows finished on an earlier visit stay in place instead of folding. */
export const useDoneUnfolded = create<{ readonly unfolded: boolean }>(() => ({
  unfolded: readDoneUnfolded(),
}));

function readDoneUnfolded(): boolean {
  try {
    return localStorage.getItem(DONE_UNFOLDED_KEY) === "true";
  } catch {
    return false;
  }
}

export function setDoneUnfolded(unfolded: boolean): void {
  try {
    if (unfolded) localStorage.setItem(DONE_UNFOLDED_KEY, "true");
    else localStorage.removeItem(DONE_UNFOLDED_KEY);
  } catch {
    // The choice still holds until reload.
  }
  useDoneUnfolded.setState({ unfolded });
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === DONE_UNFOLDED_KEY || event.key === null)
      useDoneUnfolded.setState({ unfolded: readDoneUnfolded() });
  });

export interface InboxNow {
  readonly live: LiveInbox;
  readonly matches: (filter: Pass.InboxFilter) => Pass.Matches;
  /** Custom (tkstang/home-recaps): the line of text a row would get now. */
  readonly lineOf: Pass.LineOf;
  readonly sources: ReadonlyArray<string>;
  readonly apps: string;
}

// What the page last drew, for a send or command that ends after the page has moved on.
let current: InboxNow | null = null;

function change(update: (pass: Pass.InboxPass, now: InboxNow) => Pass.InboxPass): void {
  if (current === null) return;
  const pass = useInboxPass.getState();
  const next = update(pass, current);
  if (next !== pass) useInboxPass.setState(next, true);
}

const matching = (pass: Pass.InboxPass, now: InboxNow) => now.matches(pass);

/** The row the Inbox shows, as the page last drew it, for voice (tkstang/voice). */
export function openInboxRow(): InboxRow | null {
  if (current === null) return null;
  const pass = useInboxPass.getState();
  return Pass.selectedRow(pass, Pass.viewPass(pass, current.live))?.row ?? null;
}

export function syncInbox(now: InboxNow): void {
  current = now;
  change((pass) => Pass.syncPass(pass, now.live, now));
}

export const enterInbox = () =>
  change((pass, now) =>
    Pass.withLines(
      Pass.enterPass(pass, now.live, {
        fold: !useDoneUnfolded.getState().unfolded,
        matches: matching(pass, now),
      }),
      now.lineOf,
    ),
  );

/** Reading, scrolling or typing counts as using the list, so a machine can't re-sort it. */
export const touchInbox = () =>
  change((pass) => (pass.touched ? pass : { ...pass, touched: true }));

export const selectInboxRow = (row: InboxRow) =>
  change((pass) => ({ ...pass, selected: row.id, touched: true }));

export const stepInbox = (step: -1 | 1) =>
  change((pass, now) =>
    Pass.stepPass(pass, Pass.viewPass(pass, now.live), step, matching(pass, now)),
  );

/** Custom (tkstang/home-cards): cards in place of the list, or the list again. */
export const showInboxCards = (full: boolean) =>
  change((pass, now) =>
    Pass.showCards(pass, Pass.viewPass(pass, now.live), full, matching(pass, now)),
  );

/** Custom (tkstang/home-cards): from the end page to the open cards, or to the unread results. */
export const restartInboxCards = (results: boolean) =>
  change((pass, now) =>
    Pass.restartCards(
      pass,
      Pass.viewPass(pass, now.live),
      (row) => (row.group === "results") === results,
      matching(pass, now),
    ),
  );

export const finishInboxRow = (id: string, outcome: Pass.RowOutcome | null) =>
  change((pass, now) => Pass.finishRow(pass, now.live, id, outcome, matching(pass, now)));

/** Moves on once nothing is left to do on a row, without saying what was done. */
export const leaveInboxRow = (id: string) => finishInboxRow(id, null);

export const reopenInboxRow = (id: string) => change((pass) => Pass.reopenRow(pass, id));

export const admitInboxArrivals = (keys?: ReadonlySet<string>) =>
  change((pass, now) =>
    Pass.withLines(Pass.admitArrivals(pass, now.live, keys, matching(pass, now)), now.lineOf),
  );

export const toggleInboxSide = (id: SideId) =>
  change((pass, { live }) => Pass.toggleSide(pass, live, id));

/** Lists what came into an open section since it was opened. */
export const refreshInboxSide = (id: SideId) =>
  change((pass, { live }) => Pass.toggleSide(pass, live, id, true));

export const openInboxSide = (id: SideId) =>
  change((pass, { live }) => Pass.openSide(pass, live, id));

export const jumpInInbox = (group: WorkGroup) =>
  change((pass, { live }) => Pass.jumpToGroup(pass, Pass.viewPass(pass, live), group));

export const filterInbox = (filter: Partial<Pass.InboxFilter>) =>
  change((pass, now) => {
    const next = { query: pass.query, kind: pass.kind, ...filter };
    return Pass.filterPass(pass, now.live, next, now.matches(next));
  });

export const toggleInboxDone = () =>
  change((pass) => ({ ...pass, showDone: !pass.showDone, touched: true }));

export const toggleInboxOld = () =>
  change((pass) => ({ ...pass, showOld: !pass.showOld, touched: true }));

// Start can open the Inbox before its first visit. Wait for its live rows and filters to mount.
let requestedCards: (Pick<Pass.InboxFilter, "kind"> & { readonly row?: InboxRow }) | null = null;

export function requestInboxCards(kind: Pass.InboxFilter["kind"], row?: InboxRow) {
  requestedCards = { kind, ...(row ? { row } : {}) };
}

export function openRequestedCards() {
  if (!requestedCards || !current) return;
  const { kind, row: requested } = requestedCards;
  requestedCards = null;
  admitInboxArrivals();
  filterInbox({ query: "", kind });
  const pass = useInboxPass.getState();
  const matches = matching(pass, current);
  const open = Pass.viewPass(pass, current.live).rows.filter(
    ({ row, outcome }) => outcome === null && matches(row) && needsAnswer(row),
  );
  // The Inbox keeps a row's original id as individual questions come and go.
  const found =
    requested &&
    open.find(({ row }) =>
      requested.kind === "thread" && requested.questions !== undefined
        ? row.kind === "thread" &&
          row.key === requested.key &&
          row.questions === requested.questions
        : row.id === requested.id,
    );
  const first = found ?? open[0];
  if (first) {
    useInboxPass.setState({ selected: first.row.id, ended: null });
    showInboxCards(true);
  } else {
    // The ordinary Cards button would restart on the first unread result.
    useInboxPass.setState({
      full: true,
      selected: null,
      ended: requested?.id ?? null,
      touched: true,
    });
  }
  return requested && !found ? "missing" : "opened";
}
