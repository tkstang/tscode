// Custom (tkstang/bulk-send): the live state of each thread a bulk message is for.
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { sessionDeniesScope } from "@t3tools/client-runtime/state/session";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { projectScriptCwd } from "@t3tools/shared/projectScripts";
import * as Atom from "effect/reactivity/Atom";

import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { createEnvironmentPresentationAtoms } from "@t3tools/client-runtime/state/presentation";
import type { createEnvironmentProjectAtoms } from "@t3tools/client-runtime/state/projects";
import type { createServerEnvironmentAtoms } from "@t3tools/client-runtime/state/server";
import type { createEnvironmentSessionAtoms } from "@t3tools/client-runtime/state/session";
import type {
  createEnvironmentThreadShellAtoms,
  createThreadEnvironmentAtoms,
} from "@t3tools/client-runtime/state/threads";
import {
  type AtomCommandResult,
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
  runAtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { knownSkills, skillsNamed, skipReason } from "./bulkSend.logic.ts";
import {
  currentResults,
  dueThreadKeys,
  type createBulkSendStore,
  type BulkSendState,
} from "./bulkSendStore.ts";

export type SendOutcome = "sent" | "failed" | "unknown";
export function sendOutcome(result: AtomCommandResult<unknown, unknown>): SendOutcome {
  if (result._tag === "Success") return "sent";
  if (isAtomCommandOutcomeUnknown(result)) return "unknown";
  const error = squashAtomCommandFailure(result);
  const message = error instanceof Error ? error.message : String(error);
  return /did not confirm the message/iu.test(message) ? "unknown" : "failed";
}

type Read = <A>(atom: Atom.Atom<A>) => A;

export interface BulkSendTarget {
  readonly key: string;
  readonly thread: EnvironmentThreadShell | null;
  readonly readOnly: boolean;
  /** Null while unknown. */
  readonly skills: ReadonlyArray<ServerProviderSkill> | null;
  /** The folder to scan for skills, on a connected machine. */
  readonly scan: {
    readonly environmentId: EnvironmentId;
    readonly instanceId: ProviderInstanceId;
    readonly gitCwd: string;
  } | null;
}

/** The skills this message names, of those any thread it opened with has. */
function namedSkills(
  message: { readonly text: string; readonly pickedSkills: ReadonlyArray<string> },
  opened: ReadonlyArray<BulkSendTarget>,
): ReadonlyArray<string> {
  return skillsNamed(message.text, [
    ...opened.flatMap((target) => target.skills ?? []),
    ...message.pickedSkills.map((name) => ({ name })),
  ]);
}

export function bulkSendRows(
  message: BulkSendState,
  opened: readonly BulkSendTarget[],
  now: string,
  questions?: ReadonlyMap<string, unknown>,
) {
  const named = namedSkills(message, opened);
  const included = new Set(message.threadKeys);
  const results = currentResults(message);
  const due = new Set(dueThreadKeys(message));
  const chips = opened
    .filter((target) => included.has(target.key))
    .map((target) => {
      const { key } = target;
      const result = results[key];
      const changed =
        (result === "sent" || result === "queued") &&
        !message.earlier[key]?.has(message.text.trim()) &&
        message.sentTexts[key] !== message.text.trim();
      const skipped =
        due.has(key) || result === "skipped"
          ? questions?.has(key)
            ? "waiting on your input"
            : skipReason({ ...target, named, source: message.source, now })
          : null;
      return { target, result, changed, skipped, receives: due.has(key) && skipped === null };
    });
  return { chips, results, due };
}

export function createBulkSendTargets({
  environmentPresentations,
  environmentProjects,
  serverEnvironment,
  environmentSession,
  environmentThreadShells,
  threadEnvironment,
  appAtomRegistry,
  newMessageId,
  store,
  getMessage,
  hasQuestion,
  creationSource,
}: {
  environmentPresentations: Pick<
    ReturnType<typeof createEnvironmentPresentationAtoms>,
    "connectionPhaseAtom"
  >;
  environmentProjects: Pick<ReturnType<typeof createEnvironmentProjectAtoms>, "projectAtom">;
  serverEnvironment: Pick<ReturnType<typeof createServerEnvironmentAtoms>, "providersValueAtom">;
  environmentSession: Pick<ReturnType<typeof createEnvironmentSessionAtoms>, "sessionStateAtom">;
  environmentThreadShells: Pick<
    ReturnType<typeof createEnvironmentThreadShellAtoms>,
    "threadShellAtom"
  >;
  threadEnvironment: Pick<ReturnType<typeof createThreadEnvironmentAtoms>, "startTurn">;
  appAtomRegistry: AtomRegistry.AtomRegistry;
  newMessageId: () => MessageId;
  store: ReturnType<typeof createBulkSendStore>;
  getMessage: () => BulkSendState;
  hasQuestion?: (key: string) => boolean;
  creationSource?: "mobile" | "web";
}) {
  function readTarget(read: Read, key: string): BulkSendTarget {
    const ref = parseScopedThreadKey(key);
    const thread = ref && read(environmentThreadShells.threadShellAtom(ref));
    if (!ref || !thread) return { key, thread: null, readOnly: false, skills: null, scan: null };
    const { environmentId } = ref;
    const project = read(
      environmentProjects.projectAtom({ environmentId, projectId: thread.projectId }),
    );
    const instanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
    const provider = read(serverEnvironment.providersValueAtom(environmentId))?.find(
      (candidate) => candidate.instanceId === instanceId,
    );
    // Not the shell's phase, which only a thread at work has.
    const connected =
      read(environmentPresentations.connectionPhaseAtom(environmentId)) === "connected";
    const cwd = project
      ? projectScriptCwd({
          project: { cwd: project.workspaceRoot },
          worktreePath: thread.worktreePath,
        })
      : thread.worktreePath;
    return {
      key,
      thread,
      readOnly: sessionDeniesScope(
        read(environmentSession.sessionStateAtom(environmentId)),
        AuthOrchestrationOperateScope,
      ),
      skills: knownSkills({ connected, provider, cwd }),
      scan: connected && provider && cwd ? { environmentId, instanceId, gitCwd: cwd } : null,
    };
  }

  /** Live targets for the open dialog, which is their only subscriber. */
  const bulkSendTargetsAtom = (threadKeys: ReadonlyArray<string>) =>
    Atom.make((get) => threadKeys.map((key) => readTarget(get, key)));

  /** Sends the open message, reading every thread again first. */
  function sendBulkMessage(receiving: ReadonlySet<string>) {
    const read: Read = (atom) => appAtomRegistry.get(atom);
    const message = getMessage();
    const targets = new Map(message.openedWith.map((key) => [key, readTarget(read, key)] as const));
    const named = namedSkills(message, [...targets.values()]);
    // oxlint-disable-next-line effecttsgo/global-date -- recheck the snooze synchronously when Send is pressed
    const now = new Date().toISOString();
    return store.runBulkSend({
      check: (key) => {
        const target = targets.get(key) ?? readTarget(read, key);
        return {
          skipped:
            !receiving.has(key) ||
            hasQuestion?.(key) === true ||
            skipReason({ ...target, named, source: message.source, now }) !== null,
          working: target.thread !== null && isThreadWorking(target.thread),
        };
      },
      send: async (key, text) => {
        const ref = parseScopedThreadKey(key);
        if (!ref) return "failed";
        const thread = targets.get(key)?.thread;
        if (!thread) return "failed";
        return sendOutcome(
          // Without the composer's race on the thread's run, which would load every thread in full.
          // One attempt only: a lost connection is then "unknown" at once, instead of a wait for
          // the machine to return that could end in a second message.
          await runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
            environmentId: ref.environmentId,
            input: {
              threadId: ref.threadId,
              ...(creationSource ? { creationSource } : {}),
              message: { messageId: newMessageId(), role: "user", text, attachments: [] },
              runtimeMode: thread.runtimeMode,
              interactionMode: thread.interactionMode,
              dispatchMode: "queue",
              resendAfterSocketLoss: false,
            },
          }),
        );
      },
    });
  }
  return { bulkSendTargetsAtom, sendBulkMessage };
}
