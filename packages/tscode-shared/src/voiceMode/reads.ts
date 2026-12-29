// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers -- voice runs outside Effect
// Custom (tkstang/voice): voice's reads over the client's T3 state, across every connected
// environment. See fork/features/voice.md.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { EnvironmentAuthorizationError } from "@t3tools/contracts/auth";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { ProjectReadFileError } from "@t3tools/contracts/project";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { isFilePreviewDecodeError, FILE_TEXT_PREVIEW_MAX_BYTES } from "@t3tools/shared/filePreview";
import { projectScriptCwd } from "@t3tools/shared/projectScripts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import {
  type EnvironmentRegistry,
  EnvironmentSupervisor,
} from "@t3tools/client-runtime/connection";
import { readFilePreviewResponse } from "@t3tools/client-runtime/file-preview";
import { request } from "@t3tools/client-runtime/rpc";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { createOrchestrationEnvironmentAtoms } from "@t3tools/client-runtime/state/orchestration";
import {
  createEnvironmentQueryAtomFamily,
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  voiceListedItems,
  voiceStatedNeeds,
  voiceThreadItems,
  voiceThreadState,
  type VoiceAttachment,
  type VoiceFileFailure,
  type VoiceFiles,
  type VoiceMachine,
  type VoiceReads,
  type VoiceReplies,
} from "./voiceReads.logic.ts";

const SEARCH_LIMIT = 20;
const DOWNLOAD_TIMEOUT_MS = 15_000;

const isReadFileError = Schema.is(ProjectReadFileError);
const isAuthorizationError = Schema.is(EnvironmentAuthorizationError);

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
  /** Without marks from replies, which belong in `replies`. */
  readonly shells: () => readonly EnvironmentThreadShell[];
  /** The shells marked by `markReplyAsk` and `markOpenQuestions`, and those whose reply is still to be read. */
  readonly replies?: () => {
    readonly marked: readonly EnvironmentThreadShell[];
    readonly unread: readonly EnvironmentThreadShell[];
    readonly questionsStale?: boolean;
  };
  /** Downloads a pasted or attached file. React Native's own can't stream one: pass Expo's. */
  readonly fetch?: (
    url: string,
    init: { readonly signal: AbortSignal; readonly headers: Readonly<Record<string, string>> },
  ) => Promise<Pick<Response, "ok" | "status" | "body">>;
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

  const fileQuery = createEnvironmentRpcQueryAtomFamily(platform.runtime, {
    label: "voice-file-read",
    tag: WS_METHODS.projectsReadFile,
    staleTimeMs: 0,
    idleTtlMs: 0,
  });
  const attachmentUrlQuery = createEnvironmentQueryAtomFamily(platform.runtime, {
    label: "voice-attachment-url",
    staleTimeMs: 0,
    idleTtlMs: 0,
    execute: Effect.fn("voice.attachmentUrl")(function* (
      attachment: Pick<VoiceAttachment, "id" | "name" | "mimeType">,
    ) {
      const { relativeUrl } = yield* request(WS_METHODS.assetsCreateUrl, {
        resource: {
          _tag: "attachment",
          attachmentId: attachment.id,
          fileName: attachment.name,
          mimeType: attachment.mimeType,
        },
      });
      const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
      const prepared = Option.getOrNull(yield* SubscriptionRef.get(supervisor.prepared));
      return prepared === null ? null : resolveAssetUrl(prepared.httpBaseUrl, relativeUrl);
    }),
  });

  const files: VoiceFiles = {
    folder: (environmentId, threadId) => {
      const shell = platform
        .shells()
        .find((entry) => entry.environmentId === environmentId && entry.id === threadId);
      const project = platform
        .projects()
        .find((entry) => entry.environmentId === environmentId && entry.id === shell?.projectId);
      return shell === undefined || project === undefined
        ? undefined
        : projectScriptCwd({
            project: { cwd: project.workspaceRoot },
            worktreePath: shell.worktreePath,
          });
    },
    read: async (environmentId, folder, path) => {
      const result = await executeAtomQuery(
        registry,
        fileQuery({
          environmentId: environmentId as EnvironmentId,
          input: { cwd: folder, relativePath: path, allowMissing: true },
        }),
        { reportFailure: false, refresh: true },
      );
      if (result._tag === "Failure")
        return { error: fileFailure(squashAtomCommandFailure(result)) };
      const { contents, exists, readOnly, truncated } = result.value;
      if (exists === false) return { error: "file-missing" };
      return readOnly === true ? { error: "file-outside" } : { text: contents, truncated };
    },
    attachment: async (environmentId, { id, name, mimeType, sizeBytes }) => {
      const url = await executeAtomQuery(
        registry,
        attachmentUrlQuery({
          environmentId: environmentId as EnvironmentId,
          input: { id, name, mimeType },
        }),
        { reportFailure: false, refresh: true },
      );
      if (url._tag === "Failure" || url.value === null) return { error: "file-unreadable" };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
      try {
        const { signal } = controller;
        const response = await (platform.fetch ?? fetch)(url.value, {
          signal,
          headers: { Range: `bytes=0-${FILE_TEXT_PREVIEW_MAX_BYTES}` },
        });
        return await readFilePreviewResponse(response, signal, sizeBytes);
      } catch (cause) {
        return { error: isFilePreviewDecodeError(cause) ? "file-not-text" : "file-unreadable" };
      } finally {
        clearTimeout(timer);
      }
    },
  };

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

  const replies = (): VoiceReplies => {
    const {
      marked,
      unread,
      questionsStale = false,
    } = platform.replies?.() ?? { marked: [], unread: [] };
    return {
      ...voiceStatedNeeds(marked, new Date().toISOString()),
      questionsStale,
      unreadOn: new Set(unread.map((shell) => shell.environmentId)),
    };
  };

  return {
    read,
    scoped: (scope) => ({
      replies,
      machines: platform.machines,
      limited: () => scope.listed() === undefined,
      items: () =>
        voiceListedItems(platform.shells(), scope.listed(), scope.launched(), itemContext()),
      reachable: () => voiceThreadItems(platform.shells(), itemContext()),
      read,
      files,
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

function fileFailure(error: unknown): VoiceFileFailure {
  if (isAuthorizationError(error)) return "file-no-access";
  switch (isReadFileError(error) ? error.failure : undefined) {
    case "binary_file":
    case "path_not_file":
      return "file-not-text";
    case "workspace_path_outside_root":
    case "resolved_path_outside_root":
      return "file-outside";
    default:
      return "file-unreadable";
  }
}
