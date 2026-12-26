// oxlint-disable effecttsgo/global-date -- voice runs outside Effect; tests pass its clock and fake its timers
import { describe, expect, it } from "vite-plus/test";

import { getActivity, holdsWindow } from "./activity.logic.ts";
import { ActGate } from "./gate.logic.ts";
import type { VoiceActRequest } from "./intents.logic.ts";
import { HandleTable } from "./handles.logic.ts";
import { findThreads, getAttention, getThreadStatus } from "./readTools.logic.ts";
import { createToolHost } from "./toolHost.logic.ts";
import type {
  VoiceMachine,
  VoiceReads,
  VoiceThreadItem,
  VoiceThreadState,
} from "./voiceReads.logic.ts";

const NOW = Date.parse("2026-12-18T17:00:00Z");
const LA = "America/Los_Angeles";

const machines: VoiceMachine[] = [
  { environmentId: "studio", label: "Studio", connected: true, expectedOffline: false },
  { environmentId: "server", label: "Server", connected: true, expectedOffline: false },
  { environmentId: "laptop", label: "Laptop", connected: false, expectedOffline: false },
  { environmentId: "dev", label: "Dev", connected: false, expectedOffline: true },
];

function item(
  threadId: string,
  overrides: Partial<VoiceThreadItem> & Pick<VoiceThreadItem, "title" | "kind">,
): VoiceThreadItem {
  const environmentId = overrides.environmentId ?? "studio";
  return {
    key: `${environmentId}:${threadId}`,
    environmentId,
    threadId,
    machine: environmentId === "server" ? "Server" : "Studio",
    createdAt: "2026-12-17T10:00:00Z",
    updatedAt: "2026-12-18T15:00:00Z",
    ...overrides,
  };
}

const EMPTY_STATE: VoiceThreadState = { messages: [], runs: [], questions: [], items: [] };

function fakeReads(
  items: VoiceThreadItem[],
  options: {
    readonly states?: Record<string, VoiceThreadState | "thread-unavailable">;
    readonly search?: Record<string, readonly string[] | "unavailable">;
    /** Threads Thomas hides. */
    readonly hidden?: readonly VoiceThreadItem[];
  } = {},
): VoiceReads & { readonly searched: string[] } {
  const searched: string[] = [];
  return {
    searched,
    items: () => items,
    reachable: () => [...items, ...(options.hidden ?? [])],
    machines: () => machines,
    read: async (_environmentId, threadId) => options.states?.[threadId] ?? EMPTY_STATE,
    search: async (environmentId, query) => {
      searched.push(`${environmentId}:${query}`);
      const result = options.search?.[environmentId] ?? [];
      return result === "unavailable" ? result : result.map((threadId) => ({ threadId }));
    },
  };
}

describe("get_attention", () => {
  it("lists needs-you then stopped threads up to the limit, and names an unreachable machine", () => {
    const reads = fakeReads([
      item("a", { title: "Retry webhooks", kind: "input", since: "2026-12-18T14:00:00Z" }),
      item("b", { title: "Grok bot", kind: "approval", since: "2026-12-18T12:00:00Z" }),
      item("c", { title: "Build broke", kind: "failed" }),
      item("d", { title: "Index vault", kind: "working" }),
      item("e", { title: "Done thing", kind: "finished" }),
    ]);
    const result = getAttention({ limit: 2 }, reads, new HandleTable());
    expect(result).toMatchObject({
      // The longest wait first.
      needsYou: [{ title: "Grok bot", handle: "t1" }, { title: "Retry webhooks" }],
      blocked: [],
      counts: { needsYou: 2, blocked: 1, finished: 1, working: 1 },
      coverage: "partial",
      // A machine that is normally off isn't named.
      coverageSentence: "Coverage is partial: couldn't reach Laptop.",
    });
    expect(getAttention({ limit: 0 }, reads, new HandleTable())).toEqual({
      error: "input-invalid",
    });
    expect(getAttention({ other: 1 }, reads, new HandleTable())).toEqual({
      error: "input-invalid",
    });
  });

  it("names the subagent asking on its parent's row, without a row of its own", () => {
    const reads = fakeReads([
      item("p", { title: "Voice notes", kind: "approval", askedBy: ["studio:r"] }),
      item("r", { title: "Check retention", kind: "approval", inside: true }),
      item("f", { title: "Failed helper", kind: "failed", inside: true }),
    ]);
    const result = getAttention({}, reads, new HandleTable());
    expect(result).toMatchObject({
      needsYou: [{ title: "Voice notes", askedBy: [{ handle: "t2", title: "Check retention" }] }],
      blocked: [],
      counts: { needsYou: 1, blocked: 0 },
    });
  });
});

describe("find_threads", () => {
  const items = [
    item("a", { title: "Retry webhook deliveries", kind: "input", environmentId: "server" }),
    item("b", { title: "Webhook docs", kind: "quiet" }),
    item("c", { title: "Index the vault", kind: "working" }),
  ];

  it("ranks title words first, then message matches, and flags a tie", async () => {
    const tie = await findThreads(
      { description: "the webhook one" },
      fakeReads(items),
      new HandleTable(),
    );
    expect(tie).toMatchObject({
      ambiguous: true,
      // Same overlap: the one waiting on Thomas first.
      candidates: [{ title: "Retry webhook deliveries" }, { title: "Webhook docs" }],
    });
    const byMessage = await findThreads(
      { description: "backlinks", limit: 1 },
      fakeReads(items, { search: { studio: ["c"] } }),
      new HandleTable(),
    );
    expect(byMessage).toMatchObject({
      ambiguous: false,
      candidates: [{ title: "Index the vault" }],
    });
  });

  it("searches each connected machine once, and says which couldn't be searched", async () => {
    const reads = fakeReads(items, { search: { server: "unavailable" } });
    const result = await findThreads({ description: "vault" }, reads, new HandleTable());
    expect(reads.searched).toEqual(["studio:vault", "server:vault"]);
    expect(result).toMatchObject({
      candidates: [{ title: "Index the vault" }],
      coverageSentence: "Messages on Server couldn't be searched.",
    });
    const short = fakeReads(items);
    await findThreads({ description: "ui" }, short, new HandleTable());
    expect(short.searched).toEqual([]);
  });
});

describe("get_thread_status", () => {
  const question: VoiceThreadState = {
    ...EMPTY_STATE,
    messages: [
      { role: "user", at: "2026-12-18T10:00:00Z", text: "first" },
      { role: "assistant", at: "2026-12-18T10:01:00Z", text: "second" },
      { role: "user", at: "2026-12-18T10:02:00Z", text: "third" },
      { role: "assistant", at: "2026-12-18T10:03:00Z", text: "Use token=abc123secret here" },
    ],
    pending: {
      kind: "question",
      requestId: "req-1",
      answerable: true,
      questions: [
        {
          id: "backoff",
          header: "Backoff",
          required: true,
          text: "Which backoff?",
          options: [{ label: "Exponential", description: "5 tries" }],
          multiSelect: false,
          allowFreeText: true,
        },
      ],
    },
  };

  it("gives the question, its options and the last three messages, redacted", async () => {
    const handles = new HandleTable();
    const reads = fakeReads([item("a", { title: "Retry webhooks", kind: "input" })], {
      states: { a: question },
    });
    await findThreads({ description: "webhooks" }, reads, handles);
    const result = await getThreadStatus({ thread: "t1" }, reads, handles);
    expect(result).toMatchObject({
      thread: { title: "Retry webhooks", status: "input" },
      pending: {
        kind: "question",
        questions: [{ text: "Which backoff?", options: [{ label: "Exponential" }] }],
      },
    });
    expect("excerpts" in result && result.excerpts.map((entry) => entry.text)).toEqual([
      "second",
      "third",
      "Use token=••• here",
    ]);
  });

  it("refuses a handle this session didn't issue, and says when the read failed", async () => {
    const handles = new HandleTable();
    const reads = fakeReads([item("a", { title: "Retry webhooks", kind: "approval" })], {
      states: { a: "thread-unavailable" },
    });
    expect(await getThreadStatus({ thread: "t1" }, reads, handles)).toEqual({
      error: "thread-not-found",
    });
    expect(await getThreadStatus({ thread: "a" }, reads, handles)).toEqual({
      error: "input-invalid",
    });
    handles.handle("studio:a");
    expect(await getThreadStatus({}, reads, handles, "t1")).toMatchObject({
      pending: { kind: "needs-you-in-app" },
      excerpts: [],
      excerptsUnavailable: "thread-unavailable",
    });
  });
});

describe("threads Thomas hides", () => {
  const hidden = item("h", { title: "Payroll webhook", kind: "finished" });
  const listed = item("a", { title: "Webhook docs", kind: "finished" });
  const said: VoiceThreadState = {
    ...EMPTY_STATE,
    messages: [{ role: "assistant", at: new Date(NOW - 60_000).toISOString(), text: "All done" }],
  };
  const reads = fakeReads([listed], {
    hidden: [hidden],
    search: { studio: ["h"] },
    states: { a: said, h: said },
  });
  const recap = { now: NOW, timeZone: LA };

  it("never bring themselves up: waiting, counts, search and recaps leave them out", async () => {
    const results = [
      getAttention({}, reads, new HandleTable()),
      await findThreads({ description: "payroll webhook" }, reads, new HandleTable()),
      await getActivity({ window: { hours: 48 } }, reads, new HandleTable(), recap),
    ];
    expect(results[0]).toMatchObject({ counts: { finished: 1 } });
    expect(JSON.stringify(results)).toContain("Webhook docs");
    expect(JSON.stringify(results)).not.toContain("Payroll");
  });

  it("make every answer about all threads partial while what is hidden isn't known", async () => {
    const limited = { ...fakeReads([listed]), limited: () => true };
    const told = { coverageSentence: expect.stringMatching(/Only threads that need him/u) };
    expect(getAttention({}, limited, new HandleTable())).toMatchObject(told);
    expect(await findThreads({ description: "webhook" }, limited, new HandleTable())).toMatchObject(
      told,
    );
    expect(
      await getActivity({ window: { hours: 48 } }, limited, new HandleTable(), recap),
    ).toMatchObject({ coverage: "partial", ...told });
  });

  it("are left out when hidden while a search or recap is still reading", async () => {
    let shown = [listed, hidden];
    const hides = <T>(result: T) => {
      shown = [listed];
      return Promise.resolve(result);
    };
    const changing = { ...reads, items: () => shown, reachable: () => [listed, hidden] };
    const found = await findThreads(
      { description: "webhook" },
      { ...changing, search: () => hides([{ threadId: "h" }]) },
      new HandleTable(),
    );
    shown = [listed, hidden];
    const recapped = await getActivity(
      { window: { hours: 48 } },
      { ...changing, read: () => hides(said) },
      new HandleTable(),
      recap,
    );
    expect(JSON.stringify([found, recapped])).toContain("Webhook docs");
    expect(JSON.stringify([found, recapped])).not.toContain("Payroll");
  });

  it("stay within reach once raised, so answering one that waited doesn't lose it", async () => {
    const handles = new HandleTable();
    const waiting = { ...hidden, kind: "input" as const };
    // It waits on Thomas, so it is listed; answered, it is hidden again.
    const raised = getAttention({}, fakeReads([listed, waiting]), handles);
    const handle = "needsYou" in raised ? raised.needsYou[0]?.handle : undefined;
    expect(await getThreadStatus({ thread: handle }, reads, handles)).toMatchObject({
      thread: { title: "Payroll webhook" },
    });
    // So does a session about it.
    expect(
      await getActivity({ window: { hours: 48 } }, reads, handles, { ...recap, only: hidden.key }),
    ).toMatchObject({ threads: [{ title: "Payroll webhook", counts: { messages: 1 } }] });
    // A handle voice never gave out still reaches nothing.
    expect(await getThreadStatus({ thread: "t9" }, reads, handles)).toEqual({
      error: "thread-not-found",
    });
  });
});

describe("get_activity", () => {
  const busy: VoiceThreadState = {
    messages: [
      { role: "user", at: "2026-12-18T01:00:00Z", text: "old prompt" },
      { role: "assistant", at: "2026-12-18T05:00:00Z", text: "Overnight answer" },
    ],
    runs: [
      {
        id: "r1",
        ordinal: 1,
        status: "completed",
        userMessageId: "m1",
        completedAt: "2026-12-18T05:00:00Z",
      },
    ],
    questions: [{ createdAt: "2026-12-18T04:00:00Z", resolvedAt: "2026-12-18T06:00:00Z" }],
    items: [
      { type: "user_message", at: "2026-12-17T20:00:00Z", messageId: "m1", collapsed: false },
      { type: "command_execution", at: "2026-12-18T04:30:00Z", collapsed: false },
    ],
  };

  it("counts only entries inside the local-time window, and names every gap", async () => {
    const reads = fakeReads(
      [
        item("a", { title: "Overnight work", kind: "finished" }),
        item("b", { title: "Unreadable", kind: "quiet", environmentId: "server" }),
        item("c", { title: "Stale", kind: "quiet", updatedAt: "2026-12-10T00:00:00Z" }),
      ],
      { states: { a: busy, b: "thread-unavailable" } },
    );
    // Overnight in Los Angeles: 19:00 on the 17th to 08:00 on the 18th (03:00 to 16:00 UTC).
    const result = await getActivity(
      { window: { preset: "overnight" } },
      reads,
      new HandleTable(),
      {
        now: NOW,
        timeZone: LA,
      },
    );
    expect(result).toMatchObject({
      window: { words: "7 PM yesterday to 8 AM" },
      threads: [
        {
          title: "Overnight work",
          counts: {
            messages: 1,
            runsCompleted: 1,
            questionsAsked: 1,
            questionsAnswered: 1,
            toolCalls: 1,
          },
          excerpts: [{ text: "Overnight answer" }],
        },
      ],
      coverage: "partial",
      coverageSentence: "This recap is partial: couldn't reach Laptop; 1 thread couldn't be read.",
    });
    expect(
      await getActivity({ window: { hours: 99 } }, reads, new HandleTable(), {
        now: NOW,
        timeZone: LA,
      }),
    ).toEqual({ error: "input-invalid" });
  });

  it("holds a window only when the turn items show it, never past a collapsed group", () => {
    const from = Date.parse("2026-12-18T03:00:00Z");
    expect(holdsWindow(busy, from)).toBe(true);
    expect(
      holdsWindow(
        {
          ...busy,
          runs: [{ id: "r2", ordinal: 2, status: "running", userMessageId: "m2" }],
          items: [{ type: "command_execution", at: "2026-12-18T04:30:00Z", collapsed: false }],
        },
        from,
      ),
    ).toBe(false);
    expect(
      holdsWindow(
        { ...busy, items: [{ type: "user_message", at: "2026-12-17T20:00:00Z", collapsed: true }] },
        from,
      ),
    ).toBe(false);
    expect(holdsWindow(EMPTY_STATE, from)).toBe(true);
  });
});

describe("the tool host", () => {
  it("narrows to a thread with focus_thread, then reads it without naming it again", async () => {
    const focused: string[] = [];
    const handles = new HandleTable();
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles,
      timeZone: () => LA,
      focused: (key) => focused.push(key),
    });
    expect(host.definitions().map((tool) => tool.name)).toContain("focus_thread");
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    expect(await host.call("focus_thread", '{"thread":"t1"}')).toMatchObject({
      focused: { handle: "t1", title: "Retry webhooks" },
    });
    expect(focused).toEqual(["studio:a"]);
    expect(await host.call("get_thread_status", "")).toMatchObject({
      thread: { title: "Retry webhooks" },
    });
    expect(await host.call("get_thread_status", "{not json")).toEqual({ error: "input-invalid" });
  });

  it("offers a single-thread session only its thread's reads, with the thread as t1", async () => {
    const handles = new HandleTable();
    const answered = {
      ...EMPTY_STATE,
      messages: [{ role: "assistant" as const, at: "2026-12-18T15:00:00Z", text: "Done" }],
    };
    const host = createToolHost({
      reads: fakeReads(
        [
          item("a", { title: "Retry webhooks", kind: "input" }),
          item("b", { title: "Another thread", kind: "quiet" }),
        ],
        { states: { a: answered, b: answered } },
      ),
      handles,
      thread: { key: "studio:a", title: "Retry webhooks" },
      timeZone: () => LA,
      now: () => NOW,
    });
    expect(host.definitions().map((tool) => tool.name)).toEqual([
      "get_thread_status",
      "get_activity",
      "get_past_conversation",
    ]);
    expect(host.instructions()).toContain('"Retry webhooks" (t1)');
    expect(await host.call("get_attention", "")).toEqual({ error: "tool-not-found" });
    expect(await host.call("get_thread_status", "")).toMatchObject({
      thread: { handle: "t1", title: "Retry webhooks" },
    });
    // The other active thread, and the unreachable Laptop, are no part of this one's recap.
    const recap = await host.call("get_activity", '{"window":{"hours":12}}');
    expect(recap).toMatchObject({
      threads: [{ handle: "t1", title: "Retry webhooks" }],
      gaps: { machines: [], truncated: 0 },
    });
  });

  it("acts at once when Thomas's own latest turn asked, and undoes only when his words ask", async () => {
    let turn:
      | {
          id: string;
          text: string;
          mayBeEcho?: boolean;
          overAssistant?: boolean;
          notedSince?: boolean;
        }
      | undefined = {
      id: "u1",
      text: "settle the webhook one",
      overAssistant: false,
      notedSince: false,
    };
    const submitted: VoiceActRequest[] = [];
    const gate = new ActGate<VoiceActRequest>({
      submitConfirmed: async (request) => {
        submitted.push(request);
        return { ok: true, kind: `${request.kind}, done` };
      },
    });
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles: new HandleTable(),
      timeZone: () => LA,
      acting: {
        gate,
        undo: async () => ({ undone: "settle", sent: true }),
        waiting: () => false,
        lastUserTurn: async () => turn,
        currentTurn: () => (turn === undefined ? undefined : { id: turn.id, notedSince: false }),
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    expect(host.definitions().map((tool) => tool.name)).toContain("take_action");
    expect(host.instructions()).toContain("There is no card or button to confirm");
    expect(host.instructions()).toContain("Voice in T3, right?");
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    expect(
      await host.call("take_action", JSON.stringify({ action: "settle", thread: "t1" }), {
        turn: "u1",
      }),
    ).toEqual({ done: "Settle Retry webhooks, on Studio.", status: "settle, done" });
    expect(submitted).toHaveLength(1);
    // The turn that asked for the act can't also undo it, even if it said "cancel".
    turn = { ...turn, text: "cancel that" };
    expect(await host.call("cancel_last_action", "")).toEqual({ error: "proposal-turn" });
    turn = { id: "u2", text: "Don't undo that." };
    expect(await host.call("cancel_last_action", "")).toMatchObject({ error: "undo-not-asked" });
    turn = { id: "u4", text: "Undo that.", mayBeEcho: true };
    expect(await host.call("cancel_last_action", "")).toEqual({ error: "undo-not-asked" });
    turn = { id: "u3", text: "Actually, undo that, please." };
    expect(await host.call("cancel_last_action", "")).toEqual({ undone: "settle", sent: true });
    // One turn undoes once.
    expect(await host.call("cancel_last_action", "")).toEqual({ error: "undo-not-asked" });
  });

  it("won't act on the model's call alone: no turn, one over the assistant, or one before a note", async () => {
    let turn:
      | { id: string; text: string; overAssistant?: boolean; notedSince?: boolean }
      | undefined;
    const submitted: VoiceActRequest[] = [];
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles: new HandleTable(),
      timeZone: () => LA,
      acting: {
        gate: new ActGate<VoiceActRequest>({
          submitConfirmed: async (request) => (submitted.push(request), { ok: true, kind: "x" }),
        }),
        undo: async () => ({ error: "nothing-to-undo" }),
        waiting: () => false,
        lastUserTurn: async () => turn,
        currentTurn: () => (turn === undefined ? undefined : { id: turn.id, notedSince: false }),
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    const settle = JSON.stringify({ action: "settle", thread: "t1" });
    expect(await host.call("take_action", settle, { turn: "u0" })).toMatchObject({
      error: "spoke-again",
    });
    turn = { id: "u1", text: "yes", overAssistant: true, notedSince: false };
    expect(await host.call("take_action", settle, { turn: "u1" })).toMatchObject({
      error: "maybe-echo",
    });
    turn = { id: "u2", text: "yes", overAssistant: false, notedSince: true };
    expect(await host.call("take_action", settle, { turn: "u2" })).toMatchObject({
      error: "not-asked",
    });
    // Footing the session didn't report counts against acting.
    turn = { id: "u3", text: "yes" };
    expect(await host.call("take_action", settle, { turn: "u3" })).toMatchObject({
      error: "maybe-echo",
    });
    // A call from a response begun before Thomas's latest turn (or with none) can't act on it.
    turn = { id: "u4", text: "yes", overAssistant: false, notedSince: false };
    expect(await host.call("take_action", settle)).toMatchObject({ error: "not-asked" });
    expect(await host.call("take_action", settle, { turn: "u3" })).toMatchObject({
      error: "spoke-again",
    });
    expect(await host.call("take_action", settle, { turn: "u4" })).toHaveProperty("done");
    expect(submitted).toHaveLength(1);
  });

  it("sends words meant as an answer as a message when the thread asks nothing", async () => {
    const submitted: VoiceActRequest[] = [];
    const handles = new HandleTable();
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Voice in T3", kind: "working" })]),
      handles,
      timeZone: () => LA,
      acting: {
        gate: new ActGate<VoiceActRequest>({
          submitConfirmed: async (request) => (submitted.push(request), { ok: true, kind: "x" }),
        }),
        undo: async () => ({ error: "nothing-to-undo" }),
        waiting: () => false,
        lastUserTurn: async () => ({
          id: "u1",
          text: "let that thread know",
          overAssistant: false,
          notedSince: false,
        }),
        currentTurn: () => ({ id: "u1", notedSince: false }),
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    await host.call("find_threads", JSON.stringify({ description: "voice" }));
    const act = (args: object) =>
      host.call("take_action", JSON.stringify({ thread: "t1", ...args }), { turn: "u1" });
    expect(await act({ action: "answer", answers: [{ options: [1] }] })).toMatchObject({
      error: "no-pending-request",
      hint: expect.stringContaining("reply"),
    });
    expect(await act({ action: "answer", answers: "Testing" })).toMatchObject({
      error: "input-invalid",
      hint: expect.stringContaining("one entry per question"),
    });
    expect(
      await act({ action: "answer", answers: [{ question: 1, text: "Testing across threads" }] }),
    ).toHaveProperty("done");
    expect(submitted).toMatchObject([{ kind: "reply", text: "Testing across threads" }]);
    // Told of a request here that is settled since: the same words could mean something new.
    handles.asked.add("studio:a");
    const late = await act({ action: "answer", answers: [{ text: "Yes" }] });
    expect(late).toMatchObject({ error: "request-gone" });
    expect(submitted).toHaveLength(1);
  });

  it("won't act when Thomas speaks again, or the session ends, while the act is being built", async () => {
    let latest: { id: string; notedSince: boolean } | undefined = { id: "u1", notedSince: false };
    const host = createToolHost({
      reads: fakeReads([item("a", { title: "Retry webhooks", kind: "input" })]),
      handles: new HandleTable(),
      timeZone: () => LA,
      acting: {
        gate: new ActGate<VoiceActRequest>({
          submitConfirmed: async () => ({ ok: true, kind: "x" }),
        }),
        undo: async () => ({ error: "nothing-to-undo" }),
        waiting: () => false,
        // By the time the act is built, "wait, no" (u2) is the latest turn.
        lastUserTurn: async () =>
          latest === undefined ? undefined : { ...latest, text: "wait, no", overAssistant: false },
        currentTurn: () => latest,
        launchTarget: async () => ({ code: "machine-not-found" }),
        skills: () => [],
      },
    });
    await host.call("find_threads", JSON.stringify({ description: "webhooks" }));
    const settle = JSON.stringify({ action: "settle", thread: "t1" });
    latest = { id: "u2", notedSince: false };
    expect(await host.call("take_action", settle, { turn: "u1" })).toMatchObject({
      error: "spoke-again",
    });
    latest = undefined;
    expect(await host.call("take_action", settle, { turn: "u2" })).toMatchObject({
      error: "spoke-again",
    });
  });
});
