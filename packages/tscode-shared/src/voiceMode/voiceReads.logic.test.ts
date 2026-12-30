import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { v2Projection } from "../../../client-runtime/src/state/orchestrationV2TestFixtures.ts";
import {
  voiceListedItems,
  voiceListedShells,
  voiceStatedNeeds,
  voiceThreadItems,
  voiceThreadState,
} from "./voiceReads.logic.ts";

const shell = (id: string, change: Partial<EnvironmentThreadShell> = {}) =>
  ({
    environmentId: "studio",
    id,
    title: id,
    projectId: "project-1",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    blockedOnThreadWait: false,
    remoteWorking: false,
    pendingBackgroundTasks: [],
    latestRun: null,
    lastVisitedAt: null,
    archivedAt: null,
    source: {},
    ...change,
  }) as EnvironmentThreadShell;

describe("the threads voice may bring up", () => {
  const shells = [
    shell("listed"),
    shell("hidden"),
    shell("hidden-asks", { hasPendingUserInput: true }),
    shell("hidden-approval", { hasPendingApprovals: true }),
  ];
  const ids = (listed: ReadonlySet<string> | undefined, launched: readonly string[] = []) =>
    voiceListedShells(shells, listed, new Set(launched)).map((each) => each.id);

  it("are the ones Home lists, and hidden ones that wait on Thomas", () => {
    expect(ids(new Set(["studio:listed"]))).toEqual(["listed", "hidden-asks", "hidden-approval"]);
  });

  it("are only the waiting ones until Home's rules have run", () => {
    expect(ids(undefined)).toEqual(["hidden-asks", "hidden-approval"]);
  });

  it("include one voice started, whatever hides it", () => {
    expect(ids(new Set(), ["studio:hidden"])).toEqual(["hidden", "hidden-asks", "hidden-approval"]);
  });
});

it("takes what a finished thread says it needs until he answers, and never a guess", () => {
  const latestRun = { status: "completed", completedAt: "2026-12-27T10:00:00Z" } as never;
  const need = { kinds: ["approve"], time: null, noRush: false, what: "Merge it" } as const;
  const states = (id: string, change: Partial<EnvironmentThreadShell> = {}) =>
    shell(id, { latestRun, replyAsks: true, replyNeeds: [need], ...change });
  const before = "2026-12-27T09:00:00Z";
  const after = "2026-12-27T10:05:00Z";
  const marked = [
    states("waits", { latestUserAuthoredMessageAt: before }),
    shell("guessed", { latestRun, replyAsks: true }),
    // Its answer is still held in the queue, so the finished run is the latest.
    states("answered", { latestUserAuthoredMessageAt: after }),
    states("answered-older-server", { latestUserMessageAt: after }),
    states("still-open", {
      latestUserAuthoredMessageAt: after,
      openQuestions: { since: before, version: "q@1" },
    }),
    states("agent-wrote", { latestUserAuthoredMessageAt: before, latestUserMessageAt: after }),
  ];
  const { needs, asking } = voiceStatedNeeds(marked, "2026-12-27T11:00:00Z");
  expect([...needs]).toEqual([
    ["studio:still-open", [need]],
    ["studio:waits", [need]],
    ["studio:agent-wrote", [need]],
  ]);
  expect([...asking]).toEqual(["studio:still-open"]);
});

it("takes a question left open whatever its thread does, until it is closed", () => {
  const need = { kinds: ["decide"], time: null, noRush: false, what: "Which day?" } as const;
  const asks = (id: string, change: Partial<EnvironmentThreadShell>) =>
    shell(id, {
      replyAsks: true,
      replyNeeds: [need],
      openQuestions: { since: "2026-12-27T10:00:00Z", version: "q@1" },
      ...change,
    });
  const running = { status: "running", startedAt: "2026-12-27T09:00:00Z", completedAt: null };
  const over = { status: "completed", completedAt: "2026-12-27T10:01:00Z" };
  const { needs, asking } = voiceStatedNeeds(
    [
      asks("at-work", { latestRun: running as never }),
      // He wrote about something else.
      asks("told", {
        latestRun: over as never,
        latestUserAuthoredMessageAt: "2026-12-27T10:05:00Z",
      }),
      asks("snoozed", {
        latestRun: over as never,
        snoozedUntil: "2026-12-28T10:00:00Z",
        snoozedAt: "2026-12-27T10:30:00Z",
      }),
    ],
    "2026-12-27T11:00:00Z",
  );
  expect([...needs.keys()].sort()).toEqual(["studio:at-work", "studio:told"]);
  expect(asking).toEqual(new Set(["studio:at-work", "studio:told"]));
});

it("knows a thread is held by any request the agent stopped for, a secret card included", () => {
  const request = (id: string, type: "message" | "live", status = "pending") => ({
    id,
    kind: "user_input",
    status,
    createdAt: DateTime.makeUnsafe(0),
    responseCapability: { type },
  });
  const runs = ["waiting", "completed", "rolled_back"].map((status) => ({ id: status, status }));
  const secret = (secretStatus: string, runId = "waiting") => ({
    id: secretStatus,
    runId,
    type: "secret_request",
    secretStatus,
    startedAt: null,
    updatedAt: DateTime.makeUnsafe(0),
  });
  const held = (runtimeRequests: object[], turnItems: object[] = []) =>
    voiceThreadState({ ...v2Projection, runs, runtimeRequests, turnItems } as never).held === true;
  const later = request("later", "message");
  expect(held([later])).toBe(false);
  expect(held([request("first", "live"), later])).toBe(true);
  expect(held([request("first", "live", "resolved"), later])).toBe(false);
  expect(held([later], [secret("pending")])).toBe(true);
  expect(held([later], [secret("saved")])).toBe(false);
  for (const over of ["completed", "rolled_back"])
    expect(held([later], [secret("pending", over)])).toBe(false);
});

describe("a subagent's request", () => {
  const inside = (parentThreadId: string) =>
    ({ parentThreadId, relationshipToParent: "subagent" }) as EnvironmentThreadShell["lineage"];
  /** A shell as T3 builds it, with what its own thread asks. */
  const asking = (
    id: string,
    kind: "command" | "user_input" | undefined,
    change: Partial<EnvironmentThreadShell> = {},
  ) =>
    shell(id, {
      lineage: { parentThreadId: null, relationshipToParent: null } as never,
      hasPendingApprovals: kind === "command",
      hasPendingUserInput: kind === "user_input",
      ...change,
      source: {
        id,
        status: "running",
        activityRunStatus: "running",
        lineage: change.lineage ?? { parentThreadId: null, relationshipToParent: null },
        delegatedFrom: change.delegatedFrom ?? undefined,
        pendingRuntimeRequest:
          kind === undefined
            ? null
            : { id: `req-${id}`, kind, createdAt: DateTime.makeUnsafe("2026-12-25T22:00:00Z") },
      } as never,
    });
  const items = (...shells: EnvironmentThreadShell[]) =>
    voiceThreadItems(shells, {
      now: "2026-12-25T23:00:00Z",
      projectTitle: () => undefined,
      machine: () => "Studio",
    });

  it("keeps a held request quiet but lets a watch know it stopped", () => {
    expect(items(asking("proof", "user_input", { needsHeld: true }))[0]).toMatchObject({
      kind: "quiet",
      needsHeld: true,
      heldStop: true,
    });
    expect(items(asking("proof", undefined, { quietQuestions: true }))[0]?.needsHeld).toBe(true);
    expect(items(asking("proof", "command", { quietQuestions: true }))[0]).toMatchObject({
      kind: "approval",
    });
  });

  it("is carried by the thread it works for, through a nested subagent", () => {
    const [parent, reviewer, helper] = items(
      asking("parent", undefined, { pendingSubagentRequest: "approval" }),
      asking("reviewer", undefined, {
        lineage: inside("parent"),
        pendingSubagentRequest: "approval",
      }),
      asking("helper", "command", { lineage: inside("reviewer") }),
    );
    expect(parent).toMatchObject({ kind: "approval", askedBy: ["studio:helper"] });
    expect(parent).not.toHaveProperty("inside");
    expect(reviewer).toMatchObject({ inside: true });
    expect(helper).toMatchObject({ kind: "approval", inside: true });
  });

  it("leaves out a question the running parent answers itself, as T3 does", () => {
    const [parent] = items(
      asking("parent", undefined, { pendingSubagentRequest: "approval" }),
      asking("approves", "command", { lineage: inside("parent") }),
      asking("asks", "user_input", { lineage: inside("parent") }),
    );
    expect(parent).toMatchObject({ askedBy: ["studio:approves"] });
  });

  it("isn't Thomas's when the running parent that answers it is hidden", () => {
    const context = {
      now: "2026-12-25T23:00:00Z",
      projectTitle: () => undefined,
      machine: () => "Studio",
    };
    const shells = [
      asking("parent", undefined),
      asking("asks", "user_input", { lineage: inside("parent") }),
      asking("own", "user_input"),
    ];
    // "Inside" is what keeps a thread off the list of what needs him; the parent isn't named.
    expect(voiceListedItems(shells, undefined, new Set(), context)).toMatchObject([
      { title: "asks", inside: true },
      { title: "own" },
    ]);
    expect(voiceListedItems(shells, undefined, new Set(), context)[1]).not.toHaveProperty("inside");
  });

  it("is carried across machines for a delegated task", () => {
    const [parent, task] = items(
      asking("parent", undefined, { pendingSubagentRequest: "approval" }),
      asking("task", "command", {
        environmentId: "server" as never,
        delegatedFrom: { environmentId: "studio", threadId: "parent" } as never,
      }),
    );
    expect(parent).toMatchObject({ askedBy: ["server:task"] });
    expect(task).toMatchObject({ inside: true });
  });

  it("stays its own when the thread it works for isn't here", () => {
    const [archived, orphan] = items(
      asking("reviewer", "command", { lineage: inside("gone") }),
      asking("other", "command", { lineage: inside("missing") }),
      asking("gone", undefined, { archivedAt: "2026-12-25T00:00:00Z" as never }),
    );
    expect(archived).not.toHaveProperty("inside");
    expect(orphan).not.toHaveProperty("inside");
  });
});
