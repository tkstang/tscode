import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import { makeAutomationAtoms } from "./automationKeysAtom";
import type { AutomationShellInput, AutomationTaskInput } from "./automationThreads.logic";

const projectId = ProjectId.make("project-1");
const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");

const runTask = {
  id: "task-1",
  title: "Hourly PR check",
  projectId,
  threadId: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  schedule: { type: "interval", intervalMs: 3_600_000 },
  createdBy: "user",
  creationSource: "web",
  lastRunAt: "2026-12-02T10:00:00.000Z",
} as unknown as AutomationTaskInput;

const runThread: AutomationShellInput = {
  id: ThreadId.make("run-1"),
  projectId,
  title: "Hourly PR check",
  createdBy: "user",
  creationSource: "web",
  createdAt: new Date("2026-12-02T10:00:00.000Z") as never,
  latestUserMessageAt: "2026-12-02T10:00:01.000Z",
  latestUserAuthoredMessageAt: null,
};

type TaskResult = AsyncResult.AsyncResult<
  { readonly tasks: ReadonlyArray<AutomationTaskInput> },
  unknown
>;

const rows = [local, remote].join("\n");

describe("makeAutomationAtoms", () => {
  function setup(first: TaskResult) {
    const tasks = Atom.make<TaskResult>(first);
    const connectedIds = Atom.make<ReadonlyArray<EnvironmentId>>([local, remote]);
    const none = Atom.make<TaskResult>(AsyncResult.success({ tasks: [] }));
    const threads = Atom.make<ReadonlyArray<AutomationShellInput>>([runThread]);
    const noThreads = Atom.make<ReadonlyArray<AutomationShellInput>>([]);
    const atoms = makeAutomationAtoms({
      connectedIds,
      tasks: (environmentId) => (environmentId === remote ? tasks : none),
      threads: (environmentId) => (environmentId === remote ? threads : noThreads),
    });
    const registry = AtomRegistry.make();
    registry.mount(atoms.keys(rows));
    registry.mount(atoms.unjudged(rows));
    return {
      registry,
      load: (result: TaskResult) => registry.set(tasks, result),
      connect: (ids: ReadonlyArray<EnvironmentId>) => registry.set(connectedIds, ids),
      keys: () => [...registry.get(atoms.keys(rows))],
      unjudged: () => registry.get(atoms.unjudged(rows)),
    };
  }

  it("keeps a disconnected host's last task index while its rows are still listed", () => {
    const h = setup(AsyncResult.success({ tasks: [runTask] }));
    expect(h.keys()).toEqual(["remote:run-1"]);
    h.connect([local]);
    expect(h.keys()).toEqual(["remote:run-1"]);
    h.registry.dispose();
  });

  it("names a host until its tasks load, though it has none", () => {
    const h = setup(AsyncResult.initial(true));
    expect(h.unjudged()).toBe("remote");
    h.load(AsyncResult.success({ tasks: [] }));
    expect(h.unjudged()).toBe("");
    h.registry.dispose();
  });

  it("names a reconnected host until its tasks load again, since they may have changed", () => {
    const h = setup(AsyncResult.success({ tasks: [] }));
    h.connect([local]);
    // Its rows and its tasks are as of the same moment.
    expect(h.unjudged()).toBe("");
    h.connect([local, remote]);
    expect(h.unjudged()).toBe("remote");
    h.load(AsyncResult.success({ tasks: [runTask] }));
    expect(h.unjudged()).toBe("");
    expect(h.keys()).toEqual(["remote:run-1"]);
    h.registry.dispose();
  });
});
