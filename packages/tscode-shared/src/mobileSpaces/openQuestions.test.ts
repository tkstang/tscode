import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isThreadAwaitingUser,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";
import { expect, it } from "vite-plus/test";

import {
  createQuestionPickGuard,
  sendAnswerGroups,
  panelAnswersOnPick,
  type PanelAnswers,
} from "./allOptionsPicked.ts";
import { leadQuestions, mainQuestions, readListedNeeds } from "./listedNeeds.ts";
import { questionMetas, type MetaEntry } from "../metasView.ts";
import { deriveWaitingForYou } from "../waitingForYou.ts";
import {
  answerMessage,
  answerSelection,
  brokenRetryPicks,
  checkAnswerGroup,
  createAnswerDelivery,
  createAnswerWarnings,
  createQuestionReads,
  type Picked,
  type PickGroup,
  closeOutcome,
  groupQuestions,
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
        brief: "One shop closes early.",
        options: [{ name: "Friday", detail: "Sooner." }, { name: "Monday" }, { detail: "?" }],
        recommendation: "Monday.",
        changedAt: "2026-01-01T11:00:00.000Z",
      }),
      raw("later-time", { time: "an hour", brief: { bad: true } }),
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
      brief: "One shop closes early.",
      label: "D1",
      noRush: true,
      options: [
        { name: "Friday", detail: "Sooner." },
        { name: "Monday", detail: null },
      ],
    },
    { id: "later-time", time: null, noRush: false, options: [], brief: null },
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

it("a failed poll sends the next pick back for a fresh read, but explicit Send works offline", async () => {
  let online = true;
  const changes: boolean[] = [];
  const reads = createQuestionReads(
    () => "reader",
    async () => online,
    (fresh) => changes.push(fresh),
  );
  await reads.once();
  expect(reads.beforeReply(true)).toBe(true);
  online = false;
  await reads.once();
  expect(reads.beforeReply(false)).toBe(true);
  expect(await reads.beforeReply(true)).toBe(false);
  online = true;
  expect(await reads.beforeReply(true)).toBe(true);
  // The same questions can come back after a failure or a foreground transition.
  reads.reset();
  expect(changes).toEqual([true, false, true, false]);
});

it("a send in progress joins the new foreground poll and ignores the late one", async () => {
  const started = Promise.withResolvers<void>();
  const old = Promise.withResolvers<boolean>();
  const fresh = Promise.withResolvers<boolean>();
  let next = old;
  const reads = createQuestionReads(
    () => next,
    async (poll, current) => {
      started.resolve();
      const success = await poll.promise;
      return current() && success;
    },
  );
  const send = reads.now();
  await started.promise;
  reads.reset();
  next = fresh;
  const reply = reads.beforeReply(true);
  old.resolve(false);
  fresh.resolve(true);
  await send;
  expect(reads.fresh()).toBe(true);
  expect(await reply).toBe(true);
});

it("keeps every pick out of the Inbox's ready set when a send stops before dispatch or retry", async () => {
  const questions = read(raw("a"), raw("b"));
  const a = { revision: 1, threadKey: "env:thread", pick: { option: "Monday" } };
  const b = { ...a, pick: { option: "Friday" } };
  for (const attempts of [0, 1]) {
    const delivery = createAnswerDelivery();
    const own = answerSelection(questions, { a, b }, delivery.uncertain);
    let sent = 0;
    const result = await delivery.send(
      own,
      () => checkAnswerGroup(sent < attempts, questions, questions, true, false),
      async (mode) => {
        // The first ID may already have a rejection on file.
        if (mode() === null) return "failed";
        sent++;
        if (mode() === null) return "failed";
        return "sent";
      },
    );
    expect(result).toBe("changed");
    expect(sent).toBe(attempts);
    expect(delivery.pickOutcome.get(a)).toBe("failed");
    expect(delivery.pickOutcome.get(b)).toBe("failed");
  }
});

it("a final pick sends only the displayed thread, once, with every question still offered", () => {
  const own = read(raw("a", { kind: "do" }), raw("b", { kind: "do" }));
  const other = read(raw("c", { kind: "do", threadId: "other" }));
  const picked = { revision: 1, threadKey: "env:thread", pick: { option: "Done" } };
  const picks = { a: picked, b: { ...picked }, c: { ...picked, threadKey: "env:other" } };
  const uncertain = new WeakMap<Picked, PickGroup>();
  const state = { picks, problems: {}, sending: new Set<string>(), snoozing: [] };
  const select = (current: readonly OpenQuestion[], changes: Partial<PanelAnswers> = {}) =>
    panelAnswersOnPick(own, current, { ...state, ...changes }, uncertain).map(
      ({ question }) => question.id,
    );
  expect(select(own)).toEqual(["a", "b"]);
  expect(select(other)).toEqual([]);
  expect(select(own.slice(1))).toEqual([]);
  expect(select(own, { picks: { ...picks, a: { ...picked, pick: { words: "later" } } } })).toEqual(
    [],
  );
  expect(select(own, { sending: new Set(["a"]) })).toEqual([]);
  expect(select(own, { snoozing: ["c"] })).toEqual(["a", "b"]);
  expect(checkAnswerGroup(true, own, own, true, true)).toBe("snoozing");
  expect(checkAnswerGroup(true, own, own, false, false)).toBe("unchecked");
  uncertain.set(picked, new Map([["a", picked]]));
  expect(select(own)).toEqual([]);
});

it("waits for an added question, keeping the earlier answers together for the next pick", async () => {
  const first = read(raw("a", { kind: "do" }));
  const more = [...first, ...read(raw("b", { kind: "do" }))];
  const a = { revision: 1, threadKey: "env:thread", pick: { option: "Done" } };
  const delivery = createAnswerDelivery();
  const state = { picks: { a }, problems: {}, sending: new Set<string>(), snoozing: [] };
  const result = await delivery.send(
    panelAnswersOnPick(first, first, state, delivery.uncertain),
    () => checkAnswerGroup(true, first, more, true, false),
    async (mode) => (mode() === null ? "failed" : "sent"),
  );
  expect(result).toBe("added");
  expect(delivery.pickOutcome.has(a)).toBe(true);
  const next = { ...state, picks: { a, b: { ...a } } };
  expect(
    panelAnswersOnPick(more, more, next, delivery.uncertain).map((q) => q.question.id),
  ).toEqual(["a", "b"]);
  expect(checkAnswerGroup(false, first, more, true, false)).toBe("changed");
});

it("requires Send again after dismiss or snooze and Undo, until the question changes", () => {
  const questions = read(raw("a", { kind: "do" }));
  const threadKey = "env:thread";
  const picked = { revision: 1, threadKey, pick: { option: "Done" } };
  const warnings = createAnswerWarnings();
  warnings.set("a", picked, "failed");
  const list = { questions, truncated: false };
  expect(warnings.visible({ list, byThread: new Map() })).toEqual({});
  const problems = warnings.visible({ list, byThread: new Map([[threadKey, questions]]) });
  const answers = {
    picks: { a: { ...picked } },
    problems,
    sending: new Set<string>(),
    snoozing: [],
  };
  expect(panelAnswersOnPick(questions, questions, answers, new WeakMap())).toEqual([]);
  warnings.clear(threadKey);
  expect(warnings.visible({ list, byThread: new Map([[threadKey, questions]]) })).toEqual({});
  warnings.set("a", picked, "failed");
  const revised = read(raw("a", { kind: "do", revision: 2 }));
  expect(
    warnings.visible({
      list: { ...list, questions: revised },
      byThread: new Map([[threadKey, revised]]),
    }),
  ).toEqual({});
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

it("routes each listed question once to the asking thread as its open questions change", () => {
  const owner = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("lead") };
  const report = readListedNeeds(
    [
      "Needs you: Do · under a minute\n[Elsewhere](t3-thread://v2/env/other)",
      "Needs you: Do · 10+ minutes\n[Print](t3-thread://v2/laptop/job%3Aprint)",
      "Needs you: Do · under a minute\n[Maps](t3-thread://v2/env/maps)",
      "Needs you: Do · under a minute\n[Again](t3-thread://v2/env/maps)",
    ].join("\n\n"),
    owner,
  );
  const print = { environmentId: "laptop", threadId: "job:print", kind: "do" };
  const panel = (...changes: object[]) => {
    const questions = read(
      raw("own", { threadId: "lead" }),
      raw("map", { threadId: "maps" }),
      raw("elsewhere", { threadId: "other" }),
      raw("child"),
      ...changes,
    );
    const { byThread } = groupQuestions(
      {
        byThread: new Map(),
        allByThread: new Map(),
        list: { questions, truncated: false },
      },
      () => false,
      0,
    );
    const { listed, under } = leadQuestions("env:lead", byThread, report, {
      shells: new Map([["env:maps", { title: "Trail maps" }]]),
      parentOf: (key) => (key === "env:other" ? null : "env:lead"),
      teams: [],
    });
    const main = mainQuestions(byThread.get("env:lead")!, listed);
    return { main, under, byThread };
  };
  const { main, under, byThread } = panel(raw("proof", print));
  expect(main.map(({ question, from }) => [question.id, from?.title])).toEqual([
    ["own", undefined],
    ["proof", "Print"],
    ["map", "Trail maps"],
  ]);
  expect(under.map(({ key }) => key)).toEqual(["env:thread"]);
  const source = main[1]!.from!;
  expect(source.ref).toEqual({ environmentId: "laptop", threadId: "job:print" });
  const picked = { revision: 1, threadKey: "laptop:job:print", pick: { option: "Done" } };
  const answers = panelAnswersOnPick(
    source.questions,
    byThread.get("laptop:job:print")!,
    {
      picks: { proof: picked, map: { ...picked, threadKey: "env:maps" } },
      sending: new Set(),
      snoozing: [],
      problems: {},
    },
    new WeakMap(),
  );
  expect(answers.map(({ question }) => question.id)).toEqual(["proof"]);
  const updated = panel(
    raw("later", { ...print, snoozedUntil: "2099-01-01T00:00:00Z" }),
    raw("again", print),
  );
  expect(updated.main.map(({ question }) => question.id)).toEqual(["own", "again", "map"]);
});

it("follows every open Meta parent for leads, stopping inheritance at another attachment", () => {
  const meta = (id: string, parents: string[], helper?: string, closed = false): MetaEntry => ({
    id,
    name: id,
    kind: "project",
    closed,
    lastActivityAt: null,
    parents,
    sessions: [id, ...(helper ? [helper] : [])].map((key) => ({
      role: key === id ? "lead" : "contributor",
      since: "2026-01-01T00:00:00Z",
      threadLink: `t3-thread://v2/env/${key}`,
    })),
  });
  const entries = [
    meta("lead", [], "helper"),
    meta("other", [], "outside"),
    meta("shared", ["other", "lead", "mission"]),
    meta("mission", ["shared"], "writer"),
    meta("closed", ["lead"], undefined, true),
    meta("below", ["closed"]),
  ];
  const metas = questionMetas(new Map(entries.map((entry) => [entry.id, entry])));
  const parents = new Map([
    ["env:child", "env:middle"],
    ["env:middle", "env:writer"],
    ["env:outside", "env:writer"],
    ["env:lost", "env:outside"],
    ["env:other", "env:lead"],
    ["env:direct", "env:other"],
  ]);
  const byThread = new Map(
    ["helper", "mission", "child", "outside", "lost", "other", "direct", "closed", "below"].map(
      (threadId) => [`env:${threadId}`, read(raw(threadId, { threadId }))],
    ),
  );
  const panel = (key: string) =>
    leadQuestions(key, byThread, null, {
      shells: new Map(),
      teams: [],
      parentOf: (key) => parents.get(key),
      metas,
    }).under.map(({ key }) => key);
  expect(panel("env:lead")).toEqual([
    "env:helper",
    "env:mission",
    "env:child",
    "env:other",
    "env:direct",
  ]);
  expect(panel("env:helper")).toEqual([]);
  parents.set("env:helper", "env:lead");
  parents.set("env:other", "env:helper");
  expect(panel("env:lead")).toEqual(["env:helper", "env:mission", "env:child"]);
  parents.delete("env:middle");
  expect(panel("env:lead")).not.toContain("env:child");
});

it("shows a team's questions once on its captain, after the listed ones, also when nested there", () => {
  const ask = (id: string, more: object = {}) => raw(id, { threadId: id, ...more });
  const { byThread } = groupQuestions(
    {
      byThread: new Map(),
      allByThread: new Map(),
      list: {
        questions: read(
          ask("nested"),
          ask("mate"),
          ask("under", { time: "under a minute" }),
          ask("listed"),
          ask("theirs"),
        ),
        truncated: false,
      },
    },
    () => false,
    0,
  );
  const report = readListedNeeds(
    "Needs you: Do · 1-5 minutes\n[Listed](t3-thread://v2/env/listed) please",
    { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("capt") },
  );
  const team = (captain: string, ...mates: string[]) => ({
    captain,
    firstMate: null,
    mates,
  });
  const parents: Record<string, string> = {
    "env:nested": "env:capt",
    "env:mate": "env:capt",
    "env:under": "env:mate",
    "env:theirs": "env:mate",
  };
  const panel = (leadKey: string) =>
    leadQuestions(leadKey, byThread, report, {
      shells: new Map(),
      parentOf: (key) => parents[key] ?? null,
      teams: [team("env:capt", "env:mate", "env:listed"), team("env:other", "env:theirs")],
    });
  const { listed, under } = panel("env:capt");
  expect(listed.map(({ key }) => key)).toEqual(["env:listed", "env:under", "env:mate"]);
  // What isn't on the team keeps its fold.
  expect(under.map(({ key }) => key)).toEqual(["env:nested", "env:theirs"]);
});

it("sends other threads while a machine is stalled and never repeats a pending pick", async () => {
  const slow = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("slow") };
  const fast = { environmentId: EnvironmentId.make("mac"), threadId: ThreadId.make("fast") };
  const byThread = new Map([
    ["env:slow", read(raw("a", slow))],
    ["mac:fast", read(raw("b", fast), raw("c", fast))],
  ]);
  const pick = (threadKey: string) => ({ revision: 1, threadKey, pick: { words: "Friday" } });
  const picks = { a: pick("env:slow"), b: pick("mac:fast"), c: pick("mac:fast") };
  const sending = new Set(["c"]);
  const waiting = Promise.withResolvers<void>();
  const sent: string[][] = [];
  const dispatch = (only?: PickGroup) =>
    sendAnswerGroups(
      [slow, fast],
      (key) => byThread.get(key)!,
      { picks, sending, snoozing: [], problems: {} },
      new WeakMap(),
      only,
      async (ref, own) => {
        const ids = own.map(({ question }) => question.id);
        for (const id of ids) sending.add(id);
        if (ref === slow) await waiting.promise;
        sent.push([ref.threadId, ...ids]);
      },
    );
  const first = dispatch();
  expect(sent).toEqual([["fast", "b"]]);
  sending.delete("b");
  await dispatch(
    new Map([
      ["b", picks.b],
      ["c", picks.c],
    ]),
  );
  expect(sent).toEqual([["fast", "b"]]);
  waiting.resolve();
  await first;
  expect(sent).toEqual([
    ["fast", "b"],
    ["slow", "a"],
  ]);
});

it("ignores picks on a surprise replacement, including an edited question, but allows deliberate steps", () => {
  const guard = createQuestionPickGuard();
  guard.show("a@1", false, 0);
  expect(guard.canPick("a@1", 0)).toBe(true);
  guard.show("b@1", false, 100);
  expect(guard.canPick("a@1", 110)).toBe(false);
  expect(guard.canPick("b@1", 400)).toBe(false);
  expect(guard.canPick("b@1", 600)).toBe(true);
  guard.show("b@2", false, 650);
  expect(guard.canPick("b@2", 700)).toBe(false);
  guard.show("c@1", true, 750);
  guard.show("c@1", false, 751);
  expect(guard.canPick("c@1", 760)).toBe(true);
});
