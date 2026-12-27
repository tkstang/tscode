import type { ThreadNeed } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadInboxRow } from "./homeInbox.logic";
import { firstSentence, needsWithRecap, parseRecaps, recapFor, rowLine } from "./homeRecaps.logic";

// Made-up threads and recaps.
const AT = "2026-12-27T12:00:00.000Z";
const row = (change: Partial<ThreadInboxRow> = {}) =>
  ({
    kind: "thread",
    environmentId: "mac",
    threadId: "t1",
    group: "results",
    reason: "finished",
    requestId: null,
    at: AT,
    ...change,
  }) as ThreadInboxRow;
const sent = (change: object = {}, recap: object = {}) => ({
  environmentId: "mac",
  threadId: "t1",
  kind: "finished",
  since: AT,
  recap: { summary: "It works. One test fails.", nextSteps: [], decisions: [], ...recap },
  ...change,
});
const decision = (question: string, label?: string) => ({
  question,
  clearCut: true,
  why: "It can be undone.",
  ...(label === undefined ? {} : { label }),
});
const need = (what: string, change: Partial<ThreadNeed> = {}): ThreadNeed => ({
  kinds: ["decide"],
  time: "under a minute",
  noRush: false,
  what,
  ...change,
});

it("reads what it can of an answer and drops the rest", () => {
  expect(parseRecaps(undefined)).toEqual([]);
  const [recap, ...others] = parseRecaps([
    sent(
      {},
      {
        decisions: [
          { question: "Ship it?" },
          { question: "Now?", clarityReason: "Why not", label: "d2" },
        ],
      },
    ),
    sent({}, { summary: " " }),
    { threadId: "t1" },
    null,
  ]);
  expect(others).toEqual([]);
  expect(recap!.decisions).toEqual([
    { question: "Now?", why: "Why not", clearCut: false, label: "D2" },
  ]);
});

describe("the recap of a row", () => {
  it("is the one of its own run, whatever way the time is written", () => {
    expect(recapFor(row(), parseRecaps([sent({ since: "2026-12-27T12:00:00Z" })]))).toBeDefined();
    expect(recapFor(row(), parseRecaps([sent({ since: "2026-12-27T11:00:00Z" })]))).toBeUndefined();
    expect(recapFor(row(), parseRecaps([sent({ environmentId: "other" })]))).toBeUndefined();
  });

  it("is never another request's, even one raised at the same moment", () => {
    const asks = row({ reason: "input", group: "needs", requestId: "r1" as never });
    expect(
      recapFor(asks, parseRecaps([sent({ kind: "question", requestId: "r2" })])),
    ).toBeUndefined();
    expect(
      recapFor(
        asks,
        parseRecaps([sent({ kind: "question", requestId: "r1", since: "2026-12-27T01:00:00Z" })]),
      ),
    ).toBeDefined();
  });

  it("is never a finished run's on a subagent's question, which lists with the parent's time", () => {
    const child = row({ reason: "input", group: "needs" });
    expect(recapFor(child, parseRecaps([sent()]))).toBeUndefined();
    expect(recapFor(row(), parseRecaps([sent({ kind: "question" })]))).toBeUndefined();
  });

  it("is left out when an earlier report stands in for a quiet check", () => {
    expect(recapFor(row({ reportAt: AT }), parseRecaps([sent()]))).toBeUndefined();
  });
});

describe("a row's line", () => {
  const [recap] = parseRecaps([
    sent({}, { decisions: [{ question: "Friday or Monday?", clarityReason: "Taste" }] }),
  ]);

  it("says what a result did, never that it needs him", () => {
    expect(rowLine(row(), recap)).toEqual({ text: "It works.", recap: true });
    expect(rowLine(row(), undefined)).toBeNull();
  });

  it("uses a blocked thread's own words, and the recap only without them", () => {
    const blocked = (needs?: ThreadNeed[]) => row({ reason: "blocked", group: "needs", needs });
    expect(
      rowLine(
        blocked([
          need("start on Friday", { noRush: true }),
          need("read the plan", { kinds: ["review", "decide"] }),
        ]),
        recap,
      ),
    ).toEqual({
      text: "Under a minute · no rush · Start on Friday · Also: Review + Decide",
      recap: false,
    });
    expect(rowLine(blocked(), recap)).toEqual({ text: "Friday or Monday?", recap: true });
    expect(rowLine(blocked([need("")]), recap)).toEqual({ text: "Friday or Monday?", recap: true });
    expect(rowLine(blocked([need("", { time: null })]), undefined)).toBeNull();
  });

  it("leaves questions, approvals and stops as they are", () => {
    for (const reason of ["input", "approval", "request", "manual", "failed"] as const)
      expect(rowLine(row({ reason }), recap)).toBeNull();
  });

  it("isn't cut at a number, a version or a name", () => {
    expect(firstSentence("Search took 3.5 s on v2.1 of app.js. Now it takes one.")).toBe(
      "Search took 3.5 s on v2.1 of app.js.",
    );
    expect(firstSentence("No full stop here")).toBe("No full stop here");
  });
});

describe("what goes under each need", () => {
  it("is joined by label, in the thread's own order", () => {
    const joined = needsWithRecap(
      [need("run it", { label: "D2" }), need("look first", { label: "D1" })],
      [decision("Run it?", "D2"), decision("Something else?", "D3")],
    );
    expect(joined.map(({ need: { label }, decision }) => [label, decision?.question])).toEqual([
      ["D1", undefined],
      ["D2", "Run it?"],
    ]);
  });

  it("is left out when two needs share a label", () => {
    const twice = [need("one", { label: "D1" }), need("two", { label: "D1" })];
    const joined = needsWithRecap(twice, [decision("Which?", "D1")]);
    expect(joined.every((entry) => entry.decision === undefined)).toBe(true);
  });

  it("is a guess only when there is one of each, and never against a label", () => {
    const one = (label: string | undefined, other: string | undefined) =>
      needsWithRecap([need("go", label ? { label } : {})], [decision("Go?", other)])[0]?.decision
        ?.question;
    expect(one("D1", undefined)).toBe("Go?");
    expect(one("D1", "D2")).toBeUndefined();
    expect(
      needsWithRecap([need("go"), need("stop")], [decision("Go?"), decision("Stop?")]).every(
        (entry) => entry.decision === undefined,
      ),
    ).toBe(true);
  });
});
