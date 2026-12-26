// Custom (tkstang/voice): sends a confirmed voice act to T3 with the page's own commands, as the
// matching button would (decision V3). See fork/features/voice.md.
import {
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type {
  EnvironmentId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";

import { newMessageId, newThreadId } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { readEnvironmentScope } from "../../state/session";
import { startComposerTurn, threadEnvironment } from "../../state/threads";
import { threadTriagePermitted } from "../../state/use-orchestration-command";
import type { ActSender, SendResult } from "./acts.logic";
import type { VoiceActRequest } from "./intents.logic";
import { voiceModeReads } from "./voiceModeReads";
import { activeRun, questionSignature } from "./voiceReads.logic";
import { snoozeInstant } from "./window.logic";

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
    // Offline replay can discard the change when newer work arrives.
    if (ThreadUndo.queuedOnDevice(result.value)) return { outcome: "unknown", queued: true };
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

export const voiceModeSender: ActSender = {
  refusal: (request) => {
    const environmentId = environmentOf(request);
    const permitted = TRIAGE.has(request.kind)
      ? threadTriagePermitted(environmentId)
      : readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
    return permitted ? undefined : "not-permitted";
  },
  send: async (request) => {
    const environmentId = environmentOf(request);
    const now = new Date();
    if (request.kind === "launch") {
      const createdAt = now.toISOString();
      const messageId = newMessageId();
      const input = {
        threadId: newThreadId(),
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
      const result = outcome(
        await runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
          environmentId,
          input,
        }),
      );
      return result.outcome === "refused"
        ? result
        : { ...result, threadId: input.threadId, messageId };
    }
    const threadId = request.target.threadId as ThreadId;
    switch (request.kind) {
      case "answer": {
        // Read once more after the undo delay: a changed question is refused, never answered.
        const now = await voiceModeReads.read(environmentId, threadId);
        if (typeof now === "string" || questionSignature(now) !== request.signature)
          return { outcome: "refused", code: "question-changed" };
        const answers: Record<string, string | string[]> = {};
        for (const [id, value] of Object.entries(request.answers))
          answers[id] = typeof value === "string" ? value : [...value];
        const result = outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.respondToUserInput, {
            environmentId,
            input: { threadId, requestId: request.requestId as RuntimeRequestId, answers },
          }),
        );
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
        const shell = readThreadShell({ environmentId, threadId });
        const messageId = newMessageId();
        const result = outcome(
          await runAtomCommand(appAtomRegistry, startComposerTurn, {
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
              // A reply waits behind a running turn; only steering joins it.
              dispatchMode: request.kind === "steer" ? "steer" : "queue",
            },
          }),
        );
        return result.outcome === "sent" ? { ...result, messageId } : result;
      }
      case "snooze":
        return outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.snooze, {
            environmentId,
            input: {
              threadId,
              snoozedUntil: snoozeInstant(request.preset, {
                now: now.getTime(),
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              }),
            },
          }),
        );
      case "unsnooze":
        return outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.unsnooze, {
            environmentId,
            input: { threadId, reason: "user" },
          }),
        );
      case "settle":
        return outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.settle, {
            environmentId,
            input: { threadId },
          }),
        );
      case "unsettle":
        return outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.unsettle, {
            environmentId,
            input: { threadId, reason: "user" },
          }),
        );
      case "mark-read":
        return outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.visit, {
            environmentId,
            input: { threadId, visitedAt: now.toISOString() },
          }),
        );
      case "mark-unread":
        return outcome(
          await runAtomCommand(appAtomRegistry, threadEnvironment.markUnread, {
            environmentId,
            input: { threadId },
          }),
        );
    }
  },
};
