/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): holds the Inbox still. The list is a snapshot of rows. What T3 says
// now decides whether a row is still open, and work that came up since waits outside until asked for.
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";

import type { NeedKind } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

import { priorReportAt } from "./homePage.logic";
import type { RowLine } from "./homeRecaps.logic";
import {
  compareInboxRows,
  type InboxRow,
  type LiveInbox,
  SIDE_IDS,
  type SideId,
  type ThreadInboxRow,
  type WorkGroup,
} from "./homeInbox.logic";

/** What the Inbox itself did to a row. */
export interface RowOutcome {
  readonly label: string;
  /**
   * The row counts as finished although T3 still lists it, until T3 agrees: an answered request
   * stays pending for a moment. After that, T3 listing it again means it was undone.
   */
  readonly holds: boolean;
  /** Nothing takes it back: an answer, a decision or a message. */
  readonly sent: boolean;
}

interface HeldSide {
  readonly open: boolean;
  readonly rows: ReadonlyArray<InboxRow>;
}

export interface InboxPass {
  /** The work list in the order it is shown. */
  readonly rows: ReadonlyArray<InboxRow>;
  readonly outcomes: Readonly<Record<string, RowOutcome>>;
  /** Rows finished before this visit, shown under "Done this pass". */
  readonly folded: ReadonlySet<string>;
  readonly showDone: boolean;
  readonly showOld: boolean;
  readonly sides: Readonly<Record<SideId, HeldSide>>;
  readonly query: string;
  /** Custom (tkstang/home-recaps): only blocked threads that need this kind of thing. */
  readonly kind: NeedKind | null;
  /**
   * Custom (tkstang/home-recaps): each row's line of text, held like the rows, since a line that
   * comes late would push the rows below it down. Missing means it had none yet.
   */
  readonly lines: Readonly<Record<string, RowLine>>;
  /** Null shows the empty page. */
  readonly selected: string | null;
  /** Custom (tkstang/home-cards): one card at a time in place of the list. */
  readonly full: boolean;
  /** Custom (tkstang/home-cards): the last card before the end page, for the way back. */
  readonly ended: string | null;
  /** Nothing re-sorts once Thomas has used the list. */
  readonly touched: boolean;
  /** Machines, and Switchboard, that have answered since the pass began. */
  readonly heard: ReadonlySet<string>;
  /** Where other apps list and which token read them: their held rows go when either changes. */
  readonly apps: string;
}

const CLOSED: HeldSide = { open: false, rows: [] };

export const EMPTY_PASS: InboxPass = {
  rows: [],
  outcomes: {},
  folded: new Set(),
  showDone: false,
  showOld: false,
  sides: { working: CLOSED, snoozed: CLOSED, kept: CLOSED },
  query: "",
  kind: null,
  lines: {},
  selected: null,
  full: false,
  ended: null,
  touched: false,
  heard: new Set(),
  apps: "",
};

export interface PassRow {
  /** As T3 has it now while it lists the row, else as it was last held. */
  readonly row: InboxRow;
  /** What happened to it; null while it is open. */
  readonly outcome: string | null;
}

export interface PassSide {
  readonly id: SideId;
  readonly open: boolean;
  readonly rows: ReadonlyArray<PassRow>;
  /** How many T3 has now. */
  readonly count: number;
  /** Of those, how many came after the section was opened. */
  readonly added: number;
}

export interface PassView {
  /** Rows in place, finished ones included. */
  readonly rows: ReadonlyArray<PassRow>;
  /** Finished before this visit. */
  readonly done: ReadonlyArray<PassRow>;
  readonly sides: ReadonlyArray<PassSide>;
  /** Open rows by kind. */
  readonly here: Readonly<Record<WorkGroup, number>>;
  /** Work T3 has that the list doesn't show yet. */
  readonly arrivals: ReadonlyArray<InboxRow>;
}

/** Whether T3 has something newer on the row's thread than what the row stands for. */
export function isSuperseded(row: InboxRow, live: LiveInbox): boolean {
  if (live.work.some((other) => other.key === row.key && other.id !== row.id)) return true;
  if (row.kind === "app") return false;
  const thread = live.threads.get(row.key);
  return thread !== undefined && (thread.latestRun?.runId ?? null) !== row.runId;
}

/** Why a row T3 no longer lists left, as far as its thread tells. */
function outcomeNow(row: InboxRow, live: LiveInbox, recorded: RowOutcome | undefined): string {
  if (recorded?.sent) return recorded.label;
  if (row.kind === "app") return recorded?.label ?? "No longer waiting";
  const thread = live.threads.get(row.key);
  if (thread === undefined || thread.archivedAt !== null || thread.deletedAt !== null)
    return "No longer listed";
  if (thread.settledOverride === "settled") return "Settled";
  if (effectiveSnoozed(thread, { now: live.now })) return "Snoozed";
  if (recorded !== undefined && (thread.latestRun?.runId ?? null) === row.runId)
    return recorded.label;
  const next = live.work.find((other) => other.key === row.key);
  if (next !== undefined && SIDE_IDS.some((side) => side === row.group))
    return next.group === "results"
      ? "Finished"
      : next.group === "stopped"
        ? "Stopped"
        : "Needs you";
  if (next !== undefined && row.group !== "needs") return "Newer work";
  if (isThreadWorking(thread)) return "Working";
  if (row.group === "snoozed") return "Awake";
  if (row.group === "needs") return "No longer waiting";
  return row.group === "working" ? "Finished" : "Read";
}

/** A Keep moves the live row off this list. Retain its latest action target for Mark unread. */
function heldReport(row: InboxRow, live: LiveInbox): InboxRow {
  if (row.kind !== "thread" || (row.reason !== "finished" && row.reason !== "blocked")) return row;
  const thread = live.threads.get(row.key);
  if (!thread?.latestRun || row.runId === thread.latestRun.runId) return row;
  const reportAt = priorReportAt(thread);
  return reportAt !== undefined && reportAt === row.at
    ? { ...row, reportAt, runId: thread.latestRun.runId }
    : row;
}

function passRows(
  rows: ReadonlyArray<InboxRow>,
  listed: ReadonlyArray<InboxRow>,
  pass: InboxPass,
  live: LiveInbox,
): ReadonlyArray<PassRow> {
  const now = new Map(listed.map((row) => [row.id, row]));
  return rows.map((held) => {
    const row = now.get(held.id);
    const recorded = pass.outcomes[held.id];
    // A result that turns a week old while it is listed stays out of the fold; one that turns out
    // to ask something leaves it.
    const shown =
      row === undefined
        ? heldReport(held, live)
        : row.group !== "results" || row.old === held.old
          ? row
          : { ...row, old: held.old };
    if (row !== undefined && !recorded?.holds) return { row: shown, outcome: null };
    return {
      row: shown,
      outcome: recorded?.holds ? recorded.label : outcomeNow(shown, live, recorded),
    };
  });
}

const sameRows = (a: ReadonlyArray<InboxRow>, b: ReadonlyArray<InboxRow>) =>
  a.length === b.length && a.every((row, index) => row.id === b[index]!.id);

/**
 * The held rows in today's order, once one of them has changed kind or says what it needs: whether a reply asks something
 * is read a moment after the threads, so on a fresh start a Blocked thread first looks like a result.
 */
function resorted(rows: ReadonlyArray<InboxRow>, work: ReadonlyArray<InboxRow>) {
  const held = new Map(rows.map((row) => [row.id, row]));
  const now = work.filter((row) => held.has(row.id));
  const isMoved = (row: InboxRow, was: InboxRow) =>
    row.rank !== was.rank || row.quick !== was.quick;
  return now.length === rows.length && now.some((row) => isMoved(row, held.get(row.id)!))
    ? now
    : null;
}

const missingFrom = (listed: ReadonlyArray<InboxRow>, held: ReadonlyArray<InboxRow>) => {
  const ids = new Set(held.map((row) => row.id));
  return listed.filter((row) => !ids.has(row.id));
};

export function viewPass(pass: InboxPass, live: LiveInbox, keepCursor?: string): PassView {
  // A Space can be snoozed elsewhere while its card is open. Hide it without turning
  // the card (which could send picks), and keep its place for Wake.
  const visible = live.heldKeys?.size
    ? pass.rows.filter(
        (row) => row.id === keepCursor || row.kind !== "thread" || !live.heldKeys?.has(row.key),
      )
    : pass.rows;
  const all = passRows(visible, live.work, pass, live);
  const isDone = ({ row, outcome }: PassRow) => outcome !== null && pass.folded.has(row.id);
  const here = { needs: 0, stopped: 0, results: 0, apps: 0 };
  for (const { row, outcome } of all) if (outcome === null) here[row.group as WorkGroup] += 1;
  return {
    rows: all.filter((entry) => !isDone(entry)),
    done: all.filter(isDone),
    sides: SIDE_IDS.map((id) => {
      const held = pass.sides[id];
      const listed = live.sides[id];
      return {
        id,
        open: held.open,
        rows: passRows(held.rows, listed, pass, live),
        count: listed.length,
        added: held.open ? missingFrom(listed, held.rows).length : 0,
      };
    }),
    here,
    arrivals: missingFrom(live.work, pass.rows),
  };
}

const firstOpen = (rows: ReadonlyArray<PassRow>) =>
  rows.find(({ outcome }) => outcome === null)?.row.id ?? null;

/** The selected row, wherever it lists. */
export function selectedRow(pass: InboxPass, view: PassView): PassRow | null {
  if (pass.selected === null) return null;
  for (const rows of [view.rows, view.done, ...view.sides.map((side) => side.rows)]) {
    const found = rows.find(({ row }) => row.id === pass.selected);
    if (found) return found;
  }
  return null;
}

export type Matches = (row: InboxRow) => boolean;
const everything: Matches = () => true;

/** What narrows the list. Either one opens every section, as a search. */
export type InboxFilter = Pick<InboxPass, "query" | "kind">;
export const NO_FILTER: InboxFilter = { query: "", kind: null };
export const isFiltering = ({ query, kind }: InboxFilter): boolean =>
  query.trim() !== "" || kind !== null;

/** Undefined once T3 no longer lists the row: then nothing describes it any more. */
export type LineOf = (row: InboxRow) => RowLine | null | undefined;

/** Gives the rows on the list the line they would have now. Only a moved list may do this. */
export function withLines(pass: InboxPass, lineOf: LineOf): InboxPass {
  const lines: Record<string, RowLine> = {};
  for (const row of pass.rows) {
    const now = lineOf(row);
    // A finished row keeps what it said; an open one loses a line that no longer holds.
    const line = now === undefined ? pass.lines[row.id] : now;
    if (line) lines[row.id] = line;
  }
  const ids = Object.keys(lines);
  const isSame =
    ids.length === Object.keys(pass.lines).length &&
    ids.every(
      (id) => pass.lines[id]?.text === lines[id]!.text && pass.lines[id].recap === lines[id]!.recap,
    );
  return isSame ? pass : { ...pass, lines };
}

/** What J and K walk through, in the order shown. A filter opens every section. */
function walkable(pass: InboxPass, view: PassView): ReadonlyArray<PassRow> {
  const filtering = isFiltering(pass);
  return [
    ...(pass.showDone || filtering ? view.done : []),
    ...view.rows,
    ...view.sides.flatMap((side) => (side.open || filtering ? side.rows : [])),
  ];
}

/** The rows a row lists with. As cards, unread results come only after everything that waits. */
function rowsWith(pass: InboxPass, view: PassView, id: string | null): ReadonlyArray<PassRow> {
  const lists = [view.rows, ...view.sides.map((side) => side.rows)];
  const rows = lists.find((list) => list.some(({ row }) => row.id === id)) ?? view.rows;
  if (!pass.full || rows !== view.rows) return rows;
  // It can have folded into what was done before this visit.
  const shown = [...view.rows, ...view.done].find(({ row }) => row.id === id);
  const isResult = shown?.row.group === "results";
  return rows.filter(({ row }) => (row.group === "results") === isResult);
}

const reveal = (pass: InboxPass, view: PassView, selected: string | null): InboxPass => ({
  ...pass,
  selected,
  ended: selected === null ? pass.selected : null,
  touched: true,
  // The fold of old results opens once the walk reaches it.
  showOld: pass.showOld || view.rows.some(({ row }) => row.id === selected && row.old),
});

/** The next or previous open row; finished ones are passed over. */
export function rowBeside(
  pass: InboxPass,
  view: PassView,
  step: -1 | 1,
  matches: Matches = everything,
): PassRow | null {
  const isAtEnd = pass.full && pass.selected === null;
  if (isAtEnd && step === 1) return null;
  const at = isAtEnd ? pass.ended : pass.selected;
  const rows = pass.full ? rowsWith(pass, view, at) : walkable(pass, view);
  const from = rows.findIndex(({ row }) => row.id === at);
  const before = () => rows.slice(0, from < 0 ? rows.length : from + (isAtEnd ? 1 : 0));
  const candidates =
    from < 0 && !isAtEnd ? rows : step === 1 ? rows.slice(from + 1) : before().toReversed();
  return candidates.find(({ row, outcome }) => outcome === null && matches(row)) ?? null;
}

/** Stays put at either end. Only cards have an end page after the last one. */
export function stepPass(
  pass: InboxPass,
  view: PassView,
  step: -1 | 1,
  matches: Matches = everything,
): InboxPass {
  const next = rowBeside(pass, view, step, matches);
  if (next !== null) return reveal(pass, view, next.row.id);
  return pass.full && step === 1 && pass.selected !== null ? reveal(pass, view, null) : pass;
}

/** Custom (tkstang/home-cards): the list and back, at the same thread. */
export function showCards(
  pass: InboxPass,
  view: PassView,
  full: boolean,
  matches: Matches = everything,
): InboxPass {
  const next = { ...pass, full, touched: true };
  return pass.selected === null ? restartCards(next, view, () => true, matches) : next;
}

/** Custom (tkstang/home-cards): what the end page speaks of: a section it ended, else the list. */
const rowsAtEnd = (pass: InboxPass, view: PassView, matches: Matches) =>
  (
    view.sides.find((side) => side.rows.some(({ row }) => row.id === pass.ended))?.rows ?? view.rows
  ).filter(({ row }) => matches(row));

/** Custom (tkstang/home-cards): from the end page back to the first open card of some kind. */
export function restartCards(
  pass: InboxPass,
  view: PassView,
  isWanted: (row: InboxRow) => boolean,
  matches: Matches = everything,
): InboxPass {
  const first = rowsAtEnd(pass, view, matches).find(
    ({ row, outcome }) => outcome === null && isWanted(row),
  );
  return first ? reveal(pass, view, first.row.id) : pass;
}

const ANSWERS: ReadonlySet<string> = new Set([
  "Answered",
  "Approved",
  "Declined",
  "Cancelled",
  "Message sent",
]);

/** Custom (tkstang/home-cards): what came of the cards on this visit. */
export function tallyPass(pass: InboxPass, view: PassView, matches: Matches = everything) {
  const tally = { answered: 0, snoozed: 0, settled: 0, kept: 0, open: 0, unread: 0 };
  for (const { row, outcome } of rowsAtEnd(pass, view, matches)) {
    if (outcome === null) tally[row.group === "results" ? "unread" : "open"] += 1;
    else if (ANSWERS.has(outcome)) tally.answered += 1;
    else if (outcome === "Snoozed") tally.snoozed += 1;
    else if (outcome === "Settled") tally.settled += 1;
    else if (outcome === "Kept") tally.kept += 1;
  }
  return tally;
}

/**
 * The row that takes the reader after `id` is finished: the next open one in its own list, then
 * what was skipped before it. After a section's last row the reader returns to the work list.
 * As cards, the end page comes instead: it says what was skipped.
 */
export function rowAfter(
  pass: InboxPass,
  view: PassView,
  id: string,
  matches: Matches = everything,
): PassRow | null {
  const rows = rowsWith(pass, view, id);
  const from = rows.findIndex(({ row }) => row.id === id);
  const skipped = pass.full ? [] : [...rows.slice(0, Math.max(0, from)), ...view.rows];
  return (
    [...rows.slice(from + 1), ...skipped].find(
      ({ row, outcome }) => outcome === null && row.id !== id && matches(row),
    ) ?? null
  );
}

/**
 * Records what was done to a row, or null when its thread will say so itself, as after Settle and
 * Snooze. The reader moves on only if it still shows that row.
 */
export function finishRow(
  pass: InboxPass,
  live: LiveInbox,
  id: string,
  outcome: RowOutcome | null,
  matches?: Matches,
): InboxPass {
  const done = outcome === null ? pass : { ...pass, outcomes: { ...pass.outcomes, [id]: outcome } };
  if (pass.selected !== id) return done;
  const view = viewPass(done, live);
  return reveal(done, view, rowAfter(done, view, id, matches)?.row.id ?? null);
}

/** Forgets what was done to a row, after it failed or was undone. */
export function reopenRow(pass: InboxPass, id: string): InboxPass {
  const { [id]: _outcome, ...outcomes } = pass.outcomes;
  return { ...pass, outcomes };
}

/**
 * Takes arrivals in at their place in the order, without moving the rows already there against
 * each other, and selects the first. `keys` limits it to some threads, whose new row then takes
 * the place of the finished one. With nothing left open, taking in all of them starts a new pass.
 * A filter that would hide the row it selects ends.
 */
export function admitArrivals(
  pass: InboxPass,
  live: LiveInbox,
  keys?: ReadonlySet<string>,
  matches: Matches = everything,
): InboxPass {
  const view = viewPass(pass, live);
  const arrivals = view.arrivals.filter((row) => keys === undefined || keys.has(row.key));
  const first = arrivals[0];
  if (first === undefined) return pass;
  // Taking in everything ends a search, or the row it selects could be one the search hides.
  const base = {
    ...(keys === undefined || !matches(first)
      ? filterPass(pass, live, NO_FILTER, everything)
      : pass),
    touched: true,
  };
  let rows: ReadonlyArray<InboxRow>;
  if (keys === undefined && firstOpen(view.rows) === null) {
    rows = arrivals;
  } else {
    const open = new Set(
      view.rows.flatMap(({ row, outcome }) => (outcome === null ? [row.id] : [])),
    );
    const next = [...pass.rows];
    for (const arrival of arrivals) {
      const old = next.findIndex((row) => row.key === arrival.key);
      if (keys !== undefined && old >= 0) {
        next[old] = arrival;
        continue;
      }
      // A thread lists once: its newer work replaces what was finished.
      if (old >= 0) next.splice(old, 1);
      const before = next.findIndex(
        (row) => (open.has(row.id) || arrivals.includes(row)) && compareInboxRows(arrival, row) < 0,
      );
      if (before < 0) next.push(arrival);
      else next.splice(before, 0, arrival);
    }
    rows = next;
  }
  const admitted = { ...base, rows };
  return reveal(admitted, viewPass(admitted, live), first.id);
}

/** Opens or folds a section; opening it lists what is there now. */
export function toggleSide(
  pass: InboxPass,
  live: LiveInbox,
  id: SideId,
  open = !pass.sides[id].open,
): InboxPass {
  const next = {
    ...pass,
    touched: true,
    sides: { ...pass.sides, [id]: open ? { open, rows: live.sides[id] } : CLOSED },
  };
  const view = viewPass(next, live);
  // Folding the section the reader shows a row of puts the reader back on the work list.
  return next.selected !== null && selectedRow(next, view) === null
    ? { ...next, selected: firstOpen(view.rows) }
    : next;
}

/** Opens a section from the bar and selects its first row. */
export function openSide(pass: InboxPass, live: LiveInbox, id: SideId): InboxPass {
  const opened = { ...toggleSide(pass, live, id, true), ...NO_FILTER };
  const first: ThreadInboxRow | undefined = live.sides[id][0];
  return first ? { ...opened, selected: first.id } : opened;
}

/** Selects a kind's first open row from the bar. */
export function jumpToGroup(pass: InboxPass, view: PassView, group: WorkGroup): InboxPass {
  const target = view.rows.find(({ row, outcome }) => outcome === null && row.group === group);
  return target ? reveal({ ...pass, ...NO_FILTER }, view, target.row.id) : pass;
}

/** Searches every section. Folded ones hold what they had when the search began. */
export function filterPass(
  pass: InboxPass,
  live: LiveInbox,
  filter: InboxFilter,
  matches: Matches,
): InboxPass {
  const ends = !isFiltering(filter);
  const starts = !isFiltering(pass) && !ends;
  const next: InboxPass = {
    ...pass,
    ...filter,
    touched: true,
    sides: Object.fromEntries(
      SIDE_IDS.map((id) => {
        const side = pass.sides[id];
        if (side.open) return [id, side];
        if (starts) return [id, { open: false, rows: live.sides[id] }];
        // The row found by searching stays in the reader, so its section stays open.
        const found = side.rows.some((row) => row.id === pass.selected);
        return [id, !ends ? side : found ? { ...side, open: true } : CLOSED];
      }),
    ) as InboxPass["sides"],
  };
  const view = viewPass(next, live);
  const current = selectedRow(next, view);
  if (current !== null && matches(current.row)) return next;
  const first = walkable(next, view).find(({ row, outcome }) => outcome === null && matches(row));
  return { ...next, selected: first?.row.id ?? null };
}

/**
 * Brings the pass up to date with T3. Once it has begun, only two things can change the list:
 * what is still being read on a fresh start, before Thomas has used it, and other apps moving or
 * being read with another token, which `apps` tells apart.
 */
export function syncPass(
  pass: InboxPass,
  live: LiveInbox,
  input: {
    readonly sources: ReadonlyArray<string>;
    readonly apps: string;
    readonly matches?: (filter: InboxFilter) => Matches;
    readonly lineOf?: LineOf;
  },
): InboxPass {
  let next = pass;
  if (input.apps !== pass.apps) {
    const threads = pass.rows.filter((row) => row.kind === "thread");
    const apps = live.work.filter((row) => row.kind === "app");
    const rows: InboxRow[] = [...threads];
    for (const app of apps) {
      const before = rows.findIndex((row) => compareInboxRows(app, row) < 0);
      if (before < 0) rows.push(app);
      else rows.splice(before, 0, app);
    }
    next = { ...next, apps: input.apps, rows };
  }
  if (next.selected !== null && (input.apps !== pass.apps || live.heldKeys?.size)) {
    const view = viewPass(next, live);
    if (selectedRow(next, view) === null) {
      // A held card still anchors the next step in its own group.
      const before = live.heldKeys?.size ? viewPass(next, live, next.selected) : view;
      const selected = rowAfter(next, before, next.selected, input.matches?.(next))?.row.id ?? null;
      next = selectedRow(next, before) ? reveal(next, view, selected) : { ...next, selected };
    }
  }
  const answered = input.sources.some((source) => !pass.heard.has(source));
  if (answered) next = { ...next, heard: new Set([...pass.heard, ...input.sources]) };
  // Before any machine has answered, the list shows the threads saved on this device.
  if (!pass.touched && (answered || (pass.heard.size === 0 && !sameRows(next.rows, live.work))))
    next = { ...next, rows: live.work, selected: live.work[0]?.id ?? null };
  else if (!pass.touched) {
    const rows = resorted(next.rows, live.work);
    if (rows !== null) next = { ...next, rows, selected: rows[0]?.id ?? null };
  }
  if (input.lineOf !== undefined) {
    // Lines read with another token go with it.
    if (input.apps !== pass.apps) next = withLines({ ...next, lines: {} }, input.lineOf);
    else if (!pass.touched) next = withLines(next, input.lineOf);
  }

  // What a thread needs is read after it lists, and its open questions come and go. The row keeps
  // both, so its kind still finds it once T3 no longer lists it. Its place stays.
  const listedNow = new Map(live.work.map((row) => [row.id, row]));
  const asksNow = (row: InboxRow): InboxRow => {
    const now = listedNow.get(row.id);
    return row.kind !== "thread" ||
      now?.kind !== "thread" ||
      (now.needs === row.needs && now.questions === row.questions)
      ? row
      : { ...row, needs: now.needs, questions: now.questions };
  };
  const rowsNow = next.rows.map(asksNow);
  if (rowsNow.some((row, index) => row !== next.rows[index])) {
    // custom: a line can name a need that a Space snooze has just hidden (tkstang/snooze-needs)
    const lines = { ...next.lines };
    for (const [index, row] of rowsNow.entries()) {
      const before = next.rows[index]!;
      if (row.kind !== "thread" || before.kind !== "thread" || !lines[row.id]) continue;
      if ((row.needs?.length ?? 0) >= (before.needs?.length ?? 0)) continue;
      const line = input.lineOf?.(row);
      if (line) lines[row.id] = line;
      else delete lines[row.id];
    }
    next = { ...next, rows: rowsNow, lines };
  }

  if (next.kind !== null && next.selected !== null) {
    // A thread that turns out to need nothing leaves its kind, and the reader goes on without it.
    const matches = input.matches?.(next) ?? everything;
    const view = viewPass(next, live);
    const current = selectedRow(next, view);
    if (current !== null && current.outcome === null && !matches(current.row))
      next = { ...next, selected: rowAfter(next, view, next.selected, matches)?.row.id ?? null };
  }

  const holding = Object.entries(next.outcomes).filter(([, outcome]) => outcome.holds);
  if (holding.length === 0) return next;
  // Once T3 has agreed that a row is finished, T3 alone says whether it opens again. A Keep also
  // ends when the result turns out to ask something: nothing recorded here may hide that.
  const listed = new Map(
    [...live.work, ...SIDE_IDS.flatMap((id) => live.sides[id])].map((row) => [row.id, row]),
  );
  const agreed = holding.filter(([id, { sent }]) => {
    const row = listed.get(id);
    return row === undefined || (!sent && row.group !== "results");
  });
  if (agreed.length > 0) {
    next = {
      ...next,
      outcomes: {
        ...next.outcomes,
        ...Object.fromEntries(
          agreed.map(([id, outcome]) => [id, { ...outcome, holds: false }] as const),
        ),
      },
    };
  }
  return next;
}

/** A new visit: what was finished before it folds, unless Thomas keeps it unfolded. */
export function enterPass(
  pass: InboxPass,
  live: LiveInbox,
  options: { readonly fold: boolean; readonly matches?: Matches },
): InboxPass {
  const view = viewPass(pass, live);
  const done = view.rows.filter(({ outcome }) => outcome !== null).map(({ row }) => row.id);
  const next = {
    ...pass,
    showDone: false,
    folded: options.fold ? new Set([...pass.folded, ...done]) : new Set<string>(),
  };
  if (pass.selected === null) return next;
  const current = selectedRow(pass, view);
  // Its title may have changed meanwhile, so the filter is asked again.
  if (current !== null && current.outcome === null && (options.matches?.(current.row) ?? true))
    return next;
  return {
    ...next,
    selected: rowAfter(pass, view, pass.selected, options.matches)?.row.id ?? null,
  };
}
