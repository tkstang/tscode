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

export const AUTOMATION_KEYS_SEPARATOR = "\u0001";
const NO_KEYS: ReadonlySet<string> = new Set();

export interface AutomationKeysAtomSources {
  /** One environment's live task list. */
  readonly tasks: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<
    AsyncResult.AsyncResult<{ readonly tasks: ReadonlyArray<AutomationTaskInput> }, unknown>
  >;
  /** One environment's raw V2 thread shells. */
  readonly threads: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<ReadonlyArray<AutomationShellInput>>;
}

/**
 * Keys are `rowEnvironmentIds \u0001 connectedEnvironmentIds`. Each host's
 * last task index is held by the families, not by one key's atom: a host that disconnects
 * changes the key, and its rows, still listed, must keep their classification.
 */
export function makeAutomationAtoms(sources: AutomationKeysAtomSources) {
  const lastIndexByEnvironment = new Map<EnvironmentId, AutomationTaskIndex>();
  /** Keeps the map current. A new object each time, so readers run again though no key changed. */
  const indexed = Atom.family((connectedKey: string) =>
    Atom.make((get) => {
      for (const environmentId of split(connectedKey)) {
        const tasks = AsyncResult.getOrElse(get(sources.tasks(environmentId)), () => null)?.tasks;
        if (tasks === undefined) continue;
        lastIndexByEnvironment.set(
          environmentId,
          tasks.length > 0 ? buildAutomationTaskIndex(tasks) : EMPTY_AUTOMATION_TASK_INDEX,
        );
      }
      return {};
    }),
  );
  const keys = Atom.family((key: string) => {
    const [rowKey, connectedKey] = key.split(AUTOMATION_KEYS_SEPARATOR) as [string, string];
    let previous: ReadonlySet<string> = NO_KEYS;
    return Atom.make((get): ReadonlySet<string> => {
      if (rowKey === "") return NO_KEYS;
      get(indexed(connectedKey));
      const next = collectAutomationThreadKeys(
        split(rowKey).map((environmentId) => ({
          environmentId,
          threads: get(sources.threads(environmentId)),
          index: lastIndexByEnvironment.get(environmentId) ?? EMPTY_AUTOMATION_TASK_INDEX,
        })),
      );
      // Keep identity across streaming ticks so the sidebar does not re-filter for nothing.
      if (next.size === previous.size && [...next].every((k) => previous.has(k))) return previous;
      previous = next;
      return next;
    }).pipe(Atom.withLabel(`custom-automation-thread-keys:${key}`));
  });
  /** Hosts, newline-joined, whose tasks never loaded: their automations look like other threads. */
  const unindexed = Atom.family((key: string) => {
    const [rowKey, connectedKey] = key.split(AUTOMATION_KEYS_SEPARATOR) as [string, string];
    return Atom.make((get): string => {
      get(indexed(connectedKey));
      return split(rowKey)
        .filter((environmentId) => !lastIndexByEnvironment.has(environmentId))
        .join("\n");
    });
  });
  return { keys, unindexed };
}

const split = (key: string) => (key === "" ? [] : key.split("\n")) as EnvironmentId[];
