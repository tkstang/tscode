// What several windows, late answers and a changed address can do to an answer. Each window is the
// real store with its own memory, over one storage.
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { makeThreadFixture } from "../test-fixtures";
import type { SendOutcome } from "../components/home/overviewSend";

const HOST = "https://switchboard.invalid";
const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("asks") };
const question = (id: string, revision = 1) => ({
  id,
  revision,
  environmentId: ref.environmentId,
  threadId: ref.threadId,
  kind: "decide",
  question: `Question ${id}?`,
  askedAt: "2026-01-01T10:00:00.000Z",
});

let stored: Map<string, string>;
let lists: Record<string, { questions: object[]; truncated?: boolean } | null>;
let posts: Array<{ url: string; id: string; revision: number; status: string }>;
let holdRead: Promise<void> | undefined;
let answerPost: () => Response | Promise<Response>;
let isFull: (value: string) => boolean;

beforeEach(() => {
  vi.useFakeTimers();
  stored = new Map();
  lists = { [HOST]: { questions: [question("a"), question("b")] } };
  posts = [];
  holdRead = undefined;
  isFull = () => false;
  answerPost = () => new Response("{}");
  const target = new EventTarget();
  const localStorage = {
    get length() {
      return stored.size;
    },
    key: (index: number) => [...stored.keys()][index] ?? null,
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (isFull(value)) throw new DOMException("Full", "QuotaExceededError");
      stored.set(key, value);
    },
    removeItem: (key: string) => void stored.delete(key),
  };
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", document);
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal(
    "window",
    Object.assign(target, { localStorage, document, closed: false, location: { href: HOST } }),
  );
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const host = url.replace("/reader/needs-you", "");
    if (init?.method === "POST") {
      posts.push({ url: host, ...JSON.parse(String(init.body)) });
      return answerPost();
    }
    const list = lists[host];
    await holdRead;
    return list ? Response.json({ v: 1, ...list }) : new Response("", { status: 503 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openWindow(voiceRunning = () => false) {
  vi.resetModules();
  const [home, store, answers, replies] = await Promise.all([
    import("../components/home/homeReader"),
    import("./openQuestions"),
    import("./answers"),
    import("../replyAsks/replyAsksStore"),
  ]);
  const goTo = (endpoint: string) => home.writeHomeReaderSettings({ endpoint, token: "made-up" });
  goTo(HOST);
  const stop = store.startOpenQuestionReads(voiceRunning);
  await store.readQuestionsNow();
  const open = () => store.readThreadQuestions("env:asks");
  const find = (id: string) => open().find((candidate) => candidate.id === id)!;
  return {
    goTo,
    open: () => open().map(({ id, revision }) => `${id}@${revision}`),
    stored: () => [...stored.values()].join(),
    look: store.readQuestionsNow,
    replies,
    changeSnooze: (id: string) => {
      const state = store.useOpenQuestions.getState();
      const item = state.allByThread.get("env:asks")!.find((candidate) => candidate.id === id)!;
      return (until: string | null) => store.setQuestionSnooze(item, until, state.reader);
    },
    dismiss: (id: string, delay?: number) => store.dismissQuestion(find(id), delay),
    pick: (id: string, words: string) => answers.setPick(find(id), { words }),
    pickOption: (id: string, option: string) => answers.setPick(find(id), { option }),
    explain: (id: string, send: () => Promise<SendOutcome>) =>
      answers.explainQuestion(find(id), send),
    picked: () => {
      const { picks, explains } = answers.useAnswers.getState();
      return { picks: Object.keys(picks), waits: answers.isExplained(find("a"), explains) };
    },
    send: (send: (text: string, id: string) => Promise<SendOutcome>, only?: string) =>
      answers.sendAnswers([{ ref, send }], undefined, "manual", only ? new Set([only]) : undefined),
    [Symbol.dispose]: stop,
  };
}
const nextRound = () => vi.advanceTimersByTimeAsync(3_000);

it("takes back an option while its question's explanation is asked for, unless that fails", async () => {
  using page = await openWindow();
  page.pickOption("a", "Friday");
  const failing = Promise.withResolvers<SendOutcome>();
  const asked = page.explain("a", () => failing.promise);
  // Another pick right now must not send the option along.
  const sent: string[] = [];
  page.pickOption("b", "Done");
  expect(page.picked()).toEqual({ picks: ["b"], waits: false });
  await page.send(async (text) => (sent.push(text), "sent"));
  expect(sent).toEqual(["> Question b?\n\nDone"]);
  failing.resolve("unknown");
  expect(await asked).toBe(false);
  expect(page.picked()).toEqual({ picks: ["a"], waits: false });

  expect(await page.explain("a", async () => "sent")).toBe(true);
  expect(page.picked()).toEqual({ picks: [], waits: true });
  expect(await page.explain("a", async () => "sent")).toBeNull();
});

it("gives voice the threads with open questions, also with blocked threads not shown", async () => {
  using page = await openWindow();
  const shell = { environmentId: "env", id: "asks", archivedAt: null, deletedAt: null } as never;
  const asked = () =>
    page.replies.readReplyAsks([shell]).marked.map((thread) => thread.openQuestions !== undefined);
  expect(asked()).toEqual([true]);
  page.replies.useReplyAsksStore.setState({ shown: false });
  expect(asked()).toEqual([true]);
});

it("clears a saved report only with fresh questions and a later user message in every listed thread", async () => {
  const before = "2026-01-01T10:00:00.000Z";
  const after = "2026-01-01T10:01:00.000Z";
  const report = makeThreadFixture({
    id: ThreadId.make("report"),
    environmentId: ref.environmentId,
    latestRun: {
      runId: RunId.make("report-run"),
      status: "completed",
      completedAt: before,
      requestedAt: before,
      startedAt: before,
      assistantMessageId: null,
    },
    runtime: null,
  });
  const asks = makeThreadFixture({
    environmentId: ref.environmentId,
    id: ref.threadId,
    latestUserMessageAt: after,
    latestUserAuthoredMessageAt: after,
  });
  const other = { ...asks, id: ThreadId.make("other") };
  const need = { kinds: ["do"], time: null, noRush: false, what: "Choose" };
  const record = { runId: "report-run", asks: true, needs: [need, need], paired: true };
  stored.set(
    "tkstang:reply-asks:v3",
    JSON.stringify({
      "env:report": { ...record, listed: [["env:asks"], ["env:other"]] },
      "env:other": { ...record, listed: [["env:asks"], ["env: "]] },
    }),
  );
  lists[HOST] = null;
  using page = await openWindow();
  const { useQuestionSources } = await import("./questionSources");

  const blocked = (...targets: Array<typeof asks>) =>
    page.replies.readReplyAsks([report, ...targets]).marked[0]!.replyAsks === true;
  expect(blocked(asks, other)).toBe(true);
  lists[HOST] = { questions: [] };
  await page.look();
  expect(blocked(asks, other)).toBe(true);
  useQuestionSources.setState({ parentOf: (key) => (key === "env:report" ? null : "env:report") });
  expect(blocked(asks)).toBe(true);
  expect(blocked(asks, { ...other, latestUserAuthoredMessageAt: null })).toBe(true);
  expect(blocked(asks, { ...other, latestUserAuthoredMessageAt: "2026-01-01T09:59:00.000Z" })).toBe(
    true,
  );
  expect(blocked(asks, { ...other, latestUserAuthoredMessageAt: before })).toBe(true);
  expect(blocked(asks, { ...other, hasPendingApprovals: true })).toBe(true);
  expect(blocked(asks, { ...other, hasPendingUserInput: true })).toBe(true);
  expect(blocked(asks, { ...other, pendingGuestMessageCount: 1 })).toBe(true);
  expect(blocked(asks, other)).toBe(false);
  expect(
    blocked(asks, { ...other, latestUserAuthoredMessageAt: null, settledOverride: "settled" }),
  ).toBe(false);
  lists[HOST] = null;
  await page.look();
  expect(blocked(asks, other)).toBe(true);
  lists[HOST] = { questions: [], truncated: true };
  await page.look();
  expect(blocked(asks, other)).toBe(true);
  lists[HOST] = { questions: [question("again")] };
  await page.look();
  expect(blocked(asks, other)).toBe(true);
  lists[HOST] = { questions: [{ ...question("again"), snoozedUntil: "2099-01-01T00:00:00Z" }] };
  await page.look();
  expect(blocked(asks, other)).toBe(false);
  const asleep = { ...asks, latestUserAuthoredMessageAt: null };
  expect(blocked(asleep, other)).toBe(false);
  expect(page.replies.readReplyAsks([report, asleep, other], true).marked[0]?.replyAsks).toBe(true);
  // A malformed group can't let a second report pass as answered.
  const second = { ...report, id: other.id, latestUserAuthoredMessageAt: after };
  expect(blocked(asks, second)).toBe(true);
  // Neither report can prove the other is done, even when the user wrote to both.
  page.replies.useReplyAsksStore.setState(({ records }) => ({
    records: {
      ...records,
      "env:other": { ...records["env:other"]!, listed: [["env:report"], ["env:asks"]] },
    },
  }));
  useQuestionSources.setState({
    parentOf: (key) => (key === "env:report" ? "env:other" : "env:report"),
  });
  const cycle = [{ ...report, latestUserAuthoredMessageAt: after }, second, asks];
  expect(
    page.replies
      .readReplyAsks(cycle)
      .marked.slice(0, 2)
      .map((t) => t.replyAsks),
  ).toEqual([true, true]);
});

it("warns voice when the reader has never returned a list", async () => {
  lists[HOST] = null;
  using page = await openWindow();
  expect(page.replies.readReplyAsks([]).questionsStale).toBe(true);
});

it("keeps open questions current in a hidden window while voice runs and flags a failed read", async () => {
  let running = false;
  using page = await openWindow(() => running);
  Object.assign(document, { visibilityState: "hidden" });
  lists[HOST] = { questions: [question("new")] };
  await nextRound();
  expect(page.open()).toEqual(["a@1", "b@1"]);
  running = true;
  await nextRound();
  expect(page.open()).toEqual(["new@1"]);
  lists[HOST] = null;
  await nextRound();
  expect(page.replies.readReplyAsks([]).questionsStale).toBe(true);
  lists[HOST] = { questions: [] };
  await nextRound();
  expect(page.replies.readReplyAsks([]).questionsStale).toBe(false);
});

it("lets one window answer a question at a time, and sends a repeat under the same ID", async () => {
  using first = await openWindow();
  using second = await openWindow();
  const asked: string[] = [];
  let answer!: (outcome: SendOutcome) => void;
  first.pick("a", "Yes");
  second.pick("a", "Yes");
  const sending = first.send((_text, id) => {
    asked.push(id);
    return new Promise((resolve) => (answer = resolve));
  });
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  const sendAgain = async (outcome: SendOutcome) =>
    second.send(async (_text, id) => {
      asked.push(id);
      return outcome;
    });
  await sendAgain("sent");
  expect(asked).toHaveLength(1);
  expect(posts).toEqual([]);

  // While the thread has not confirmed it, nothing is closed.
  await nextRound();
  expect(posts).toEqual([]);

  // Nobody knows whether it arrived. T3 takes the same ID once.
  answer("unknown");
  await sending;
  await second.look();
  await sendAgain("sent");
  expect(asked[1]).toBe(asked[0]);
  await nextRound();
  expect(posts).toMatchObject([{ id: "a", status: "answered" }]);

  second.pick("b", "No");
  await sendAgain("failed");
  expect(second.open()).toEqual(["b@1"]);
});

it("keeps the close of a changed question when the answer to the old one is confirmed late", async () => {
  using first = await openWindow();
  using second = await openWindow();
  let answer!: (outcome: SendOutcome) => void;
  first.pick("a", "Old");
  const sending = first.send(() => new Promise((resolve) => (answer = resolve)));
  await vi.waitFor(() => expect(answer).toBeDefined());
  lists[HOST] = { questions: [question("a", 2)] };
  await second.look();
  answerPost = () => new Response("", { status: 500 });
  second.pick("a", "New");
  await second.send(async () => "sent");
  answer("sent");
  await sending;
  await nextRound();
  expect(first.open()).toEqual([]);
  expect(posts.every(({ revision }) => revision === 2)).toBe(true);
});

it("keeps a closed question away in a window that can't read the list again", async () => {
  using first = await openWindow();
  using second = await openWindow();
  first.dismiss("a");
  await vi.waitFor(() => expect(first.stored()).toContain('"closed"'));
  const [key, oldValue] = [...stored].find(([, value]) => value.includes('"closed"'))!;
  lists[HOST] = { questions: [] };
  await vi.advanceTimersByTimeAsync(1);
  await second.look();
  expect(stored.has(key)).toBe(false);
  lists[HOST] = null;
  window.dispatchEvent(Object.assign(new Event("storage"), { key, oldValue, newValue: null }));
  await nextRound();
  expect(first.open()).toEqual(["b@1"]);
});

it("keeps an answer that went out over another window's dismissal and its Undo", async () => {
  using first = await openWindow();
  using second = await openWindow();
  const answers: Array<(outcome: SendOutcome) => void> = [];
  const send = () =>
    first.send(() => new Promise<SendOutcome>((resolve) => void answers.push(resolve)));
  first.pick("a", "Yes");
  let sending = send();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  // Its panel can still show the question, before the storage event.
  const undoFirst = second.dismiss("a", 8_000);
  answers[0]!("sent");
  await sending;
  undoFirst();
  await nextRound();
  expect(posts).toMatchObject([{ id: "a", status: "answered" }]);

  // Dismissed after the send's own hold ran out, so that both have the question.
  first.pick("b", "Yes");
  sending = send();
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  await second.look();
  const undo = second.dismiss("b", 8_000);
  answers[1]!("sent");
  await sending;
  undo();
  await nextRound();
  expect(second.open()).not.toContain("b@1");
  expect(posts.at(-1)).toMatchObject({ id: "b", status: "answered" });
});

it("closes an answered question that storage had no room for, once Switchboard is back", async () => {
  using first = await openWindow();
  using second = await openWindow();
  isFull = (value) => value.includes('"answered"');
  lists[HOST] = null;
  answerPost = () => new Response("", { status: 503 });
  first.pick("a", "Yes");
  await first.send(async () => "sent");
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  expect(second.open()).toContain("a@1");
  expect(first.open()).toEqual(["b@1"]);
  posts = [];
  answerPost = () => new Response("{}");
  lists[HOST] = { questions: [question("a"), question("b")] };
  await nextRound();
  expect(posts).toMatchObject([{ id: "a", status: "answered" }]);
});

it("keeps a closed revision away when an answer to an older one is confirmed later", async () => {
  using first = await openWindow();
  using second = await openWindow();
  let answer!: (outcome: SendOutcome) => void;
  first.pick("a", "Old");
  const sending = first.send(() => new Promise((resolve) => (answer = resolve)));
  await vi.waitFor(() => expect(answer).toBeDefined());
  lists[HOST] = { questions: [question("a", 2)] };
  await Promise.all([first.look(), second.look()]);
  second.dismiss("a");
  await vi.waitFor(() => expect(second.stored()).toContain('"closed"'));
  const [key, oldValue] = [...stored].find(([, value]) => value.includes('"closed"'))!;
  stored.delete(key);
  lists[HOST] = null;
  window.dispatchEvent(Object.assign(new Event("storage"), { key, oldValue, newValue: null }));
  answerPost = () => new Response("", { status: 404 });
  answer("sent");
  await sending;
  await vi.advanceTimersByTimeAsync(0);
  expect(first.open()).toEqual([]);
});

it("gives back a question whose window closed while it was sending", async () => {
  const gone = await openWindow();
  using left = await openWindow();
  gone.pick("a", "Yes");
  void gone.send(() => new Promise(() => {}));
  await left.look();
  expect(left.open()).toEqual(["b@1"]);
  gone[Symbol.dispose]();
  lists[HOST] = null;
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  expect(left.open()).toEqual(["a@1", "b@1"]);
});

it("keeps an Undo when another window dismisses something else", async () => {
  using first = await openWindow();
  using second = await openWindow();
  const undo = first.dismiss("a", 8_000);
  await second.look();
  expect(second.open()).toEqual(["b@1"]);
  undo();
  second.dismiss("b");
  await vi.advanceTimersByTimeAsync(12_000);
  expect(posts.map(({ id }) => id)).toEqual(["b"]);
  expect(first.open()).toContain("a@1");
});

it("doesn't let a late refusal undo a newer answer, or show the refused question again", async () => {
  using page = await openWindow();
  let refuse!: (response: Response) => void;
  answerPost = () => new Promise((resolve) => (refuse = resolve));
  page.pick("a", "Old");
  await page.send(async () => "sent");
  lists[HOST] = { questions: [question("a", 2)] };
  await page.look();
  page.pick("a", "New");
  const refuseFirst = refuse;
  answerPost = () => new Response("", { status: 500 });
  await page.send(async () => "sent");
  await vi.waitFor(() => expect(posts.map(({ revision }) => revision)).toEqual([1, 2]));
  refuseFirst(new Response("{}", { status: 409 }));
  await vi.advanceTimersByTimeAsync(0);
  expect(page.open()).toEqual([]);
  answerPost = () => new Promise((resolve) => (refuse = resolve));
  await nextRound();
  expect(posts.map(({ revision }) => revision)).toEqual([1, 2, 2]);

  // Refused itself while Switchboard no longer answers: gone until its list is read again.
  lists[HOST] = null;
  refuse(new Response("{}", { status: 409 }));
  await nextRound();
  expect(page.open()).toEqual([]);
  lists[HOST] = { questions: [question("a", 3)] };
  await nextRound();
  expect(page.open()).toEqual(["a@3"]);
});

it("tells only the Switchboard that asked, also after its address changed", async () => {
  using page = await openWindow();
  const other = "https://other.invalid";
  lists[other] = { questions: [question("a"), question("b")] };
  answerPost = () => new Response("{}", { status: 500 });
  page.pick("a", "Yes");
  await page.send(async () => "sent");
  page.pick("b", "Not for the other one");
  page.goTo(other);
  await nextRound();
  expect(page.open()).toEqual(["a@1", "b@1"]);
  const texts: string[] = [];
  await page.send(async (text) => {
    texts.push(text);
    return "sent";
  });
  expect(texts).toEqual([]);
  // Neither does taking back a question of the same ID there touch what waits here.
  page.dismiss("a", 8_000)();
  answerPost = () => new Response("{}");
  await nextRound();
  expect(posts.every(({ url }) => url === HOST)).toBe(true);
  const before = posts.length;
  page.goTo(HOST);
  await nextRound();
  expect(posts.length).toBeGreaterThan(before);
  expect(posts.at(-1)).toMatchObject({ url: HOST, id: "a" });
});

it("sends nothing when the list came back without a question that was answered", async () => {
  using page = await openWindow();
  page.pick("a", "Yes");
  await page.look();
  lists[HOST] = { questions: [question("b")], truncated: true };
  const texts: string[] = [];
  await page.send(async (text) => {
    texts.push(text);
    return "sent";
  });
  expect(texts).toEqual([]);
  expect(posts).toEqual([]);
});

it("wakes on time even if Switchboard goes offline between polls", async () => {
  vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
  lists[HOST] = { questions: [{ ...question("a"), snoozedUntil: "2026-01-01T10:00:04.500Z" }] };
  using page = await openWindow();
  lists[HOST] = null;
  await nextRound();
  expect(page.open()).toEqual([]);
  await nextRound();
  expect(page.open()).toEqual(["a@1"]);
  expect(posts).toEqual([]);
});

it("keeps a snooze past an older read but accepts a Wake elsewhere on the next one", async () => {
  using page = await openWindow();
  const until = "2099-02-01T09:00:00.000Z";
  const before = page.stored();
  answerPost = () => Response.json({ id: "a", status: "snoozed", snoozedUntil: until });
  const held = Promise.withResolvers<void>();
  holdRead = held.promise;
  document.dispatchEvent(new Event("visibilitychange"));
  await page.changeSnooze("a")(until);
  expect(page.open()).toEqual(["b@1"]);
  // The held read still answers with the list from before.
  const [a, b] = lists[HOST]!.questions;
  lists[HOST] = { questions: [{ ...a, snoozedUntil: until }, b!] };
  held.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.open()).toEqual(["b@1"]);
  lists[HOST] = { questions: [a!, b!] };
  await page.look();
  expect(page.open()).toEqual(["a@1", "b@1"]);
  expect(page.stored()).toBe(before);

  // Closed elsewhere meanwhile, in whatever way, it isn't open here either.
  answerPost = () => Response.json({ id: "a", status: "withdrawn" });
  expect(await page.changeSnooze("a")(until)).toBe("withdrawn");
  expect(page.open()).toEqual(["b@1"]);
  // The time passed on its way, which is no reason to update Switchboard.
  answerPost = () => Response.json({ code: "invalid-request" }, { status: 400 });
  expect(await page.changeSnooze("b")("2020-01-01T00:00:00.000Z")).toBe("failed");
  expect(await page.changeSnooze("b")(until)).toBe("outdated");
  expect(page.open()).toEqual(["b@1"]);
});

it("keeps a new revision open when the previous revision’s snooze arrives late", async () => {
  using page = await openWindow();
  const until = "2099-02-01T09:00:00.000Z";
  const held = Promise.withResolvers<Response>();
  answerPost = () => held.promise;
  const saving = page.changeSnooze("a")(until);
  lists[HOST] = { questions: [question("a", 2)] };
  await page.look();
  held.resolve(Response.json({ id: "a", status: "snoozed", snoozedUntil: until }));
  await saving;
  expect(page.open()).toEqual(["a@2"]);
});

it("doesn’t let an old Wake undo a later snooze or touch another reader", async () => {
  const other = "https://other.invalid";
  const earlier = { ...question("a"), snoozedUntil: "2099-02-01T09:00:00.000Z" };
  lists[HOST] = lists[other] = { questions: [earlier] };
  using page = await openWindow();
  const wake = page.changeSnooze("a");
  lists[HOST] = { questions: [{ ...earlier, snoozedUntil: "2099-02-02T09:00:00.000Z" }] };
  await page.look();
  await wake(null);
  page.goTo(other);
  await page.look();
  await wake(null);
  expect(posts).toEqual([]);
});

it("sends only the answers asked for, and holds up no other thread meanwhile", async () => {
  const other = { ...question("c"), threadId: "other" };
  lists[HOST] = { questions: [question("a"), question("b"), other] };
  using page = await openWindow();
  const { readThreadQuestions } = await import("./openQuestions");
  const { setPick, useAnswers } = await import("./answers");
  page.pickOption("a", "Yes");
  page.pick("b", "Half a thou");
  let answer!: (outcome: SendOutcome) => void;
  const texts: string[] = [];
  const sending = page.send((text) => {
    texts.push(text);
    return new Promise((resolve) => (answer = resolve));
  }, "a");
  await vi.waitFor(() => expect(answer).toBeDefined());
  expect(texts).toEqual(["> Question a?\n\nYes"]);
  setPick(readThreadQuestions("env:other")[0]!, { option: "Now" });
  page.pick("b", "Too late");
  answer("sent");
  expect(await sending).toBe(true);
  expect(useAnswers.getState()).toMatchObject({
    sending: [],
    picks: { b: { pick: { words: "Half a thou" } }, c: { pick: { option: "Now" } } },
  });
});
