// oxlint-disable effecttsgo/global-date -- voice runs outside Effect
// Custom (tkstang/voice): voice's reads over the client's T3 state, across every connected
// environment. See fork/features/voice.md.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import type { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { createOrchestrationEnvironmentAtoms } from "@t3tools/client-runtime/state/orchestration";
import {
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import {
  voiceListedItems,
  voiceThreadItems,
  voiceThreadState,
  type VoiceMachine,
  type VoiceReads,
} from "./voiceReads.logic.ts";

const SEARCH_LIMIT = 20;

/** Which threads one voice mode may bring up, held by `createVoiceMode`. */
export interface VoiceListScope {
  /** What the client's hide rules list; undefined until they have run. */
  readonly listed: () => ReadonlySet<string> | undefined;
  /** Threads this session started: Thomas asked for them aloud, whatever rule hides them. */
  readonly launched: () => ReadonlySet<string>;
}

export interface VoiceReadsPlatform<R, ER> {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, ER>;
  readonly threadSearch: ReturnType<typeof createOrchestrationEnvironmentAtoms>["threadSearch"];
  readonly machines: () => readonly VoiceMachine[];
  readonly projects: () => readonly EnvironmentProject[];
  readonly shells: () => readonly EnvironmentThreadShell[];
}

export function createVoiceReads<R, ER>(
  platform: VoiceReadsPlatform<R, ER>,
): {
  readonly read: VoiceReads["read"];
  readonly scoped: (scope: VoiceListScope) => VoiceReads;
} {
  const { registry } = platform;
  // One read per call: no chat subscription and no visit, so reading never marks a thread read.
  const projectionQuery = createEnvironmentRpcQueryAtomFamily(platform.runtime, {
    label: "voice-thread-read",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    staleTimeMs: 0,
    idleTtlMs: 0,
  });

  function itemContext(): Parameters<typeof voiceThreadItems>[1] {
    const labels = new Map(
      platform.machines().map((machine) => [machine.environmentId, machine.label]),
    );
    const projects = new Map(
      platform
        .projects()
        .map((project) => [`${project.environmentId}:${project.id}`, project.title]),
    );
    return {
      now: new Date().toISOString(),
      projectTitle: (environmentId, projectId) => projects.get(`${environmentId}:${projectId}`),
      machine: (environmentId) => labels.get(environmentId) ?? "an unnamed environment",
    };
  }

  const read: VoiceReads["read"] = async (environmentId, threadId) => {
    const result = await executeAtomQuery(
      registry,
      projectionQuery({
        environmentId: environmentId as EnvironmentId,
        input: { threadId: threadId as ThreadId, acceptPrunedOffWindowMessages: true },
      }),
      { reportFailure: false, refresh: true },
    );
    return result._tag === "Success" ? voiceThreadState(result.value) : "thread-unavailable";
  };

  return {
    read,
    scoped: (scope) => ({
      machines: platform.machines,
      limited: () => scope.listed() === undefined,
      items: () =>
        voiceListedItems(platform.shells(), scope.listed(), scope.launched(), itemContext()),
      reachable: () => voiceThreadItems(platform.shells(), itemContext()),
      read,
      search: async (environmentId, query) => {
        const result = await executeAtomQuery(
          registry,
          platform.threadSearch({
            environmentId: environmentId as EnvironmentId,
            input: { query, limit: SEARCH_LIMIT },
          }),
          { reportFailure: false, refresh: true },
        );
        return result._tag === "Success"
          ? result.value.matches.map((match) => ({ threadId: match.threadId }))
          : "unavailable";
      },
    }),
  };
}
