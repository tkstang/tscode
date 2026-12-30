import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  type InboxRow,
  type LiveInbox,
  needsKind,
  type SideId,
  type ThreadInboxRow,
} from "./homeInbox.logic";
import {
  admitArrivals,
  EMPTY_PASS,
  enterPass,
  filterPass,
  finishRow,
  type InboxFilter,
  type InboxPass,
  isSuperseded,
  openSide,
  reopenRow,
  restartCards,
  showCards,
  stepPass,
  syncPass,
  tallyPass,
  viewPass,
  withLines,
} from "./homeInboxPass.logic";

const NOW = "2026-12-10T12:00:00.000Z";
const RANK = { needs: 0, stopped: 4, results: 5, working: 0, snoozed: 0, kept: 0 } as const;

/** `name` is the thread, `version` its run or request. A higher `minutes` is a longer wait. */
function row(
  name: string,
  group: keyof typeof RANK,
  minutes = 0,
  version = "1",
  old = false,
): ThreadInboxRow {
  return {
    kind: "thread",
    id: `${name}|${version}`,
    key: name,
    title: name,
    group,
    rank: RANK[group],
    at: new Date(Date.parse(NOW) - minutes * 60_000).toISOString(),
    old,
    runId: version,
    requestId: null,
    reason: group === "needs" ? "input" : group === "stopped" ? "failed" : "finished",
  } as unknown as ThreadInboxRow;
}

function inbox(
  work: ReadonlyArray<InboxRow>,
  options: {
    readonly sides?: Partial<Record<SideId, ReadonlyArray<ThreadInboxRow>>>;
    /** Threads as they are now, by name, with the run they are on. */
    readonly threads?: Readonly<Record<string, Partial<EnvironmentThreadShell>>>;
  } = {},
): LiveInbox {
  const shells = new Map(
    Object.entries({
      ...Object.fromEntries(
        work.map((item) => [
          item.key,
          { latestRun: { runId: item.kind === "thread" ? item.runId : null } },
        ]),
      ),
      ...options.threads,
    }).map(([key, thread]) => [
      key,
      { archivedAt: null, deletedAt: null, runtime: null, latestRun: null, ...thread },
    ]),
  );
  return {
    work,
    sides: { working: [], snoozed: [], kept: [], ...options.sides },
    threads: shells as unknown as LiveInbox["threads"],
    now: NOW,
  };
}

const SOURCES = { sources: ["mac"], apps: "mixed" };
const begin = (live: LiveInbox): InboxPass => syncPass(EMPTY_PASS, live, SOURCES);
const used = (live: LiveInbox): InboxPass => ({ ...begin(live), touched: true });
const shown = (pass: InboxPass, live: LiveInbox) =>
  viewPass(pass, live).rows.map(({ row: { id }, outcome }) => (outcome ? `${id} ${outcome}` : id));
const total = (pass: InboxPass, live: LiveInbox) => {
  const { here, arrivals } = viewPass(pass, live);
  return [here.needs + here.stopped + here.results + here.apps, arrivals.length];
};
const KEPT = { label: "Kept", holds: true, sent: false };
const ANSWERED = { label: "Answered", holds: true, sent: true };

const question = row("question", "needs", 30);
const failed = row("failed", "stopped", 20);
const fresh = row("fresh", "results", 5);
const older = row("older", "results", 50);
const everything = [question, failed, fresh, older];

describe("a held list", () => {
  it("keeps a row that finished elsewhere in place, and the reader on it", () => {
    const pass = used(inbox(everything));
    const live = inbox([failed, fresh, older], {
      threads: { question: { latestRun: { runId: "1" } as never } },
    });
    const next = syncPass(pass, live, SOURCES);
    expect(shown(next, live)).toEqual([
      "question|1 No longer waiting",
      "failed|1",
      "fresh|1",
      "older|1",
    ]);
    expect(next.selected).toBe("question|1");
    expect(total(next, live)).toEqual([3, 0]);
  });

  it("keeps new work out, a newer question on a listed thread included, and counts both", () => {
    const pass = used(inbox(everything));
    const again = row("question", "needs", 1, "2");
    const live = inbox([again, row("other", "needs", 2), failed, fresh, older]);
    const next = syncPass(pass, live, SOURCES);
    expect(shown(next, live)[0]).toBe("question|1 No longer waiting");
    expect(total(next, live)).toEqual([3, 2]);
    // Nothing done to the old row may reach the newer question.
    expect(isSuperseded(question, live)).toBe(true);
    expect(isSuperseded(failed, live)).toBe(false);
  });

  it("moves a result that turns out to ask something up, until the list is used", () => {
    const read = { sources: ["mac"], apps: "" };
    const result = row("asks", "results", 5);
    const before = inbox([row("failed", "stopped"), row("other", "results"), result]);
    const after = inbox([{ ...result, group: "needs", rank: 2 }, ...before.work.slice(0, 2)]);
    const fresh = syncPass(EMPTY_PASS, before, read);
    const names = (pass: InboxPass) => viewPass(pass, after).rows.map((entry) => entry.row.key);
    const moved = syncPass(fresh, after, read);
    expect(names(moved)).toEqual(["asks", "failed", "other"]);
    expect(moved.selected).toBe("asks|1");
    expect(names(syncPass({ ...fresh, touched: true }, after, read))).toEqual([
      "failed",
      "other",
      "asks",
    ]);
  });

  it("re-sorts for a machine's first answer only until the list is used", () => {
    const first = inbox([fresh]);
    const both = inbox([question, fresh]);
    const two = { ...SOURCES, sources: ["mac", "server"] };
    const untouched = syncPass(begin(first), both, two);
    expect(shown(untouched, both)).toEqual(["question|1", "fresh|1"]);
    expect(untouched.selected).toBe("question|1");
    const inUse = syncPass(used(first), both, two);
    expect(shown(inUse, both)).toEqual(["fresh|1"]);
    expect(total(inUse, both)).toEqual([1, 1]);
    // The same machine's later news never re-sorts it.
    expect(shown(syncPass(begin(first), both, SOURCES), both)).toEqual(["fresh|1"]);
  });
});

describe("a row's line of text", () => {
  const says = (words: Record<string, string>) => (item: InboxRow) =>
    words[item.key] === undefined ? null : { text: words[item.key]!, recap: true };

  it("waits for the next visit once the list is used, so nothing below it moves", () => {
    const live = inbox([question, fresh]);
    const early = { ...SOURCES, lineOf: says({ fresh: "Done" }) };
    const late = { ...SOURCES, lineOf: says({ fresh: "Done", question: "Late" }) };
    const pass = syncPass(EMPTY_PASS, live, early);
    expect(Object.keys(pass.lines)).toEqual(["fresh|1"]);
    // Nothing changed, so the page has nothing to draw again.
    expect(syncPass(pass, live, early)).toBe(pass);
    expect(Object.keys(syncPass(pass, live, late).lines)).toEqual(["question|1", "fresh|1"]);
    const inUse = { ...pass, touched: true };
    expect(syncPass(inUse, live, late).lines).toBe(pass.lines);
    expect(Object.keys(withLines(inUse, late.lineOf).lines)).toEqual(["question|1", "fresh|1"]);
  });

  it("stays on a finished row, and leaves an open one it no longer holds for", () => {
    const live = inbox([question, fresh]);
    const pass = used(live);
    const told = withLines(pass, says({ fresh: "Done" }));
    expect(withLines(told, () => undefined)).toBe(told);
    expect(withLines(told, () => null).lines).toEqual({});
    expect(syncPass(told, live, { ...SOURCES, apps: "new", lineOf: () => null }).lines).toEqual({});
  });
});

describe("showing one kind of need", () => {
  const only: InboxFilter = { query: "", kind: "approve" };
  const live = inbox(everything);
  const matches = (item: InboxRow) => item.key === "question" || item.key === "fresh";
  const chosen = filterPass(used(live), live, only, matches);

  it("walks only that kind", () => {
    expect([chosen.kind, chosen.selected]).toEqual(["approve", "question|1"]);
    expect(stepPass(chosen, viewPass(chosen, live), 1, matches).selected).toBe("fresh|1");
  });

  it("ends when the new work taken in is another kind, so the reader's row is always listed", () => {
    const other = row("other", "needs", 2);
    const next = inbox([other, ...everything]);
    const one = new Set(["other"]);
    expect(admitArrivals(chosen, next)).toMatchObject({ kind: null, selected: "other|1" });
    expect(admitArrivals(chosen, next, one, matches)).toMatchObject({ kind: null });
    expect(admitArrivals(chosen, next, one, () => true)).toMatchObject(only);
  });

  it("still finds a row whose needs were read after it was listed, once it is finished", () => {
    const needs = [{ kinds: ["approve"], time: null, noRush: false, what: "go" }] as const;
    const pass = used(live);
    const told = inbox(everything.map((item) => (item === fresh ? { ...item, needs } : item)));
    const read = syncPass(pass, told, SOURCES);
    const after = inbox([question, failed, older]);
    const entry = viewPass(read, after).rows.find(({ row: { key } }) => key === "fresh")!;
    expect([entry.outcome === null, needsKind(entry.row, "approve")]).toEqual([false, true]);
    expect(shown(read, told)).toEqual(shown(pass, live));
    expect(syncPass(read, told, SOURCES)).toBe(read);
  });

  it("moves the reader on when its thread turns out not to need that", () => {
    const still = { ...SOURCES, matches: () => (item: InboxRow) => item.key === "fresh" };
    expect(syncPass(chosen, live, still).selected).toBe("fresh|1");
    expect(syncPass(chosen, live, { ...SOURCES, matches: () => () => false }).selected).toBeNull();
  });
});

describe("taking in new work", () => {
  it("puts it at its place without reordering what is there, and selects it", () => {
    const pass = used(inbox([older, question]));
    const live = inbox([failed, question, fresh, older]);
    const next = admitArrivals(pass, live);
    const order = shown(next, live);
    expect(order.indexOf("older|1")).toBeLessThan(order.indexOf("question|1"));
    expect(order).toHaveLength(4);
    expect(next.selected).toBe("failed|1");
    expect(total(next, live)).toEqual([4, 0]);
  });

  it("lists a thread once: its newer work replaces the finished row", () => {
    const pass = used(inbox(everything));
    const live = inbox([row("fresh", "results", 0, "2"), question, failed, older]);
    expect(shown(admitArrivals(pass, live), live)).toEqual([
      "question|1",
      "failed|1",
      "fresh|2",
      "older|1",
    ]);
    // Asked for from the row itself, it takes that row's place.
    const inPlace = admitArrivals(
      used(inbox([fresh, question])),
      inbox([row("fresh", "results", 0, "2"), question]),
      new Set(["fresh"]),
    );
    expect(inPlace.rows.map(({ id }) => id)).toEqual(["fresh|2", "question|1"]);
  });
});

it("drops other apps' rows once they are read with another token", () => {
  const app = { ...row("app", "needs"), kind: "app", runId: undefined } as unknown as InboxRow;
  const before = inbox([app, fresh]);
  const pass = used(before);
  const after = inbox([fresh]);
  expect(shown(syncPass(pass, after, SOURCES), after)).toHaveLength(2);
  const changed = syncPass(pass, after, { ...SOURCES, apps: "mixed:1" });
  expect(shown(changed, after)).toEqual(["fresh|1"]);
  expect(changed.selected).toBe("fresh|1");
});

describe("working through it", () => {
  it("moves the reader to the next open row, then back to what was skipped", () => {
    const live = inbox(everything);
    let pass: InboxPass = { ...used(live), selected: "fresh|1" };
    pass = finishRow(pass, live, "fresh|1", KEPT);
    expect(pass.selected).toBe("older|1");
    expect(shown(pass, live)[2]).toBe("fresh|1 Kept");
    pass = finishRow(pass, live, "older|1", KEPT);
    expect(pass.selected).toBe("question|1");
    pass = finishRow(finishRow(pass, live, "question|1", ANSWERED), live, "failed|1", KEPT);
    expect(pass.selected).toBeNull();
    expect(total(pass, live)).toEqual([0, 0]);
  });

  it("leaves the reader alone when a send ends after it moved on", () => {
    const live = inbox(everything);
    const pass = { ...used(live), selected: "older|1" };
    expect(finishRow(pass, live, "question|1", ANSWERED).selected).toBe("older|1");
  });

  it("reopens an undone row in its place once T3 lists it again", () => {
    const live = inbox([fresh, older]);
    const kept = finishRow(used(live), live, "fresh|1", KEPT);
    // Before T3 has agreed, only the undo itself reopens it.
    expect(shown(syncPass(kept, live, SOURCES), live)).toEqual(["fresh|1 Kept", "older|1"]);
    expect(shown(reopenRow(kept, "fresh|1"), live)).toEqual(["fresh|1", "older|1"]);
    const read = inbox([older], { threads: { fresh: { latestRun: { runId: "1" } as never } } });
    const agreed = syncPass(kept, read, SOURCES);
    expect(shown(agreed, read)).toEqual(["fresh|1 Kept", "older|1"]);
    expect(shown(syncPass(agreed, live, SOURCES), live)).toEqual(["fresh|1", "older|1"]);
  });

  it("lets a late question win over a Keep, whether or not it was read", () => {
    const live = inbox([fresh, older]);
    const kept = finishRow(used(live), live, "fresh|1", KEPT);
    const asks = inbox([{ ...fresh, group: "needs", rank: 2, reason: "blocked" }, older]);
    const next = syncPass(kept, asks, SOURCES);
    expect(shown(next, asks)).toEqual(["fresh|1", "older|1"]);
    expect(viewPass(next, asks).here.needs).toBe(1);
    // One held as an old result leaves the fold with it.
    const folded = used(inbox([{ ...fresh, old: true }, older]));
    expect(viewPass(syncPass(folded, asks, SOURCES), asks).rows[0]!.row.old).toBe(false);
    // An answer already sent still holds, although T3 lists the request a moment longer.
    const sent = finishRow(used(asks), asks, "fresh|1", ANSWERED);
    expect(shown(syncPass(sent, asks, SOURCES), asks)[0]).toBe("fresh|1 Answered");
  });

  it("walks past finished rows and opens the old results when it reaches them", () => {
    const old = row("ancient", "results", 60 * 24 * 9, "1", true);
    const live = inbox([question, failed, fresh, old]);
    let pass = finishRow({ ...used(live), selected: "question|1" }, live, "failed|1", KEPT);
    pass = stepPass(pass, viewPass(pass, live), 1);
    expect([pass.selected, pass.showOld]).toEqual(["fresh|1", false]);
    pass = stepPass(pass, viewPass(pass, live), 1);
    expect([pass.selected, pass.showOld]).toEqual(["ancient|1", true]);
    expect(stepPass(pass, viewPass(pass, live), 1).selected).toBe("ancient|1");
  });

  it("keeps a result out of the week-old fold once it is listed", () => {
    const pass = used(inbox([fresh, older]));
    const aged = inbox([fresh, { ...older, old: true }]);
    expect(viewPass(syncPass(pass, aged, SOURCES), aged).rows[1]?.row.old).toBe(false);
  });

  it("holds an open section still too", () => {
    const busy = row("busy", "working");
    const before = inbox([fresh], { sides: { working: [busy, row("busy-2", "working")] } });
    const pass = openSide(used(before), before, "working");
    expect(pass.selected).toBe("busy|1");
    const after = inbox([row("busy", "needs", 0, "asks"), fresh], {
      sides: { working: [row("busy-3", "working"), row("busy-2", "working")] },
      threads: { busy: { latestRun: { runId: "2" } as never } },
    });
    const side = viewPass(syncPass(pass, after, SOURCES), after).sides[0]!;
    expect(side.rows.map((item) => [item.row.id, item.outcome])).toEqual([
      ["busy|1", "Needs you"],
      ["busy-2|1", null],
    ]);
    expect([side.count, side.added]).toEqual([2, 1]);
  });

  it("finds a folded thread by filter and keeps it in the reader after", () => {
    const live = inbox([question], { sides: { kept: [row("saved", "kept")] } });
    const matches = (item: InboxRow) => item.title.includes("saved");
    const found = filterPass(used(live), live, { query: "saved", kind: null }, matches);
    expect(found.selected).toBe("saved|1");
    const cleared = filterPass(found, live, { query: "", kind: null }, () => true);
    expect(cleared.selected).toBe("saved|1");
    expect(cleared.sides.kept.open).toBe(true);
    // With nothing else in its section, the reader goes back to the work list.
    expect(finishRow(cleared, live, "saved|1", null).selected).toBe("question|1");
    // Taking in everything ends the search, so the row it selects is on screen.
    const more = inbox([question, failed], { sides: live.sides });
    const admitted = admitArrivals(found, more);
    expect([admitted.query, admitted.selected]).toEqual(["", "failed|1"]);
  });
});

describe("the next visit", () => {
  const live = inbox(everything);
  const pass = finishRow({ ...used(live), selected: "question|1" }, live, "question|1", ANSWERED);

  it("folds what was finished", () => {
    const view = viewPass(enterPass(pass, live, { fold: true }), live);
    expect(view.done.map((item) => item.row.id)).toEqual(["question|1"]);
    expect(view.rows).toHaveLength(3);
  });

  it("leaves it in place when Thomas chose that", () => {
    const view = viewPass(enterPass(pass, live, { fold: false }), live);
    expect(view.done).toEqual([]);
    expect(view.rows).toHaveLength(4);
  });
});

describe("as cards", () => {
  const live = inbox(everything);
  const cards = (selected: string) => ({ ...used(live), full: true, selected });
  const step = (pass: InboxPass, by: -1 | 1) => stepPass(pass, viewPass(pass, live), by);

  it("ends after what waits, before the unread results, and goes back to the last card", () => {
    const end = step(step(cards("question|1"), 1), 1);
    expect(end.selected).toBeNull();
    expect(step(end, 1)).toBe(end);
    expect(step(end, -1).selected).toBe("failed|1");
    const results = restartCards(end, viewPass(end, live), ({ group }) => group === "results");
    expect(results.selected).toBe("fresh|1");
    expect(step(results, -1).selected).toBe("fresh|1");
    expect(step(step(results, 1), 1).selected).toBeNull();
  });

  it("goes to the end after the last answer, although one was skipped, and counts both", () => {
    const pass = finishRow(cards("failed|1"), live, "failed|1", ANSWERED);
    expect(pass.selected).toBeNull();
    expect(tallyPass(pass, viewPass(pass, live))).toEqual({
      answered: 1,
      snoozed: 0,
      settled: 0,
      kept: 0,
      open: 1,
      unread: 2,
    });
    // Under a filter the page counts and offers only what the filter shows.
    const matches = ({ key }: InboxRow) => key === "failed" || key === "older";
    expect(tallyPass(pass, viewPass(pass, live), matches)).toMatchObject({ open: 0, unread: 1 });
    // The last card is done, so back is the one before it, and the list opens on what is left.
    expect(step(pass, -1).selected).toBe("question|1");
    expect(showCards(pass, viewPass(pass, live), false).selected).toBe("question|1");
  });

  it("keeps the walk that ended after a new visit, and counts a section's own rows", () => {
    const read = finishRow(cards("older|1"), live, "older|1", KEPT);
    const again = enterPass(read, live, { fold: true });
    expect(viewPass(again, live).done.map(({ row: { id } }) => id)).toEqual(["older|1"]);
    expect(step(again, -1).selected).toBe("fresh|1");

    const working = inbox(everything, { sides: { working: [row("busy", "working")] } });
    const side = { ...openSide(used(working), working, "working"), full: true };
    const end = stepPass(side, viewPass(side, working), 1);
    expect(end.selected).toBeNull();
    expect(tallyPass(end, viewPass(end, working))).toMatchObject({ open: 1, unread: 0 });
  });
});

it("removes a remotely held question from the open pass and restores its place on Wake", () => {
  const second = row("second", "needs");
  const pass = used(inbox([question, failed]));
  const cards = {
    ...used(inbox([question, failed, fresh, older])),
    selected: fresh.id,
    full: true,
  };
  const remaining = { ...inbox([question, failed, older]), heldKeys: new Set([fresh.key]) };
  expect(syncPass(cards, remaining, SOURCES).selected).toBe(older.id);
  const middle = { ...used(inbox([question, second, failed])), selected: second.id, full: true };
  expect(
    syncPass(middle, { ...inbox([question, failed]), heldKeys: new Set([second.key]) }, SOURCES)
      .selected,
  ).toBe(failed.id);
  // A saved line must not go on naming a need that a snooze took out of a report.
  const need = (what: string) => ({ kinds: ["do" as const], time: null, noRush: false, what });
  const report = (...needs: string[]) => ({ ...question, needs: needs.map(need) });
  const lineOf = (from: InboxRow) => ({
    text: (from.kind === "thread" && from.needs?.[0]?.what) || "",
    recap: false,
  });
  const told = withLines(used(inbox([report("Pick colors", "Check binding")])), lineOf);
  const cut = syncPass(told, inbox([report("Check binding")]), { ...SOURCES, lineOf });
  expect(cut.lines[question.id]?.text).toBe("Check binding");

  const quiet = { ...inbox([failed]), heldKeys: new Set([question.key]) };
  const moved = syncPass(pass, quiet, SOURCES);
  expect(moved.selected).toBe(failed.id);
  expect(shown(pass, quiet)).toEqual([failed.id]);
  expect(total(moved, quiet)).toEqual([1, 0]);
  expect(shown(moved, inbox([question, failed]))).toEqual([question.id, failed.id]);
});
