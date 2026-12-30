import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { expect, it } from "vite-plus/test";
import { answerOutcome, classify, runOutcome, runTaskId } from "./automationRuns.logic";
import { unbindDraftFromThread } from "../../settings/scheduledTasksSettings.logic";
import {
  automationInput,
  configurationChanged,
  editAutomation,
  readCheck,
  writeCheck,
} from "./automationDraft.logic";
import { automationRows, initialFilters, listAutomations, problemCount } from "./automations.logic";

const task: ScheduledTask = {
  id: ScheduledTaskId.make("daily"),
  title: "Check releases",
  prompt: "Summarize release notes",
  enabled: true,
  schedule: { type: "interval", everyMs: 900000 },
  projectId: ProjectId.make("project"),
  threadId: ThreadId.make("dest"),
  threadMode: "continue",
  sendMode: "auto",
  workspaceStrategy: { type: "worktree", baseRef: "origin/release", startFromOrigin: false },
  modelSelection: {
    instanceId: ProviderInstanceId.make("worker"),
    model: "small",
    options: [{ id: "effort", value: "high" }],
  },
  runtimeMode: "approval-required",
  interactionMode: "plan",
  createdBy: "agent",
  creationSource: "mcp",
  createdAt: "2026-09-17T00:00:00.000Z",
  updatedAt: "2026-09-17T00:00:00.000Z",
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
  gateScript: "test -e ready",
};
const options = { model: null, baseRef: "main", gates: true, threadModes: true, sendMode: true };
it("a name edit round-trips hidden launch settings and keeps server-only webhook values", () => {
  const input = automationInput({ ...editAutomation(task), title: "Releases" }, task, options);
  expect(input).toMatchObject({
    id: task.id,
    requireExisting: true,
    title: "Releases",
    prompt: task.prompt,
    enabled: true,
    schedule: task.schedule,
    projectId: task.projectId,
    threadId: task.threadId,
    threadMode: "continue",
    workspaceStrategy: task.workspaceStrategy,
    modelSelection: task.modelSelection,
    runtimeMode: "approval-required",
    interactionMode: "plan",
    creationSource: "mcp",
    gateScript: task.gateScript,
  });
  expect(input).not.toHaveProperty("unbindThread");
  expect(input).not.toHaveProperty("sendMode");
  const hook: ScheduledTask = {
    ...task,
    schedule: {
      type: "webhook",
      signature: { header: "x-signature", encoding: "hex", prefix: "sha256=" },
      maxDeliveryAgeMinutes: 5,
      filters: [{ path: "body.legacy.", op: "exists" }],
      dedupe: { replayKey: "{{body.id}}" },
    },
  };
  // Omission inherits legacy filters, deduplication and the write-only secret. Empty values clear them.
  expect(automationInput(editAutomation(hook), hook, options)?.schedule).toStrictEqual({
    type: "webhook",
    signature: { header: "x-signature", encoding: "hex", prefix: "sha256=" },
    maxDeliveryAgeMinutes: 5,
  });
  expect(configurationChanged(task, { ...task, runCount: 1, lastRunStatus: "running" })).toBe(
    false,
  );
  expect(configurationChanged(task, { ...task, sendMode: "queue" })).toBe(false);
});

it("copying a paused task starts enabled with its complete multi-repository workspace", () => {
  const source: ScheduledTask = {
    ...task,
    enabled: false,
    workspaceStrategy: {
      type: "worktree",
      branch: "updates",
      baseRef: "release",
      repositories: [{ path: "tools" }, { path: "client" }],
      discoveredOptional: true,
    },
  };
  const copy = { ...editAutomation(source), editingId: null, savedThreadId: "" };
  const input = automationInput(copy, null, options);
  expect(input).toMatchObject({
    enabled: true,
    sendMode: "auto",
    workspaceStrategy: source.workspaceStrategy,
  });
  expect(input).not.toHaveProperty("id");
});

it("returning to a bound thread restores its root checkout after choosing a new thread", () => {
  const source: ScheduledTask = { ...task, workspaceStrategy: { type: "root", branch: "stable" } };
  const draft = editAutomation(source);
  const unbound = { ...draft, ...unbindDraftFromThread(draft), threadMode: "new_thread" as const };
  expect(automationInput(unbound, source, options)?.workspaceStrategy.type).toBe("worktree");
  const rebound = { ...unbound, threadMode: "continue" as const, threadId: draft.threadId };
  expect(automationInput(rebound, source, options)?.workspaceStrategy).toEqual(
    source.workspaceStrategy,
  );
});

it("saving an open draft keeps a newer pause or resume without a conflict", () => {
  for (const enabled of [true, false]) {
    const original = { ...task, enabled: !enabled };
    const live = { ...task, enabled };
    expect(automationInput(editAutomation(original), live, options)?.enabled).toBe(enabled);
    expect(configurationChanged(original, live)).toBe(false);
  }
});

it("only strips an exact generated first line and preserves the rest byte for byte", () => {
  const hours = { from: 7, until: 9 };
  const handwritten =
    'case "$(date +%H)" in 07|08) ;; *) exit 2 ;; esac # TS Code hours 7-9\n  test -f ready\n';
  expect(readCheck(handwritten)).toEqual({ hours: null, check: handwritten });
  expect(writeCheck(null, handwritten)).toBe(handwritten);
  expect(readCheck(writeCheck(hours, handwritten))).toEqual({ hours, check: handwritten });
  expect(readCheck(writeCheck(hours, ""))).toEqual({ hours, check: "" });
  expect(readCheck()).toEqual({ hours: null, check: "" });
});

it("uses the server's padded clock and excludes the end hour, also across midnight", () => {
  expect(writeCheck({ from: 7, until: 9 }, "")).toBe(
    'case "$(date +%H)" in 07|08) ;; *) exit 1 ;; esac # TS Code hours 7-9',
  );
  expect(writeCheck({ from: 22, until: 2 }, "test -f ready")).toBe(
    'case "$(date +%H)" in 22|23|00|01) ;; *) exit 1 ;; esac # TS Code hours 22-2\ntest -f ready',
  );
});

it("scopes duplicate ids and creator ownership by machine, and never counts paused failures as problems", () => {
  const east = EnvironmentId.make("east"),
    west = EnvironmentId.make("west");
  const hosts = [
    {
      environmentId: east,
      machine: "East",
      canOperate: true,
      timeZone: undefined,
      tasks: [
        { ...task, createdFrom: { threadId: ThreadId.make("first") }, blockedByPolicy: "Blocked" },
      ],
    },
    {
      environmentId: west,
      machine: "West",
      canOperate: true,
      timeZone: undefined,
      tasks: [{ ...task, enabled: false, lastRunStatus: "failed" as const }],
    },
  ];
  const rows = automationRows(
    hosts,
    new Map([
      ["east:dest", { title: "Lime" }],
      ["west:dest", { title: "Pear" }],
      ["east:lead", { title: "[Capt] Delta" }],
    ]),
    [{ captain: "east:lead", firstMate: "east:first", mates: ["east:first"] }],
    new Map([["east:dest", { captain: "west:other", mate: "east:dest" }]]),
    () => "Fruit",
  );
  const list = listAutomations(
    rows,
    { ...initialFilters, status: "Problems", query: "delta" },
    { sort: "Name", descending: false, group: "Machine" },
  );
  expect(list.counts).toEqual({ Active: 1, Paused: 1, Problems: 1, All: 2 });
  expect(problemCount(hosts)).toBe(1);
  expect(list.buckets.get("East")?.map((row) => row.name)).toEqual(["Check releases · Lime"]);
  expect(list.matches.map((row) => row.key)).toEqual(["east:daily"]);
});

it("identifies scheduled messages even when the task or webhook delivery ID contains colons", () => {
  expect(runTaskId("scheduled-task-message:scheduled-task:reef:42:scheduled")).toBe(
    "scheduled-task:reef",
  );
  expect(runTaskId("scheduled-task-message:scheduled-task:reef:webhook:delivery:123")).toBe(
    "scheduled-task:reef",
  );
  expect(runTaskId("scheduled-task-message:reef:now:manual")).toBeNull();
  expect(runTaskId("human:reef:42:scheduled")).toBeNull();
});

it("only folds the exact closing marker and never hides a failed run", () => {
  const text = "No changes.\r\nRun result: nothing new\r\n";
  const quiet = classify({ messageId: MessageId.make("reply"), text });
  expect(runOutcome("completed", quiet)).toBe("Nothing new");
  expect(runOutcome("failed", quiet)).toBe("Failed");
  expect(runOutcome("running", quiet)).toBe("Running");
  expect(answerOutcome(text + "A new alert.")).toBe("Done");
  expect(answerOutcome("Run result: nothing new ")).toBe("Done");
  expect(answerOutcome("Nothing new.")).toBe("Done");
  const request = "**Needs you:** Decide · under a minute\nShip today?";
  expect(answerOutcome(request)).toBe("Asked you");
  expect(answerOutcome(request + "\n\nAlready resolved.")).toBe("Done");
  expect(answerOutcome("```\n" + request + "\n```")).toBe("Done");
});

it("a closing Needs you: nothing supersedes a request earlier in the reply", () => {
  expect(
    answerOutcome(
      "**Needs you:** Approve · under a minute\nPublish the notes?\n\n**Needs you:** nothing",
    ),
  ).toBe("Done");
});
