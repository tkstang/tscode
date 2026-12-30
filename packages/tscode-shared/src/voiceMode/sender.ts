// oxlint-disable effecttsgo/global-date -- voice runs outside Effect
// Custom (tkstang/voice): sends a confirmed voice act to T3 with the client's own commands, as the
// matching button would (decision V3). See fork/features/voice.md.
import {
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
  squashAtomCommandFailure,
  type AtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { withCommandDispatch } from "@t3tools/client-runtime/operations";
import type { createThreadEnvironmentAtoms } from "@t3tools/client-runtime/state/threads";
import { sendingVoiceAnswer } from "@t3tools/client-runtime/state/thread-requests";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  MessageId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import type { ActSender, SendResult } from "./acts.logic.ts";
import type { VoiceActRequest } from "./intents.logic.ts";
import { activeRun, questionSignature, type VoiceReads } from "./voiceReads.logic.ts";
import { snoozeInstant } from "./window.logic.ts";

const TRIAGE: ReadonlySet<VoiceActRequest["kind"]> = new Set([
  "settle",
  "unsettle",
  "snooze",
  "unsnooze",
]);

function environmentOf(request: VoiceActRequest): EnvironmentId {
  return (
    "target" in request ? request.target.environmentId : request.environmentId
  ) as EnvironmentId;
}

type Settled = Parameters<typeof isAtomCommandOutcomeUnknown>[0];

/** Sent, refused, or unknown: a lost connection, or a message T3 never confirmed. */
function outcome(result: Settled): SendResult {
  if (result._tag === "Success") {
    // Saved on this device: its replay can still be discarded when newer work arrives.
    if (ThreadUndo.queuedOnDevice(result.value)) return { outcome: "unknown" };
    return { outcome: "sent" };
  }
  if (isAtomCommandOutcomeUnknown(result)) return { outcome: "unknown" };
  const error = squashAtomCommandFailure(result);
  const message = error instanceof Error ? error.message : String(error);
  if (/did not confirm the message/iu.test(message)) return { outcome: "unknown" };
  const tag =
    typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : "refused";
  return { outcome: "refused", code: tag };
}

type ThreadCommands = ReturnType<typeof createThreadEnvironmentAtoms>;

export interface VoiceSenderPlatform {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly commands: Pick<
    ThreadCommands,
    | "startTurn"
    | "respondToUserInput"
    | "dismissUserInput"
    | "snooze"
    | "unsnooze"
    | "settle"
    | "unsettle"
    | "visit"
    | "markUnread"
  >;
  /** Sends a message to an existing thread. */
  readonly startComposerTurn: ThreadCommands["startTurn"];
  readonly mayOperate: (environmentId: EnvironmentId) => boolean;
  /** Settle and snooze queue while a host is offline, so they need only not be denied. */
  readonly mayTriage: (environmentId: EnvironmentId) => boolean;
  readonly withThreadQuestions?: (
    ref: { environmentId: EnvironmentId; threadId: ThreadId },
    until: string | null,
  ) => () => Promise<unknown>;
  readonly threadShell: (ref: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
  }) =>
    | (Pick<
        EnvironmentThreadShell,
        "runtimeMode" | "interactionMode" | "hasPendingApprovals" | "hasPendingUserInput"
      > & {
        readonly source: Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest">;
      })
    | null
    | undefined;
  readonly read: VoiceReads["read"];
  /**
   * Whether the user has typed or attached something for this question and not sent it. Answering the
   * question here would throw it away.
   */
  readonly hasUnsentAnswer?: (
    environmentId: EnvironmentId,
    threadId: ThreadId,
    requestId: RuntimeRequestId,
  ) => boolean;
  readonly newMessageId: () => MessageId;
  /** False: a message lost with its connection is unknown, never sent again by itself. */
  readonly resendAfterSocketLoss?: boolean;
  readonly creationSource?: "mobile";
  readonly newThreadId: () => ThreadId;
}

/** The user's own unsent answer to the question an act would answer. */
const discards = (platform: VoiceSenderPlatform, request: VoiceActRequest): boolean =>
  request.kind === "answer" &&
  platform.hasUnsentAnswer?.(
    environmentOf(request),
    request.target.threadId as ThreadId,
    request.requestId as RuntimeRequestId,
  ) === true;

export const createVoiceSender = (platform: VoiceSenderPlatform): ActSender => ({
  refusal: (request) => {
    const environmentId = environmentOf(request);
    const permitted = TRIAGE.has(request.kind)
      ? platform.mayTriage(environmentId)
      : platform.mayOperate(environmentId);
    if (!permitted) return "not-permitted";
    return discards(platform, request) ? "typed-answer-unsent" : undefined;
  },
  send: async (request, mayGo) => {
    let stopped: string | undefined;
    const leaving = () => {
      // He may have left, or begun typing an answer, while an earlier command held this one.
      stopped = !mayGo()
        ? "app-not-open"
        : discards(platform, request)
          ? "typed-answer-unsent"
          : undefined;
      if (stopped !== undefined) throw new Error("This may no longer be sent.");
    };
    /** Asks once more as it leaves: a command first waits for the thread's earlier ones. */
    const dispatch = async <W, A, E>(
      command: AtomCommand<W, A, E>,
      target: W,
    ): Promise<SendResult> => {
      const guarded: AtomCommand<W, A, E> = {
        label: command.label,
        run: (registry, value) =>
          withCommandDispatch(command.run(registry, value), leaving).pipe(
            Effect.map((result) => result.value),
          ),
      };
      const result = await runAtomCommand(platform.registry, guarded, target, {
        reportDefect: false,
      });
      return stopped === undefined ? outcome(result) : { outcome: "refused", code: stopped };
    };
    const environmentId = environmentOf(request);
    const now = new Date();
    const client = {
      ...(platform.resendAfterSocketLoss === undefined
        ? {}
        : { resendAfterSocketLoss: platform.resendAfterSocketLoss }),
      ...(platform.creationSource === undefined ? {} : { creationSource: platform.creationSource }),
      // A launch leaves by a request of its own, which `withCommandDispatch` does not see.
      onSent: leaving,
    };
    if (request.kind === "launch") {
      const createdAt = now.toISOString();
      const messageId = platform.newMessageId();
      const input = {
        threadId: platform.newThreadId(),
        message: {
          messageId,
          role: "user" as const,
          text: request.prompt,
          attachments: [],
        },
        modelSelection: request.modelSelection,
        runtimeMode: request.runtimeMode,
        interactionMode: "default" as const,
        createdAt,
        ...client,
        bootstrap: {
          createThread: {
            projectId: request.projectId as ProjectId,
            title: request.title,
            modelSelection: request.modelSelection,
            runtimeMode: request.runtimeMode,
            interactionMode: "default" as const,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
      };
      const result = await dispatch(platform.commands.startTurn, {
        environmentId,
        input,
      });
      return result.outcome === "refused"
        ? result
        : { ...result, threadId: input.threadId, messageId };
    }
    const threadId = request.target.threadId as ThreadId;
    switch (request.kind) {
      case "answer": {
        // Read once more as it leaves: a changed question is refused, never answered.
        const now = await platform.read(environmentId, threadId);
        if (typeof now === "string" || questionSignature(now) !== request.signature)
          return { outcome: "refused", code: "question-changed" };
        // He may have begun typing during that read.
        if (discards(platform, request)) return { outcome: "refused", code: "typed-answer-unsent" };
        if (!mayGo()) return { outcome: "refused", code: "app-not-open" };
        const requestId = request.requestId as RuntimeRequestId;
        // The agent isn't waiting on this one, so "end your turn" would stop its other work.
        if (
          request.closes === "" &&
          now.pending?.kind === "question" &&
          now.pending.responseMode === "message"
        )
          return await dispatch(platform.commands.dismissUserInput, {
            environmentId,
            input: { threadId, requestId },
          });
        const answers: Record<string, string | string[]> = {};
        for (const [id, value] of Object.entries(request.answers))
          answers[id] = typeof value === "string" ? value : [...value];
        const notSent = sendingVoiceAnswer(environmentId, threadId, requestId, answers);
        const result = await dispatch(platform.commands.respondToUserInput, {
          environmentId,
          input: { threadId, requestId, answers },
        });
        if (result.outcome === "refused") notSent();
        if (result.outcome !== "sent") return result;
        // The orchestrator dispatches async answers as messages, queued or steered.
        if (now.pending?.kind === "question" && now.pending.responseMode === "message") {
          return { ...result, messageId: `async-answer:${request.requestId}` };
        }
        const run = activeRun(now);
        return run === undefined ? result : { ...result, runOrdinal: run.ordinal };
      }
      case "reply":
      case "steer": {
        // Not sent for an existing thread, but required by the input type.
        const shell = platform.threadShell({ environmentId, threadId });
        // A message joins the work under way, or starts a turn (Thomas, 2026-12-25: queued ones sat
        // unread until the turn ended). One for an agent that waits on him can't join.
        let waits = shell?.hasPendingApprovals === true || shell?.hasPendingUserInput === true;
        // The shell shows one request, so one asked without stopping may hide another that did stop.
        if (request.kind === "reply" && shell?.source.pendingRuntimeRequest?.blocking === false) {
          const state = await platform
            .read(environmentId, threadId)
            .catch(() => "thread-unavailable" as const);
          waits = typeof state === "string" || state.held === true;
        }
        const messageId = platform.newMessageId();
        const result = await dispatch(platform.startComposerTurn, {
          environmentId,
          input: {
            threadId,
            message: {
              messageId,
              role: "user",
              text: request.text,
              attachments: [],
            },
            runtimeMode: shell?.runtimeMode ?? "full-access",
            interactionMode: shell?.interactionMode ?? "default",
            dispatchMode: request.kind === "steer" ? "steer" : waits ? "queue" : "auto",
            ...client,
          },
        });
        return result.outcome === "sent" ? { ...result, messageId } : result;
      }
      case "snooze":
      case "unsnooze": {
        const until =
          request.kind === "snooze"
            ? snoozeInstant(request.preset, {
                now: now.getTime(),
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              })
            : null;
        const questions = platform.withThreadQuestions?.({ environmentId, threadId }, until);
        const result =
          until === null
            ? await dispatch(platform.commands.unsnooze, {
                environmentId,
                input: { threadId, reason: "user" },
              })
            : await dispatch(platform.commands.snooze, {
                environmentId,
                input: { threadId, snoozedUntil: until },
              });
        if (result.outcome === "sent") await questions?.();
        return result;
      }
      case "settle":
        return await dispatch(platform.commands.settle, {
          environmentId,
          input: { threadId },
        });
      case "unsettle":
        return await dispatch(platform.commands.unsettle, {
          environmentId,
          input: { threadId, reason: "user" },
        });
      case "mark-read":
        return await dispatch(platform.commands.visit, {
          environmentId,
          input: { threadId, visitedAt: now.toISOString() },
        });
      case "mark-unread":
        return await dispatch(platform.commands.markUnread, {
          environmentId,
          input: { threadId },
        });
    }
  },
});
