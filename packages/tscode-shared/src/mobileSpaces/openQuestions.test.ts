import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isThreadAwaitingUser,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";
import { expect, it } from "vite-plus/test";

import { deriveWaitingForYou } from "../waitingForYou.ts";
import {
  answerMessage,
  answerSelection,
  brokenRetryPicks,
  type Picked,
  type PickGroup,
  closeOutcome,
  isQuestionSnoozed,
  markOpenQuestions,
  type OpenQuestion,
  orderQuestions,
  parseQuestions,
  questionChoices,
  questionsUrl,
  recommendationReason,
  recommendedOption,
  threadsUnder,
} from "./openQuestions.logic.ts";

const raw = (id: string, more: object = {}) => ({
  id,
  revision: 1,
  environmentId: "env",
  threadId: "thread",
  kind: "decide",
  time: "a few minutes",
  question: "Which day?",
  askedAt: "2026-01-01T10:00:00.000Z",
  ...more,
});
const read = (...entries: object[]): readonly OpenQuestion[] =>
  parseQuestions({ v: 1, questions: entries })!.questions;

it("reads Switchboard's list field by field, and drops only what it can't use", () => {
  const list = parseQuestions({
    v: 1,
    truncated: true,
    later: "ignored",
    questions: [
      raw("full", {
        label: "D1",
        noRush: true,
        background: "Two shops.",
        options: [{ name: "Friday", detail: "Sooner." }, { name: "Monday" }, { detail: "?" }],
        recommendation: "Monday.",
        changedAt: "2026-01-01T11:00:00.000Z",
      }),
      raw("later-time", { time: "an hour" }),
      raw("other-kind", { kind: "guess" }),
      raw("no-revision", { revision: "1" }),
      raw("twice"),
      raw("twice", { threadId: "other" }),
      raw("twice-once-broken"),
      { id: "twice-once-broken" },
      { id: "bare" },
      null,
    ],
  })!;
  expect(list.truncated).toBe(true);
  expect(
    parseQuestions({ v: 1, questions: [raw("other-kind", { kind: "guess" })] })?.truncated,
  ).toBe(true);
  expect(list.questions).toMatchObject([
    {
      id: "full",
      label: "D1",
      noRush: true,
      options: [
        { name: "Friday", detail: "Sooner." },
        { name: "Monday", detail: null },
      ],
    },
    { id: "later-time", time: null, noRush: false, options: [] },
  ]);
  expect(parseQuestions({ v: 2, questions: [] })).toBeNull();
  expect(parseQuestions("<html>")).toBeNull();
});

it("only snoozes through a valid future time, even if the list stays unchanged", () => {
  const [later, broken] = read(
    raw("later", { snoozedUntil: "2026-01-01T12:00:00+01:00" }),
    raw("broken", { snoozedUntil: "2099" }),
  );
  const wake = Date.parse("2026-01-01T11:00:00Z");
  expect(isQuestionSnoozed(later!, wake - 1)).toBe(true);
  expect(isQuestionSnoozed(later!, wake)).toBe(false);
  expect(broken!.snoozedUntil).toBeNull();
});

it("asks at the saved address only", () => {
  expect(questionsUrl(" https://host.invalid/base/?x=1#y ")).toBe(
    "https://host.invalid/base/reader/needs-you",
  );
  expect(questionsUrl("file:///etc")).toBeUndefined();
  expect(questionsUrl("")).toBeUndefined();
});

it("puts what work waits on first, then the quickest, then the longest wait", () => {
  const questions = read(
    raw("relaxed", { time: "under a minute", noRush: true }),
    raw("long", { time: "10+ minutes" }),
    raw("newer", { time: "under a minute", askedAt: "2026-01-02T00:00:00.000Z" }),
    raw("older", { time: "under a minute" }),
    raw("unsaid", { time: undefined }),
  );
  expect(orderQuestions(questions).map(({ id }) => id)).toEqual([
    "older",
    "newer",
    "long",
    "unsaid",
    "relaxed",
  ]);
});

it("marks a recommended option only where the recommendation starts with its name", () => {
  const options = [{ name: "Monday" }, { name: "Monday evening" }, { name: "Friday" }];
  const recommended = (recommendation: string) =>
    recommendedOption(read(raw("q", { options, recommendation }))[0]!);
  expect(recommended("monday, since the shop is open")).toBe("Monday");
  expect(recommended("Monday evening.")).toBe("Monday evening");
  expect(recommended("Not Friday")).toBeNull();
  expect(recommended("Fridays are full")).toBeNull();
  const reason = (recommendation: string) =>
    recommendationReason(read(raw("q", { options, recommendation }))[0]!);
  expect(reason("monday, since the shop is open")).toBe("Since the shop is open");
  expect(reason("Monday evening.")).toBeNull();
  expect(reason("Monday - then we know")).toBe("then we know");
  expect(reason("Monday: -30% visitors")).toBe("-30% visitors");
  expect(reason("Monday, iOS ships then")).toBe("iOS ships then");
  expect(reason("Not Friday")).toBeNull();
  expect(questionChoices(read(raw("q", { kind: "do" }))[0]!)).toEqual([
    { name: "Done", detail: null },
  ]);
  expect(questionChoices(read(raw("q"))[0]!)).toEqual([]);
});

it("quotes each question over its answer", () => {
  expect(
    answerMessage([
      { question: { label: "D1", question: "Which day?\nIt can move." }, answer: " Monday " },
      { question: { label: null, question: "Sign in" }, answer: "Done" },
    ]),
  ).toBe("> D1: Which day?\n> It can move.\n\nMonday\n\n> Sign in\n\nDone");
});

it("repeats a close only where that can help", () => {
  expect(closeOutcome(409, { code: "answer-uncertain" })).toBe("retry");
  expect([200, 404, 409, 400, 401, 408, 500, 503].map((status) => closeOutcome(status))).toEqual([
    "closed",
    "closed",
    "open",
    "open",
    "retry",
    "retry",
    "retry",
    "retry",
  ]);
});

it("finds the threads under a lead at any depth, also when links lead in a circle", () => {
  const parents: Record<string, string> = { a: "lead", b: "a", c: "other", x: "y", y: "x" };
  expect(threadsUnder("lead", ["a", "b", "c", "x", "z"], (key) => parents[key] ?? null)).toEqual([
    "a",
    "b",
  ]);
});

it("a thread with open questions waits on the user once, also when settled or asked in its reply", () => {
  const shell = {
    environmentId: "env",
    id: "thread",
    projectId: "project",
    archivedAt: null,
    deletedAt: null,
    settledOverride: "settled",
    settledAt: "2026-01-01T09:00:00.000Z",
    lineage: { rootThreadId: "thread", parentThreadId: null, relationshipToParent: null },
    runtime: null,
    latestRun: null,
    source: {},
    replyAsks: true,
    replyAsksInPlace: true,
    replyNeeds: [{ kinds: ["do"], time: null, noRush: false, what: "the same" }],
  } as unknown as EnvironmentThreadShell;
  const questions = read(raw("q", { label: "D1" }));
  const marked = markOpenQuestions(shell, questions);
  expect(marked.replyNeeds).toEqual([
    { kinds: ["decide"], time: "a few minutes", noRush: false, what: "Which day?", label: "D1" },
  ]);
  expect(isThreadAwaitingUser(marked)).toBe(true);
  // The same object while nothing changed, or every row would draw again.
  expect(markOpenQuestions(shell, questions)).toBe(marked);
  expect(markOpenQuestions(shell, [])).toBe(shell);

  const sections = (thread: EnvironmentThreadShell) => {
    const { needsInputThreads, settledThreads, activePlaces } = partitionThreadList({
      threads: [thread],
      now: "2026-01-02T00:00:00.000Z",
      needsInputEnabled: true,
    });
    return [needsInputThreads.length, settledThreads.length, activePlaces.length];
  };
  expect(sections(marked)).toEqual([1, 0, 0]);
  expect(sections(shell)).toEqual([0, 1, 0]);

  // Home lists it once as well, waiting since it was asked.
  const home = (thread: EnvironmentThreadShell) =>
    deriveWaitingForYou([thread], { now: "2026-01-02T00:00:00.000Z" }).map(({ reason, since }) => [
      reason,
      since,
    ]);
  expect(home(marked)).toEqual([["blocked", "2026-01-01T10:00:00.000Z"]]);
  expect(home(shell)).toEqual([]);
});

it("excludes unconfirmed answers from the panel and retries only the original message in order", () => {
  const questions = read(raw("a"), raw("b"));
  const a = { revision: 1, threadKey: "env:thread", pick: { option: "Monday" } };
  const b = { revision: 1, threadKey: "env:thread", pick: { words: "Friday" } };
  const picks = { a, b };
  const uncertain = new WeakMap<Picked, PickGroup>();
  const original = new Map<string, Picked>([["a", a]]);
  uncertain.set(a, original);
  expect(answerSelection(questions, picks, uncertain).map((item) => item.answer)).toEqual([
    "Friday",
  ]);
  expect(answerSelection(questions, picks, uncertain, original).map((item) => item.answer)).toEqual(
    ["Monday"],
  );
  const together = new Map<string, Picked>([
    ["a", a],
    ["b", b],
  ]);
  expect(answerSelection(questions, picks, uncertain, together)).toEqual([]);
  uncertain.set(a, together);
  uncertain.set(b, together);
  expect(
    answerSelection([...questions].reverse(), picks, uncertain, together).map(
      (item) => item.answer,
    ),
  ).toEqual(["Monday", "Friday"]);
  expect(answerSelection(questions.slice(1), picks, uncertain, together)).toEqual([]);
  expect(answerSelection(questions, { ...picks, b: { ...b } }, uncertain, together)).toEqual([]);
});

it("releases a broken retry group without turning any of it into a new answer", () => {
  const make = (words: string) => ({ revision: 1, threadKey: "env:thread", pick: { words } });
  const picks = { a: make("Monday"), b: make("Friday"), c: make("Tuesday") };
  const group = new Map([
    ["a", picks.a],
    ["b", picks.b],
  ] as const);
  const uncertain = new WeakMap<Picked, PickGroup>([
    [picks.a, group],
    [picks.b, group],
  ]);
  const dropped = (items: readonly OpenQuestion[]) =>
    brokenRetryPicks(picks, uncertain, new Map([["env:thread", items]]));
  expect(dropped(read(raw("a"), raw("b"))).size).toBe(0);
  for (const items of [read(raw("b")), read(raw("a", { revision: 2 }), raw("b"))]) {
    const removed = dropped(items);
    expect(removed).toEqual(group);
    const remaining = Object.fromEntries(Object.entries(picks).filter(([id]) => !removed.has(id)));
    expect(answerSelection(items, remaining, uncertain)).toEqual([]);
    expect(
      answerSelection(items, { ...remaining, b: make("Saturday") }, uncertain)[0]?.answer,
    ).toBe("Saturday");
  }
});
