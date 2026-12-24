import type { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import {
  buildAutomationTaskIndex,
  collectAutomationThreadKeys,
  EMPTY_AUTOMATION_TASK_INDEX,
  type AutomationShellInput,
  type AutomationTaskIndex,
  type AutomationTaskInput,
} from "./automationThreads.logic";

const NO_KEYS: ReadonlySet<string> = new Set();

type TaskResult = AsyncResult.AsyncResult<
  { readonly tasks: ReadonlyArray<AutomationTaskInput> },
  unknown
>;

export interface AutomationKeysAtomSources {
  /** One environment's live task list. */
  readonly tasks: (environmentId: EnvironmentId) => Atom.Atom<TaskResult>;
  readonly connectedIds: Atom.Atom<ReadonlyArray<EnvironmentId>>;
  /** One environment's raw V2 thread shells. */
  readonly threads: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<ReadonlyArray<AutomationShellInput>>;
}

/**
 * Both are keyed by the newline-joined environments that list rows. Each host's last task index
 * outlives its connection: its rows stay listed, so they must keep their classification.
 */
export function makeAutomationAtoms(sources: AutomationKeysAtomSources) {
  const lastIndex = new Map<EnvironmentId, AutomationTaskIndex>();
  const lastResult = new Map<EnvironmentId, TaskResult>();
  /** The result held when the host dropped. It says nothing about tasks changed since. */
  const staleResult = new Map<EnvironmentId, TaskResult | undefined>();
  const judged = new Set<EnvironmentId>();
  /** Keeps the maps current. A new object each time, so readers run again. */
  const taskState = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      if (!get(sources.connectedIds).includes(environmentId)) {
        staleResult.set(environmentId, lastResult.get(environmentId));
        return {};
      }
      const result = get(sources.tasks(environmentId));
      lastResult.set(environmentId, result);
      const tasks = AsyncResult.getOrElse(result, () => null)?.tasks;
      if (tasks !== undefined) {
        lastIndex.set(
          environmentId,
          tasks.length > 0 ? buildAutomationTaskIndex(tasks) : EMPTY_AUTOMATION_TASK_INDEX,
        );
      }
      if (AsyncResult.isSuccess(result) && result !== staleResult.get(environmentId))
        judged.add(environmentId);
      else judged.delete(environmentId);
      return {};
    }),
  );
  const keys = Atom.family((rowKey: string) => {
    let previous: ReadonlySet<string> = NO_KEYS;
    return Atom.make((get): ReadonlySet<string> => {
      const next = collectAutomationThreadKeys(
        split(rowKey).map((environmentId) => {
          get(taskState(environmentId));
          return {
            environmentId,
            threads: get(sources.threads(environmentId)),
            index: lastIndex.get(environmentId) ?? EMPTY_AUTOMATION_TASK_INDEX,
          };
        }),
      );
      // Keep identity across streaming ticks so the sidebar does not re-filter for nothing.
      if (next.size === previous.size && [...next].every((k) => previous.has(k))) return previous;
      previous = next;
      return next;
    }).pipe(Atom.withLabel(`custom-automation-thread-keys:${rowKey}`));
  });
  /**
   * Hosts, newline-joined, whose tasks haven't loaded over their latest connection, so an
   * automation may look like any other thread.
   */
  const unjudged = Atom.family((rowKey: string) =>
    Atom.make((get): string =>
      split(rowKey)
        .filter((environmentId) => {
          get(taskState(environmentId));
          return !judged.has(environmentId);
        })
        .join("\n"),
    ),
  );
  return { keys, unjudged };
}

const split = (key: string) => (key === "" ? [] : key.split("\n")) as EnvironmentId[];
