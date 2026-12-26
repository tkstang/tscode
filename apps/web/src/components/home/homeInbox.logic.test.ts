import type {
  EnvironmentId,
  ProjectId,
  RunId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveLiveInbox,
  matchesInboxFilter,
  nextToWake,
  replyOfRun,
  replyUpToRun,
  runToSettle,
  stopReason,
} from "./homeInbox.logic";
import { deriveWaitingForYou } from "./homePage.logic";
import type { ReaderRow } from "./homeReader.logic";

const NOW = "2026-12-10T12:00:00.000Z";

function thread(
  id: string,
  { source, ...overrides }: Partial<Record<string, unknown>> = {},
): EnvironmentThreadShell {
  return {
    environmentId: "env-a" as EnvironmentId,
    id: id as ThreadId,
    projectId: "project-1" as ProjectId,
    title: `Thread ${id}`,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    interactionMode: "default",
    runtime: null,
    blockedOnThreadWait: false,
    remoteWorking: false,
    pendingBackgroundTasks: [],
    latestRun: null,
    lastVisitedAt: "2026-12-10T01:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    snoozedUntil: null,
    snoozedAt: null,
    updatedAt: "2026-12-10T09:00:00.000Z",
    pullRequests: [],
    ...overrides,
    source: { createdBy: "user", pendingRuntimeRequest: null, ...(source as object) },
  } as unknown as EnvironmentThreadShell;
}

const run = (completedAt: string, status = "completed") => ({
  latestRun: {
    runId: `run-${completedAt}`,
    status,
    requestedAt: completedAt,
    startedAt: completedAt,
    completedAt,
    assistantMessageId: null,
  },
});
const asks = (kind: string, createdAt: string) => ({
  hasPendingUserInput: kind === "user_input",
  hasPendingApprovals: kind !== "user_input",
  source: {
    pendingRuntimeRequest: {
      id: `ask-${createdAt}` as RuntimeRequestId,
      kind,
      createdAt: DateTime.makeUnsafe(createdAt),
    },
  },
});
const app = (id: string, kind: string, section: ReaderRow["section"]): ReaderRow => ({
  key: `reader:${id}`,
  section,
  needsYou: kind !== "finished",
  dimmed: false,
  session: { id, app: "orca", title: id, kind, since: "2026-12-10T02:00:00.000Z" },
});

function inbox(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { apps?: ReadonlyArray<ReaderRow>; kept?: ReadonlyArray<string> } = {},
) {
  return deriveLiveInbox({
    threads,
    waiting: deriveWaitingForYou(threads, { now: NOW }),
    apps: options.apps ?? [],
    keptKeys: new Set(options.kept?.map((id) => `env-a:${id}`)),
    now: NOW,
  });
}
const names = (rows: ReadonlyArray<{ readonly title: string }>) =>
  rows.map((row) => row.title.replace("Thread ", ""));

describe("the Inbox's order", () => {
  it("puts requests by longest wait, then outside waits, then stops, then the newest results", () => {
    const { work } = inbox(
      [
        thread("result-old", run("2026-12-10T05:00:00.000Z")),
        thread("result-new", run("2026-12-10T11:00:00.000Z")),
        thread("failed", {
          ...run("2026-12-10T03:00:00.000Z", "failed"),
          runtime: { status: "failed", updatedAt: NOW },
        }),
        thread("interrupted", run("2026-12-10T02:30:00.000Z", "interrupted")),
        thread("blocked", { ...run("2026-12-10T02:00:00.000Z"), replyAsks: true }),
        thread("manual", {
          hasPendingUserInput: true,
          pendingUserInputAt: "2026-12-10T01:30:00.000Z",
          pendingBackgroundTasks: [{ needsUserAction: true }],
        }),
        thread("question", asks("user_input", "2026-12-10T10:00:00.000Z")),
        thread("approval", asks("command", "2026-12-10T09:00:00.000Z")),
        thread("question-old", asks("user_input", "2026-12-10T08:00:00.000Z")),
      ],
      { apps: [app("app-asks", "question", "needs"), app("app-done", "finished", "ready")] },
    );
    expect(names(work)).toEqual([
      "question-old",
      "approval",
      "question",
      "manual",
      "blocked",
      "app-asks",
      "interrupted",
      "failed",
      "result-new",
      "result-old",
      "app-done",
    ]);
  });

  it("keeps other apps in a group of their own last", () => {
    const { work } = inbox([thread("result", run("2026-12-10T05:00:00.000Z"))], {
      apps: [app("app-asks", "question", "apps")],
    });
    expect(work.map((row) => row.group)).toEqual(["results", "apps"]);
  });
});

it("lists an interruption only when nobody asked for it or has seen it", () => {
  const cut = run("2026-12-10T10:00:00.000Z", "interrupted");
  const { work, sides } = inbox([
    thread("cut", cut),
    thread("stopped-on-purpose", { ...cut, source: { latestRunStopRequested: true } }),
    thread("seen", { ...cut, lastVisitedAt: "2026-12-10T10:30:00.000Z" }),
    thread("never-visited", { ...cut, lastVisitedAt: null }),
    thread("settled", { ...cut, settledOverride: "settled" }),
    thread("cancelled", run("2026-12-10T10:00:00.000Z", "cancelled")),
  ]);
  expect(names(work)).toEqual(["cut"]);
  expect(sides.kept).toEqual([]);
});

it("gives a request the Inbox can't answer no request to answer", () => {
  const { work } = inbox([
    thread("secret", {
      ...asks("user_input", "2026-12-10T08:00:00.000Z"),
      source: {
        pendingRuntimeRequest: {
          id: "secret",
          kind: "user_input",
          userOnly: true,
          createdAt: DateTime.makeUnsafe("2026-12-10T08:00:00.000Z"),
        },
      },
    }),
    thread("child", { pendingSubagentRequest: "approval" }),
  ]);
  expect(work.map((row) => row.kind === "thread" && row.requestId)).toEqual([null, null]);
});

it("folds working, snoozed and kept threads apart, each listed once", () => {
  const read = { ...run("2026-12-10T08:00:00.000Z"), lastVisitedAt: "2026-12-10T08:30:00.000Z" };
  const live = inbox(
    [
      thread("busy", { remoteWorking: true }),
      thread("later", {
        ...read,
        snoozedAt: "2026-12-10T09:00:00.000Z",
        snoozedUntil: "2026-12-11T09:00:00.000Z",
      }),
      thread("someday", { snoozedUntil: "9999-12-31T23:59:59.000Z" }),
      thread("read", read),
      thread("read-settled", { ...read, settledOverride: "settled" }),
      thread("child-read", { ...read, source: { createdBy: "agent" } }),
      thread("child-kept", { ...read, source: { createdBy: "agent" } }),
    ],
    { kept: ["child-kept"] },
  );
  expect(names(live.sides.working)).toEqual(["busy"]);
  expect(names(live.sides.snoozed)).toEqual(["later", "someday"]);
  expect(names(live.sides.kept).toSorted()).toEqual(["child-kept", "read"]);
  expect(live.work).toEqual([]);
  expect(nextToWake(live.sides.snoozed)?.title).toBe("Thread later");
  expect(nextToWake(live.sides.snoozed.slice(1))).toBeNull();
});

it("names an interruption's error as the last one reported, since it can be older", () => {
  const stopError = "Out of disk";
  expect(stopReason({ reason: "failed", stopError })).toEqual({
    label: "Why it stopped",
    text: "Out of disk",
  });
  expect(stopReason({ reason: "interrupted", stopError })?.label).toBe("Last error reported");
  expect(stopReason({ reason: "interrupted", stopError: " " })?.text).toBe("No reason reported");
  expect(stopReason({ reason: "finished", stopError })).toBeNull();
});

describe("the run Settle names", () => {
  const settling = (later: ReadonlyArray<object>, reason: "finished" | "limited" = "finished") => {
    const projection = {
      runs: [{ id: "shown", ordinal: 1, status: "completed" }, ...later],
      messages: [
        {
          id: "compact",
          role: "user",
          text: "/compact",
          attachments: [],
          idleCompaction: "beforeCacheExpires",
        },
      ],
      turnItems: [],
    } as unknown as NonNullable<Parameters<typeof runToSettle>[0]>;
    return runToSettle(projection, "shown" as RunId, reason);
  };
  const compaction = { id: "idle", ordinal: 2, status: "completed", userMessageId: "compact" };
  const queued = { id: "queued", ordinal: 2, status: "queued", startedAt: null };

  it("is the one shown, so a newer one the list hasn't heard of is refused", () => {
    expect(settling([])).toBe("shown");
    expect(settling([{ id: "new", ordinal: 2, status: "completed" }])).toBe("shown");
    expect(settling([queued])).toBe("shown");
    expect(settling([compaction, { id: "new", ordinal: 3, status: "running" }])).toBe("shown");
    expect(runToSettle(null, "shown" as RunId, "finished")).toBe("shown");
  });

  it("is a later one the list passes over, which the server would otherwise refuse", () => {
    expect(settling([compaction])).toBe("idle");
    expect(settling([{ ...queued, status: "cancelled" }])).toBe("queued");
    expect(settling([{ ...queued, queueHeld: true }])).toBe("queued");
    expect(settling([queued], "limited")).toBe("queued");
  });
});

it("never shows another run's reply for the run on a row", () => {
  const at = DateTime.makeUnsafe(NOW);
  const projection = {
    runs: [
      { id: "old", ordinal: 1, status: "completed", completedAt: at },
      { id: "new", ordinal: 2, status: "completed", completedAt: at },
    ],
    messages: [{ id: "m", runId: "old", role: "assistant", text: "Old news", streaming: false }],
    turnItems: [],
  } as unknown as Parameters<typeof replyOfRun>[0];
  expect(replyOfRun(projection, "old")?.text).toBe("Old news");
  expect(replyOfRun(projection, "new")).toBeNull();
  // Before a stop, an earlier reply is context. A later one isn't.
  expect(replyUpToRun(projection, "new")?.text).toBe("Old news");
  const later = {
    ...projection,
    messages: projection.messages.map((message) => ({ ...message, runId: "new" })),
  } as unknown as typeof projection;
  expect(replyUpToRun(later, "old")).toBeNull();
});

it("matches every word of the filter against the title or project", () => {
  const row = { title: "Fix the parser" };
  expect(matchesInboxFilter(row, "Switchboard", "parser switch")).toBe(true);
  expect(matchesInboxFilter(row, null, "parser switch")).toBe(false);
});
