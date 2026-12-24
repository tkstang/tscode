import { describe, expect, it } from "vite-plus/test";

import {
  deriveReaderRows,
  parseReaderAnswer,
  pruneHiddenSessions,
  type ReaderAnswer,
  readerNotes,
  readerUrl,
} from "./homeReader.logic";

// Made-up sessions; no real titles, machines or hosts.
const answer = (sessions: ReadonlyArray<object>, extra: object = {}): ReaderAnswer =>
  parseReaderAnswer({
    v: 1,
    generatedAt: "2026-12-21T12:00:00Z",
    sessions,
    warnings: [],
    ...extra,
  })!;

describe("parseReaderAnswer", () => {
  it("keeps only sessions that ask or finished, and refuses other versions", () => {
    const parsed = answer([
      { id: "a", app: "orca", title: "Ask", machine: "Mac A", kind: "question" },
      { id: "b", app: "superengineering", title: "", kind: "finished" },
      { id: "c", app: "orca", title: "Broke", kind: "failed" },
      { id: "d", app: "t3code", title: "Not ours", kind: "question" },
      { app: "orca", title: "No id", kind: "approval" },
    ]);
    expect(parsed.sessions.map((s) => [s.id, s.title])).toEqual([
      ["a", "Ask"],
      ["b", "Untitled"],
    ]);
    expect(parseReaderAnswer({ v: 2, sessions: [] })).toBeNull();
  });
});

describe("deriveReaderRows", () => {
  const sessions = answer([
    { id: "late", app: "orca", title: "Late", kind: "request", since: "2026-12-21T11:00:00Z" },
    { id: "done", app: "orca", title: "Done", kind: "finished", since: "2026-12-21T09:00:00Z" },
    { id: "early", app: "orca", title: "Early", kind: "approval", since: "2026-12-21T08:00:00Z" },
    { id: "none", app: "orca", title: "No time", kind: "question", stale: true },
  ]);
  const rows = (placement: "mixed" | "own" | "hidden", unreachable = false) =>
    deriveReaderRows(sessions, { placement, hidden: {}, unreachable });

  it("places asking sessions in Needs you and finished ones in Ready, longest wait first", () => {
    expect(rows("mixed").map((r) => [r.session.id, r.section])).toEqual([
      ["early", "needs"],
      ["late", "needs"],
      ["none", "needs"],
      ["done", "ready"],
    ]);
    expect(new Set(rows("own").map((r) => r.section))).toEqual(new Set(["apps"]));
    expect(rows("hidden")).toEqual([]);
  });

  it("dims stale rows, and every row while Switchboard isn't answering", () => {
    expect(
      rows("mixed")
        .filter((r) => r.dimmed)
        .map((r) => r.session.id),
    ).toEqual(["none"]);
    expect(rows("mixed", true).every((r) => r.dimmed)).toBe(true);
  });
});

describe("hiding a session until it changes", () => {
  const first = answer([
    { id: "a", app: "orca", title: "A", kind: "question", since: "2026-12-21T08:00:00Z" },
  ]);
  const hidden = { a: "question|2026-12-21T08:00:00Z" };
  const shown = (current: ReaderAnswer, keep: Record<string, string>) =>
    deriveReaderRows(current, { placement: "mixed", hidden: keep, unreachable: false }).map(
      (r) => r.session.id,
    );

  it("stays hidden until its kind or time changes", () => {
    expect(shown(first, hidden)).toEqual([]);
    const asksAgain = answer([
      { id: "a", app: "orca", title: "A", kind: "question", since: "2026-12-21T10:00:00Z" },
    ]);
    expect(shown(asksAgain, pruneHiddenSessions(hidden, asksAgain))).toEqual(["a"]);
  });

  it("shows again after it leaves the list and comes back, unless the list was cut off", () => {
    expect(pruneHiddenSessions(hidden, answer([]))).toEqual({});
    expect(pruneHiddenSessions(hidden, answer([], { truncated: true }))).toEqual(hidden);
  });
});

it("readerUrl appends the route to http(s) endpoints only", () => {
  expect(readerUrl("https://owner.example.ts.net:8443/")).toBe(
    "https://owner.example.ts.net:8443/reader/home",
  );
  expect(readerUrl("ftp://owner.example")).toBeUndefined();
});

// Switchboard's reader sends this code when it read the app but not every session in it.
it("a partly read app isn't called unread, and may be out of date only with an older read", () => {
  const partial = { code: "partial-read", app: "superengineering" };
  const notes = readerNotes({
    answer: answer([], {
      warnings: [
        { ...partial, machine: "Mac A" },
        { ...partial, machine: "Mac B", lastOkAt: "2026-12-21T11:00:00Z" },
        { code: "timeout", app: "orca", machine: "Mac A" },
      ],
    }),
    failure: null,
    answeredAt: null,
    formatTime: String,
  });
  expect(notes).toEqual([
    "Some super.engineering sessions on the Mac A couldn’t be read fully.",
    "Some super.engineering sessions on the Mac B couldn’t be read fully. Its rows may be out of date.",
    "Couldn’t read Orca on the Mac A. Its rows may be out of date.",
  ]);
});
