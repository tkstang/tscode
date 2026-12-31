import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { previewThreads } from "@t3tools/client-runtime/thread-row-preview-threads";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { createBulkSnoozes, type BulkSnoozePlatform, type SnoozeResult } from "./bulkSnooze.ts";
import { compileHolds, needChoices } from "./needHolds.ts";
import { applyNeedEdits, emptyNeedSnoozes, type NeedSnoozes } from "./needSnoozes.ts";
import { type OpenQuestion, parseQuestions, questionThreadKey } from "./openQuestions.logic.ts";
import type { SidebarSpace } from "./sidebarSpaces.logic.ts";
import { scopeThreads } from "./snoozeScope.ts";
import { buildSnoozeView } from "./snoozeView.logic.ts";
import { createThreadQuestions } from "./threadQuestionSnooze.ts";

const now = Date.parse("2026-06-02T00:00:00Z");
const until = "2026-06-02T03:00:00.000Z";
const sample = previewThreads({
  environmentId: EnvironmentId.make("host"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  now,
  random: null,
})[2]!.thread;
const thread = (id: string, more: Partial<EnvironmentThreadShell> = {}) => ({
  ...sample,
  id: ThreadId.make(id),
  title: id,
  ...more,
});

function phone(spaces: readonly SidebarSpace[] = []) {
  const guest = thread("guest", { pendingGuestMessageCount: 1 });
  const other = thread("other", { pendingGuestMessageCount: 1 });
  const threads = [guest, other, thread("asked"), thread("quiet")];
  const state = {
    now,
    document: emptyNeedSnoozes as NeedSnoozes,
    refusal: null as string | null,
    /** Can still be another captain's. */
    unsure: [] as string[],
    /** What another device shares between the pick and the write. */
    meanwhile: {} as NeedSnoozes["entries"],
    questions: parseQuestions({
      v: 1,
      questions: [
        {
          id: "day",
          threadId: "asked",
          environmentId: "host",
          revision: 1,
          kind: "decide",
          question: "Which day?",
          askedAt: "2026-06-01T00:00:00Z",
        },
      ],
    })!.questions as readonly OpenQuestion[],
    sent: [] as string[],
    result: null as SnoozeResult | null,
  };
  const allByThread = () =>
    new Map(state.questions.map((question) => [questionThreadKey(question), [question]]));
  const questions = createThreadQuestions({
    now: () => state.now,
    questions: () => ({ allByThread: allByThread(), reader: null }),
    onQuestions: () => () => {},
    currentQuestion: ({ id }) => state.questions.find((question) => question.id === id),
    save: async ({ id }, snoozedUntil) => {
      state.questions = state.questions.map((q) => (q.id === id ? { ...q, snoozedUntil } : q));
      return snoozedUntil === null ? "open" : "snoozed";
    },
    isSaving: () => false,
    readThread: (key) => threads.find(({ id }) => key === `host:${id}`),
    watchThread: () => () => {},
    failed: () => {},
  });
  const platform: BulkSnoozePlatform = {
    now: () => state.now,
    threadsOf: () => ({
      threads: threads.filter(({ id }) => !state.unsure.includes(id)),
      unsure: threads.filter(({ id }) => state.unsure.includes(id)),
      unread: new Set(),
    }),
    readStarters: () => {},
    underlying: () => threads,
    rolledNeeds: () => undefined,
    choices: () => needChoices(state.document, state.now),
    outside: () => compileHolds(spaces, [], needChoices(state.document, state.now), () => threads),
    spaces: () => spaces,
    projectGroups: () => [],
    allQuestions: allByThread,
    questions,
    changeBlock: (id) => (id === "away" ? "offline" : id === "denied" ? "not-allowed" : null),
    replyRead: (thread) => thread.id !== "quiet",
    readThread: ({ id }) => threads.find((each) => each.id === id),
    refusal: () => state.refusal,
    save: async (edits) => {
      const latest = {
        version: 1 as const,
        entries: { ...state.document.entries, ...state.meanwhile },
      };
      const { document, changed } = applyNeedEdits(latest, edits, "phone", state.now);
      state.document = document;
      return changed;
    },
    send: async ({ id }, to) => {
      state.sent.push(`${id} ${to}`);
      return "sent";
    },
    done: (result) => {
      state.result = result;
    },
  };
  return { state, threads, platform, ...createBulkSnoozes(platform) };
}
const scope = { kind: "groups", ids: new Set(["any"]) } as const;

it("puts off what is asked now, leaving another device's newer choice, and names what it skipped", async () => {
  const { state, runBulkSnooze, availableSnoozes } = phone();
  const theirs = { at: now, by: "desk", choice: { holds: { "guest:elsewhere": now + 1 } } };
  state.meanwhile = { "thread:host:other": theirs };
  await runBulkSnooze(scope, "hold", until);
  expect(state.document.entries["thread:host:other"]).toEqual(theirs);
  expect(needChoices(state.document, now).threads.has("host:guest")).toBe(true);
  expect(state.questions[0]?.snoozedUntil).toBe(until);
  expect(state.sent).toEqual([]);
  expect(state.result).toMatchObject({
    title: "Snooze all needs you · 2 changed",
    description: "Skipped or incomplete: other",
  });
  // All of it ends by itself.
  expect(needChoices(state.document, Date.parse(until)).threads.size).toBe(0);

  state.meanwhile = {};
  expect(availableSnoozes(scope)).toMatchObject({ release: true, wake: false });
  await runBulkSnooze(scope, "release");
  expect(state.questions[0]?.snoozedUntil).toBeNull();
  expect(needChoices(state.document, now).threads.has("host:guest")).toBe(false);
});

it("still puts off questions where the shared document can't be changed, and says what it left", async () => {
  const { state, runBulkSnooze } = phone();
  state.refusal = "The write token is missing";
  await runBulkSnooze(scope, "hold", until);
  expect(state.document).toBe(emptyNeedSnoozes);
  expect(state.questions[0]?.snoozedUntil).toBe(until);
  expect(state.result?.description).toBe(
    "Skipped or incomplete: guest, other. The write token is missing",
  );
});

it("leaves alone and names each thread that can still be another captain's", async () => {
  const { state, runBulkSnooze } = phone();
  state.unsure = ["other", "asked"];
  await runBulkSnooze(scope, "hold", until);
  expect(Object.keys(state.document.entries)).toEqual(["thread:host:guest"]);
  expect(state.questions[0]?.snoozedUntil).toBeNull();
  expect(state.result?.description).toBe("Skipped or incomplete: other, asked");
  state.unsure = ["quiet"];
  await runBulkSnooze(scope, "sleep", until);
  expect(state.sent).toEqual([`asked ${until}`]);
  // T3 can't snooze the two with a guest's message.
  expect(state.result?.description).toBe("Skipped or incomplete: guest, other, quiet");
  // One that asks for nothing isn't named.
  await runBulkSnooze(scope, "hold", until);
  expect(state.result?.description).not.toContain("quiet");
});

it("counts approvals, keeps a shared request visible, and wakes only the Space rule", async () => {
  const { state, threads, previewSpace, previewSnooze } = phone([
    {
      id: "a",
      name: "A",
      projectKeys: [],
      threadKeys: ["host:review", "host:guest", "host:side", "host:quiet"],
    },
    { id: "b", name: "B", projectKeys: [], threadKeys: ["host:guest"] },
  ]);
  threads.push(
    thread("review", { hasPendingApprovals: true, pendingSubagentRequest: "approval" }),
    thread("side", {
      lineage: { ...sample.lineage, relationshipToParent: "subagent" },
      hasPendingApprovals: true,
    }),
  );
  const quiet = previewSpace("a", until);
  expect(quiet).toMatchObject({
    threads: 1,
    requests: 2,
    approvals: 2,
    unread: 1,
    stillShown: [{ key: "host:guest", title: "guest" }],
  });
  expect(previewSnooze(scope, "hold", until)).toMatchObject({
    threads: 4,
    requests: 5,
    approvals: 2,
    unread: 1,
  });
  const result = await quiet.run();
  expect(previewSnooze(scope, "hold", until)).toMatchObject({ threads: 3, kept: 1, approvals: 0 });
  expect(previewSpace("a", null)).toMatchObject({ threads: 1, approvals: 2 });
  expect(previewSpace("b", until)).toMatchObject({ threads: 1, stillShown: [] });
  await result?.undo?.();
  expect(needChoices(state.document, now).active.size).toBe(0);
  expect(state.questions[0]?.snoozedUntil).toBeNull();
});

it("explains each skipped thread and keeps the preview's exact pick until it expires", async () => {
  const { state, threads, previewSnooze } = phone();
  state.unsure = ["quiet"];
  threads.push(
    thread("review", { hasPendingApprovals: true }),
    thread("side", { pendingSubagentRequest: "user_input" }),
    thread("start", { latestRun: null, latestUserMessageAt: "2026-06-02T00:00:00Z" }),
    thread("elsewhere", { environmentId: EnvironmentId.make("away") }),
    thread("locked", { environmentId: EnvironmentId.make("denied") }),
  );
  const sleep = previewSnooze(scope, "sleep", until);
  expect(sleep.threads).toBe(1);
  expect(sleep.skipped.map((s) => s.reason)).toEqual([
    "guest",
    "guest",
    "approval",
    "request",
    "starting",
    "offline",
    "not-allowed",
    "unsure",
  ]);
  threads.push(thread("new"));
  await sleep.run();
  expect(state.sent).toEqual([`asked ${until}`]);
  const hold = previewSnooze(scope, "hold", until);
  state.now = Date.parse(until);
  expect(await hold.run()).toBeUndefined();
  expect(state.document).toBe(emptyNeedSnoozes);
});

it("returns a partial Undo when another device changed one of the preview's holds", async () => {
  const { state, previewSnooze } = phone();
  const result = await previewSnooze(scope, "hold", until).run();
  const newer = { at: now + 1, by: "desk", choice: { holds: { "guest:elsewhere": now + 2 } } };
  state.meanwhile = { "thread:host:guest": newer };
  const undone = await result?.undo?.();
  expect(undone).toMatchObject({
    incomplete: true,
    description: expect.stringContaining("guest"),
    undo: undefined,
  });
  expect(state.document.entries["thread:host:guest"]).toEqual(newer);
  expect(state.document.entries["thread:host:other"]?.choice).toBeNull();
  expect(state.questions[0]?.snoozedUntil).toBeNull();
});

it("names refused holds and wakes once even when a question on the same thread changes", async () => {
  const { state, threads, previewSnooze } = phone();
  threads[2] = thread("asked", { hasPendingApprovals: true });
  state.refusal = "";
  const hold = previewSnooze(scope, "hold", until);
  expect(hold).toMatchObject({ refusal: "", threads: 1, requests: 1, approvals: 0 });
  expect(hold.skipped.map(({ key, reason }) => [key, reason])).toEqual([
    ["host:guest", "refused"],
    ["host:other", "refused"],
    ["host:asked", "refused"],
  ]);
  state.refusal = null;
  await previewSnooze(scope, "hold", until).run();
  state.refusal = "Read only";
  const release = previewSnooze(scope, "release");
  expect(release.skipped).toEqual(hold.skipped);
  await release.run();
  expect(state.questions[0]?.snoozedUntil).toBeNull();
  expect(needChoices(state.document, now).threads.has("host:asked")).toBe(true);
});

it("counts the whole group once across hidden, shared and nested rows, just as each preview does", async () => {
  const spaces = [
    { id: "a", name: "A", projectKeys: [], groupIds: ["outer", "inner"] },
    { id: "b", name: "B", projectKeys: [], threadKeys: ["host:review"] },
    { id: "t", name: "Temporary", projectKeys: [], temporary: true, threadKeys: ["host:nested"] },
  ];
  const { threads, state, platform, previewSpace } = phone(spaces);
  const group = { id: "outer", name: "Outer" };
  const inner = { id: "inner", name: "Inner" };
  const groupLinks = { inner: "outer" };
  const parentOf = (key: string) => (key === "host:nested" ? "host:asked" : null);
  threads.splice(
    0,
    threads.length,
    thread("review", { group, hasPendingApprovals: true }),
    thread("asked", { group: inner, snoozedUntil: "2026-06-02T01:00:00.000Z" }),
    thread("hidden", { group }),
    thread("guest", { group: inner, pendingGuestMessageCount: 1, settledOverride: "settled" }),
    thread("nested", { group: null, hasPendingUserInput: true }),
    thread("done", { group, settledOverride: "settled" }),
    thread("resting", { group, settledOverride: "settled", snoozedUntil: until }),
    thread("archived", { group, archivedAt: until }),
    thread("deleted", { group, deletedAt: until }),
    thread("side", { group, lineage: { ...sample.lineage, relationshipToParent: "subagent" } }),
  );
  const { previewSnooze } = createBulkSnoozes({
    ...platform,
    threadsOf: (scope) =>
      scopeThreads(scope, {
        ...platform,
        threads: () => threads,
        groupLinks: () => groupLinks,
        metas: () => null,
        relations: () => ({ parentOf, teams: [], shells: new Map() }),
      }),
  });
  await previewSpace("a", until).run();
  const view = () =>
    buildSnoozeView({
      now,
      threads,
      spaces,
      projectGroups: [],
      groupLinks,
      parentOf,
      choices: needChoices(state.document, now),
      outside: platform.outside(),
      allQuestions: platform.allQuestions(),
      rolledNeeds: platform.rolledNeeds,
      isHidden: (t) => t.id === "hidden",
    });
  const [a, b, loose] = view();
  expect(a).toMatchObject({ hidden: 1, needs: { by: "own", total: 3, quiet: 2 }, threads: null });
  const outer = a!.children[0]!;
  expect(outer).toMatchObject({
    kind: "group",
    outside: 1,
    hidden: 1,
    needs: { total: 4, quiet: 2, until: Date.parse(until) },
    threads: { total: 5, quiet: 2 },
    children: [
      { kind: "subgroup", outside: 1, needs: { total: 3, quiet: 2 } },
      { threadKey: "host:review", waits: "approval", alsoIn: ["b"], needs: { quiet: 0 } },
      { threadKey: "host:resting", waits: null, threads: { quiet: 1 } },
    ],
  });
  const asked = outer.children[0]!.children.find((row) => row.threadKey === "host:asked");
  expect(asked).toMatchObject({
    needs: { by: "space", until: Date.parse(until) },
    threads: { by: "own", until: now + 3_600_000 },
  });
  expect(b!.children[0]!.children[0]!.key).not.toBe(outer.children[1]!.key);
  expect(loose).toMatchObject({
    kind: "loose",
    children: [{ children: [{ children: [{ threadKey: "host:nested" }] }] }],
  });
  const hold = previewSnooze(outer.scope!, "hold", until);
  expect(hold).toMatchObject({ threads: 2, requests: 2, kept: outer.needs.quiet, approvals: 1 });
  expect(hold.threads + hold.kept + hold.skipped.length).toBe(outer.needs.total);
  const sleep = previewSnooze(outer.scope!, "sleep", until);
  expect(sleep).toMatchObject({
    threads: 2,
    kept: outer.threads!.quiet,
    skipped: [{ reason: "approval" }],
  });
  expect(sleep.threads + sleep.kept + sleep.skipped.length).toBe(outer.threads!.total);
  expect(previewSnooze(outer.scope!, "wake")).toMatchObject({ threads: 2, requests: 0 });
  expect(previewSnooze(outer.scope!, "release")).toMatchObject({ threads: 2, requests: 2 });

  await previewSpace("b", "2026-06-02T02:00:00.000Z").run();
  expect(view()[0]!.children[0]!.needs).toMatchObject({ quiet: 3, until: now + 7_200_000 });
});

it("undoes a new Space snooze over an expired one and restores only unexpired thread holds", async () => {
  const { state, previewSpace, previewSnooze } = phone([
    { id: "a", name: "A", projectKeys: [], threadKeys: ["host:guest"] },
  ]);
  const prior = { at: now - 10, by: "desk" };
  state.document = {
    version: 1,
    entries: {
      "space:a": { ...prior, choice: now },
      "thread:host:guest": { ...prior, choice: { holds: { past: now + 1, later: now + 3 } } },
    },
  };
  const quiet = await previewSpace("a", until).run();
  expect((await quiet?.undo?.())?.incomplete).toBe(false);
  expect(state.document.entries["space:a"]?.choice).toBeNull();
  const held = await previewSnooze(scope, "hold", until).run();
  state.now += 2;
  await held?.undo?.();
  expect(state.document.entries["thread:host:guest"]?.choice).toEqual({
    holds: { later: now + 3 },
  });
});

it("counts an open question that returns when its thread wakes", () => {
  const { threads, previewSnooze } = phone();
  threads[2] = thread("asked", { snoozedUntil: until });
  expect(previewSnooze(scope, "wake")).toMatchObject({ threads: 1, requests: 1 });
});

it("rechecks a Space overlap before hiding a shared approval and ignores answered requests", async () => {
  const { threads, platform, previewSpace } = phone([
    { id: "a", name: "A", projectKeys: [], threadKeys: ["host:review", "host:asked"] },
    { id: "b", name: "B", projectKeys: [], threadKeys: ["host:review", "host:asked"] },
  ]);
  threads.push(thread("review", { hasPendingApprovals: true }));
  const first = previewSpace("a", until);
  expect(first.stillShown).toHaveLength(2);
  await previewSpace("b", until).run();
  threads[2] = thread("asked", { snoozedUntil: until });
  const result = await first.run();
  expect(result?.incomplete).toBe(true);
  expect(result?.description).toContain("review");
  expect(result?.description).not.toContain("asked");
  expect(platform.choices().active.has("a")).toBe(false);
  threads[4] = thread("review");
  expect((await first.run())?.incomplete).toBe(false);
  expect(platform.choices().active.has("a")).toBe(true);
});

it("counts only requests that change visibility under a Space rule or a refused wake", async () => {
  const { threads, state, previewSpace, previewSnooze } = phone([
    { id: "a", name: "A", projectKeys: [], threadKeys: ["host:asked"] },
  ]);
  await previewSpace("a", until).run();
  expect(previewSnooze(scope, "sleep", until).requests).toBe(0);
  threads[2] = thread("asked", { snoozedUntil: until });
  state.refusal = "";
  expect(previewSnooze(scope, "release")).toMatchObject({ threads: 1, requests: 0 });
  state.refusal = null;
  threads[2] = thread("asked");
  await previewSnooze(scope, "release").run();
  const again = previewSpace("a", until);
  expect(again.kept).toBe(0);
  expect(await again.run()).toBeUndefined();
});

it("leaves a refused, expired or no longer permanent Space preview unapplied", async () => {
  const spaces = [{ id: "a", name: "A", projectKeys: [], threadKeys: ["host:guest"] }];
  const { state, previewSpace } = phone(spaces);
  const pending = previewSpace("a", until);
  state.refusal = "Read only";
  expect(await pending.run()).toBeUndefined();
  const refused = previewSpace("a", until);
  expect(refused.refusal).toBe("Read only");
  state.refusal = null;
  expect(await refused.run()).toBeUndefined();
  const expired = previewSpace("a", until);
  state.now = Date.parse(until);
  expect(await expired.run()).toBeUndefined();
  state.now = now;
  const gone = previewSpace("a", until);
  spaces.pop();
  expect(await gone.run()).toBeUndefined();
  expect(state.document).toBe(emptyNeedSnoozes);
});
