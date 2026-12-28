/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-pull-requests): where a thread for pull requests starts, with which model,
// and the commands that start and link it.
import { thrownErrorMessage, wasLaunchThreadIdTaken } from "@t3tools/client-runtime/errors";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  isEnvironmentRpcUnavailable,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { CommandId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { pickModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { M } from "gt-react";
import { create } from "zustand";

import { newMessageId, newThreadId, randomUUID } from "../../lib/utils";
import { resolveAppModelSelectionForInstance } from "../../modelSelection";
import {
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
  resolveSelectableProviderInstanceEntry,
} from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readVisibleThreadShells } from "../../state/entities";
import { readEnvironment } from "../../state/environments";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { readPanelSettings } from "../../extensionPanel/panelSettings";
import { draftSendGroup } from "../../lib/draftThreadGroup";
import { type HomeThread, stillListedPullRequests } from "./homePage.logic";
import { threadsAtWork } from "./homePullRequests.logic";
import { pinMachine, pinModel, type StartAttempt, type StartSteps } from "./homePullRequestsStore";

const CHOICE_KEY = "tkstang:home:pull-request-thread";

const ThreadChoice = Schema.Struct({
  environmentId: Schema.NullOr(Schema.String),
  /** By machine, since each has its own providers. */
  models: Schema.Record(Schema.String, ModelSelection),
});
type ThreadChoice = typeof ThreadChoice.Type;
const decodeChoice = Schema.decodeUnknownOption(ThreadChoice);

function readChoice(): ThreadChoice {
  const none = { environmentId: null, models: {} };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? "null");
    return Option.getOrElse(decodeChoice(stored), () => none);
  } catch {
    return none;
  }
}

/** The machine and models last chosen in the box, on this device. */
export const usePullRequestThreadChoice = create<ThreadChoice>(readChoice);

function choose(choice: ThreadChoice): void {
  usePullRequestThreadChoice.setState(choice);
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch {
    // Full or blocked storage: the choice still holds until reload.
  }
}

export function chooseMachine(environmentId: EnvironmentId): void {
  pinMachine(environmentId);
  choose({ ...usePullRequestThreadChoice.getState(), environmentId });
}

export function chooseModel(environmentId: EnvironmentId, selection: ModelSelection): void {
  pinModel(environmentId, selection);
  const { models } = usePullRequestThreadChoice.getState();
  choose({ environmentId, models: { ...models, [environmentId]: selection } });
}

interface ModelSource {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: UnifiedSettings;
  readonly project: EnvironmentProject | null;
}

/** Whether the picker offers exactly this model, so what it shows is what starts. */
export function offersModel(
  { providers, settings, project }: ModelSource,
  { instanceId, model }: ModelSelection,
): boolean {
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  return (
    resolveSelectableProviderInstanceEntry(entries, instanceId)?.instanceId === instanceId &&
    resolveAppModelSelectionForInstance(instanceId, settings, providers, model) === model
  );
}

/** The model last chosen on this machine if it is still offered, else what a new thread there gets. */
export function resolveThreadModel(
  source: ModelSource & {
    readonly remembered: ModelSelection | undefined;
    readonly nowMs: number;
  },
): ModelSelection | null {
  const { remembered, providers, settings, project } = source;
  if (remembered && offersModel(source, remembered)) return remembered;
  const projectId = project?.id ?? null;
  const configured =
    resolveProjectSettings(settings, projectId, project).settings.defaultModelSelection ??
    resolveProjectDefaultProviderModelSelection(providers, settings, projectId);
  const { selection } = resolveNewThreadModelSelection({
    defaultSelection: configured,
    fallbackSelection: settings.fallbackModelSelection ?? null,
    providers,
    settings,
    projectId,
    now: source.nowMs,
  });
  if (selection === null) return null;
  // A default the user hid gives way to the first model the picker does offer.
  const model = resolveAppModelSelectionForInstance(
    selection.instanceId,
    settings,
    providers,
    selection.model,
  );
  return model === null ? null : pickModelSelection(selection, selection.instanceId, model);
}

/**
 * Whether a launch T3 refused left a thread behind. The server can start the run and fail
 * afterwards, while reading it back, so its refusal alone proves nothing.
 */
async function afterRefusal(attempt: StartAttempt): Promise<"sent" | "failed" | "unknown"> {
  const { environmentId, threadId, messageId } = attempt;
  const result = await runAtomCommand(appAtomRegistry, threadEnvironment.confirmSideChatTurn, {
    environmentId,
    input: { threadId, messageId },
  });
  if (result._tag === "Success") return result.value ? "sent" : "unknown";
  return result._tag === "Failure" && saysNoSuchThread(squashAtomCommandFailure(result))
    ? "failed"
    : "unknown";
}

/** The server names the missing thread somewhere in the causes, whose names survive the wire. */
function saysNoSuchThread(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause.name === "ProjectionStoreThreadNotFoundError") return true;
  }
  return false;
}

function reportNotStarted(description: string): void {
  toastManager.add(
    stackedThreadToast({ type: "error", title: "Couldn’t start the thread", description }),
  );
}

export function pullRequestStartSteps(input: {
  readonly messages: M;
  /** Reports its own failure. */
  readonly openScratchProject: (
    environmentId: EnvironmentId,
    failureTitle: string,
  ) => Promise<{ readonly id: ProjectId } | null>;
  readonly link: StartSteps["link"];
  readonly listedThreads: ReadonlyArray<HomeThread>;
}): StartSteps {
  return {
    prepare: async ({ environmentId }) => {
      const project = await input.openScratchProject(environmentId, "Couldn’t start the thread");
      if (project === null) return null;
      const settings = readEnvironment(environmentId)?.serverConfig?.settings;
      if (settings === undefined) {
        // Without them the default access mode is unknown, and guessing could widen it.
        reportNotStarted("That machine’s settings aren’t loaded. Try again once it is connected.");
        return null;
      }
      return {
        projectId: project.id,
        // custom: the browser side panel has its own level (tkstang/side-panel)
        runtimeMode:
          readPanelSettings().accessLevel ??
          resolveProjectSettings(settings, project.id).settings.defaultRuntimeMode,
        threadId: newThreadId(),
        messageId: newMessageId(),
        commandId: CommandId.make(randomUUID()),
        createdAt: new Date().toISOString(),
      };
    },
    listed: () => stillListedPullRequests(input.listedThreads, readVisibleThreadShells()),
    taken: ({ pullRequests }) => {
      const atWork = threadsAtWork(appAtomRegistry.get(environmentThreadShells.threadShellsAtom));
      return pullRequests.filter(({ key }) => atWork.has(key)).map(({ ref }) => ref);
    },
    launch: async (attempt) => {
      const { environmentId, threadId, projectId, title, createdAt } = attempt;
      const group = draftSendGroup(readPanelSettings().group ?? undefined, environmentId);
      const shared = {
        modelSelection: attempt.modelSelection,
        runtimeMode: attempt.runtimeMode,
        interactionMode: "default" as const,
        createdAt,
      };
      const result = await runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
        environmentId,
        input: {
          ...shared,
          commandId: attempt.commandId,
          // One try only. After a second one, a refusal could hide that the first arrived.
          resendAfterSocketLoss: false,
          threadId,
          message: {
            messageId: attempt.messageId,
            role: "user",
            text: attempt.message,
            attachments: [],
          },
          bootstrap: {
            createThread: {
              ...shared,
              projectId,
              title,
              branch: null,
              worktreePath: null,
              ...(group ? { group } : {}),
            },
          },
        },
      });
      if (result._tag === "Success") return "sent";
      if (isAtomCommandInterrupted(result) || isAtomCommandOutcomeUnknown(result)) return "unknown";
      const error = squashAtomCommandFailure(result);
      // Only an earlier try of this start used the id, so that one arrived.
      if (wasLaunchThreadIdTaken(error)) return "sent";
      // An unanswered request is unknown above, so an unavailable machine never got this one.
      const outcome = isEnvironmentRpcUnavailable(error) ? "failed" : await afterRefusal(attempt);
      if (outcome !== "sent") {
        reportNotStarted(
          thrownErrorMessage(error, input.messages) ?? "T3 didn’t say why. Your message is kept.",
        );
      }
      return outcome;
    },
    link: input.link,
  };
}
