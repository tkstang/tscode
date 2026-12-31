import type { HandsTarget } from "@tscode/shared/voice-mode/hands.logic";
import {
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { CommandId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";

import { connectionAtomRuntime } from "../../connection/runtime";
import { newMessageId, newThreadId, randomUUID } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { readEnvironmentScope } from "../../state/session";
import { startComposerTurn, threadEnvironment } from "../../state/threads";
import { type HandsRef, readVoiceModeSettings } from "./voiceModeSettings";

const title = "Voice Hands";
const threadQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "voice-hands-thread",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 0,
  idleTtlMs: 0,
});

async function readHandsThread({ environmentId, threadId, projectId }: HandsRef) {
  const projection = await executeAtomQuery(
    appAtomRegistry,
    threadQuery({ environmentId, input: { threadId, fields: [] } }),
    { reportFailure: false, refresh: true },
  );
  if (projection._tag === "Failure") return;
  const { thread } = projection.value;
  return thread.id === threadId &&
    thread.projectId === projectId &&
    thread.archivedAt === null &&
    thread.deletedAt === null
    ? thread
    : undefined;
}

export async function setupHands(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  modelSelection: ModelSelection,
): Promise<HandsRef | undefined> {
  if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
  const threadId = newThreadId();
  const created = await runAtomCommand(
    appAtomRegistry,
    orchestrationEnvironment.v2.dispatchCommand,
    {
      environmentId,
      input: {
        type: "thread.create",
        commandId: CommandId.make(randomUUID()),
        createdBy: "user",
        creationSource: "web",
        projectId,
        threadId,
        title,
        titleRenamed: true,
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      },
    },
  );
  return created._tag === "Success" ? { environmentId, projectId, threadId } : undefined;
}

const pending = new Set<{
  ref: HandsRef;
  runId: Promise<string | undefined>;
  deliveredAt: Promise<string | undefined>;
}>();

export function voiceDelivery(environmentId: EnvironmentId, threadId: string, runId: string) {
  const candidates = [...pending].filter(
    ({ ref }) => ref.environmentId === environmentId && ref.threadId === threadId,
  );
  if (!candidates.length) return;
  return Promise.all(
    candidates.map(
      async (answer) => (await answer.runId) === runId && !!(await answer.deliveredAt),
    ),
  ).then((results) => results.some(Boolean));
}

export function voiceHands(): HandsTarget | undefined {
  const saved = readVoiceModeSettings().hands;
  if (!saved) return;
  const { environmentId, threadId, projectId } = saved;
  return {
    environmentId,
    threadId,
    track(runId, deliveredAt) {
      const answer = { ref: saved, runId, deliveredAt };
      pending.add(answer);
      void deliveredAt.then((visitedAt) => {
        pending.delete(answer);
        if (!visitedAt) return;
        const last = readThreadShell(saved)?.lastVisitedAt;
        if (last && Date.parse(last) >= Date.parse(visitedAt)) return;
        void runAtomCommand(
          appAtomRegistry,
          threadEnvironment.visit,
          {
            environmentId,
            input: { threadId, visitedAt },
          },
          { reportFailure: false },
        );
      });
    },
    send: async (buildMessage, mayGo) => {
      const thread = await readHandsThread(saved);
      if (!thread) return { error: "unavailable" };
      const text = await buildMessage();
      const allowed = () => {
        const current = readVoiceModeSettings().hands;
        return (
          mayGo() &&
          current?.environmentId === environmentId &&
          current.threadId === threadId &&
          current.projectId === projectId &&
          readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
        );
      };
      if (!allowed()) return { error: "cancelled" };
      if (readThreadShell({ environmentId, threadId })?.hasPendingApprovals)
        return { error: "approval" };
      const messageId = newMessageId();
      let cancelled = false;
      const result = await runAtomCommand(
        appAtomRegistry,
        startComposerTurn,
        {
          environmentId,
          input: {
            threadId,
            message: { messageId, role: "user", text, attachments: [] },
            dispatchMode: "queue",
            // A reconnect could outlive the call.
            resendAfterSocketLoss: false,
            modelSelection: thread.modelSelection,
            runtimeMode: thread.runtimeMode,
            interactionMode: thread.interactionMode,
            onSent: () => {
              cancelled = !allowed();
              if (cancelled) throw new Error("Voice request is no longer current.");
            },
          },
        },
        { reportDefect: false },
      );
      if (cancelled) return { error: "cancelled" };
      // A lost acknowledgement can hide an accepted request. Follow its ID without resending.
      return result._tag === "Success" || isAtomCommandOutcomeUnknown(result)
        ? { messageId }
        : { error: "failed" };
    },
  };
}
