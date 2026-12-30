// Custom (tkstang/voice): a separate Claude instance. Ordinary T3 sessions preapprove every T3 tool.
import type { HandsTarget } from "@tscode/shared/voice-mode/hands.logic";
import {
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { CommandId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderInstanceConfig,
} from "@t3tools/contracts/providerInstance";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { resolveProviderInstanceEnabled } from "@t3tools/contracts/settings";

import { connectionAtomRuntime } from "../../connection/runtime";
import { newMessageId, newThreadId, randomUUID } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { readEnvironment } from "../../state/environments";
import { orchestrationEnvironment } from "../../state/orchestration";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { startComposerTurn } from "../../state/threads";
import { type HandsRef, readVoiceModeSettings } from "./voiceModeSettings";

const title = "Voice Hands";
const driver = ProviderDriverKind.make("claudeAgent");
const handsId = ProviderInstanceId.make("voice-hands");
const lock = {
  disableAllHooks: true,
  disableSkillShellExecution: true,
  permissions: {
    deny: [
      "mcp__*",
      "Bash",
      "PowerShell",
      "Edit",
      "Write",
      "NotebookEdit",
      "Agent",
      "Task",
      "Skill",
      "WebFetch",
      "WebSearch",
      "CronCreate",
      "CronDelete",
      "CronList",
      "Schedule",
      "TaskCreate",
      "TaskUpdate",
      "TaskStop",
      "SendMessage",
      "TeamCreate",
      "TeamDelete",
      "EnterWorktree",
      "ExitWorktree",
      "ToolSearch",
      "Workflow",
      "RemoteTrigger",
      "ListMcpResourcesTool",
      "ReadMcpResourceTool",
      // T3 adds the shared attachment directory to every session's working directories.
      "Read(//**/attachments/**)",
      "Read(**/.env*)",
    ],
    disableBypassPermissionsMode: "disable",
    disableAutoMode: "disable",
  },
};
export const handsArgs =
  "--restricted --permission-mode dontAsk --strict-mcp-config --disable-slash-commands --no-chrome --tools Read,Glob,Grep --settings '" +
  JSON.stringify(lock) +
  "'";

type Instances = Readonly<Record<string, ProviderInstanceConfig>>;
const claude = "claude";

/** The command of a Claude entry, unless a config folder or variables also decide how it signs in. */
function commandOf(instance: ProviderInstanceConfig | undefined) {
  if (
    instance?.driver !== driver ||
    !resolveProviderInstanceEnabled(instance) ||
    instance.environment?.length
  )
    return;
  const { binaryPath = claude, homePath = "" } = (instance.config ?? {}) as {
    readonly binaryPath?: unknown;
    readonly homePath?: unknown;
  };
  return typeof binaryPath === "string" && homePath === "" ? binaryPath || claude : undefined;
}

const hasHandsArgs = (instance: ProviderInstanceConfig | undefined) =>
  commandOf(instance) !== undefined &&
  (instance?.config as { readonly launchArgs?: unknown } | undefined)?.launchArgs === handsArgs;

/** Commands of the machine's own Claude entries, a custom one such as a proxy first. */
export function handsCommands(instances: Instances) {
  // T3 adds its default Claude entry whenever the settings don't mention it.
  const all: Instances = { [driver]: { driver, displayName: "Claude" }, ...instances };
  const labels = new Map<string, string>();
  for (const instance of Object.values(all)) {
    const command = commandOf(instance);
    if (command !== undefined && !hasHandsArgs(instance) && !labels.has(command))
      labels.set(command, instance.displayName ?? (command === claude ? "Claude" : command));
  }
  return [...labels]
    .map(([value, label]) => ({ value, label }))
    .toSorted((a, b) => Number(a.value === claude) - Number(b.value === claude));
}

/** An unknown command could ignore the launch arguments, so it must be one he already runs Claude with. */
export const locked = (instance: ProviderInstanceConfig | undefined, instances: Instances) =>
  hasHandsArgs(instance) &&
  handsCommands(instances).some(({ value }) => value === commandOf(instance));

export const handsEntryUses = (instance: ProviderInstanceConfig | undefined, command: string) =>
  hasHandsArgs(instance) && commandOf(instance) === command;

/** Each command has its own entry: changing a shared one would redirect the helpers of other devices. */
export const handsEntry = (instances: Instances, command: string) =>
  Object.keys(instances).find((id) => handsEntryUses(instances[id], command));

const selection = (instanceId: ProviderInstanceId) => ({
  instanceId,
  model: "claude-sonnet-5-6",
  options: [{ id: "effort", value: "low" }],
});
const settingsQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "voice-hands-settings",
  tag: WS_METHODS.serverGetSettings,
  staleTimeMs: 0,
  idleTtlMs: 0,
});
const threadQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "voice-hands-thread",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 0,
  idleTtlMs: 0,
});
const refresh = { reportFailure: false, refresh: true };
const supportsFresh = (id: EnvironmentId) =>
  readEnvironment(id)?.serverConfig?.environment.capabilities.freshContext === true;

async function readHandsThread({ environmentId, threadId, projectId, instanceId }: HandsRef) {
  const projection = await executeAtomQuery(
    appAtomRegistry,
    threadQuery({ environmentId, input: { threadId, fields: [] } }),
    refresh,
  );
  if (projection._tag === "Failure") return;
  const { thread } = projection.value;
  return thread.id === threadId &&
    thread.projectId === projectId &&
    thread.archivedAt === null &&
    thread.providerInstanceId === instanceId &&
    thread.modelSelection.instanceId === instanceId &&
    thread.worktreePath === null
    ? thread
    : undefined;
}

export async function setupHands(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  command: string,
): Promise<HandsRef | undefined> {
  if (
    !supportsFresh(environmentId) ||
    !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
  )
    return;
  const config = await executeAtomQuery(
    appAtomRegistry,
    settingsQuery({ environmentId, input: {} }),
    refresh,
  );
  if (config._tag === "Failure") return;
  const instances = config.value.providerInstances;
  if (!handsCommands(instances).some(({ value }) => value === command)) return;
  let entry = handsEntry(instances, command);
  if (entry === undefined) {
    if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    let free: string = handsId;
    for (let n = 2; free in instances; n++) free = `${handsId}-${n}`;
    const saved = await runAtomCommand(appAtomRegistry, serverEnvironment.mutateProviderInstance, {
      environmentId,
      input: {
        patch: {},
        providerInstanceMutation: {
          operation: "create",
          instanceId: ProviderInstanceId.make(free),
          instance: {
            driver,
            enabled: true,
            displayName: title,
            config: {
              launchArgs: handsArgs,
              ...(command === claude ? {} : { binaryPath: command }),
            },
          },
        },
      },
    });
    if (saved._tag === "Failure") return;
    entry = handsEntry(saved.value.providerInstances, command);
    if (entry === undefined) return;
  }
  const instanceId = ProviderInstanceId.make(entry);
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
        modelSelection: selection(instanceId),
        runtimeMode: "approval-required",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      },
    },
  );
  return created._tag === "Success"
    ? { environmentId, projectId, threadId, instanceId }
    : undefined;
}

export function voiceHands(): HandsTarget | undefined {
  const saved = readVoiceModeSettings().hands;
  if (!saved) return;
  const { environmentId, threadId, instanceId, projectId } = saved;
  return {
    environmentId,
    threadId,
    send: async (buildMessage, mayGo) => {
      if (!supportsFresh(environmentId)) return { error: "unsupported" };
      const [config, thread] = await Promise.all([
        executeAtomQuery(appAtomRegistry, settingsQuery({ environmentId, input: {} }), refresh),
        readHandsThread(saved),
      ]);
      if (
        config._tag === "Failure" ||
        !thread ||
        !locked(config.value.providerInstances[instanceId], config.value.providerInstances)
      )
        return { error: "lock" };
      const text = await buildMessage();
      const allowed = () => {
        const current = readVoiceModeSettings().hands;
        return (
          mayGo() &&
          current?.environmentId === environmentId &&
          current.threadId === threadId &&
          current.instanceId === instanceId &&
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
            // A reconnect could outlive both the call and the checked provider settings.
            resendAfterSocketLoss: false,
            freshContext: true,
            modelSelection: selection(instanceId),
            runtimeMode: thread.runtimeMode,
            interactionMode: thread.interactionMode,
            onSent: () => {
              cancelled = !allowed();
              if (cancelled) throw new Error("Voice question is no longer current.");
            },
          },
        },
        { reportDefect: false },
      );
      if (cancelled) return { error: "cancelled" };
      // A lost acknowledgement can hide an accepted question. Follow its ID without resending.
      return result._tag === "Success" || isAtomCommandOutcomeUnknown(result)
        ? { messageId }
        : { error: "failed" };
    },
  };
}
