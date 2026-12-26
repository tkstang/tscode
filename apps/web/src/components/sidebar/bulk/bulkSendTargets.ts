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

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentPresentations } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { environmentSession } from "~/state/session";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { messageTurn, sendOutcome } from "../../home/overviewSend";
import { knownSkills, skillsNamed, skipReason } from "./bulkSend.logic";
import { runBulkSend, useBulkSendStore } from "./bulkSendStore";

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
export const bulkSendTargetsAtom = (threadKeys: ReadonlyArray<string>) =>
  Atom.make((get) => threadKeys.map((key) => readTarget(get, key)));

/** The skills this message names, of those any thread it opened with has. */
export function namedSkills(
  message: { readonly text: string; readonly pickedSkills: ReadonlyArray<string> },
  opened: ReadonlyArray<BulkSendTarget>,
): ReadonlyArray<string> {
  return skillsNamed(message.text, [
    ...opened.flatMap((target) => target.skills ?? []),
    ...message.pickedSkills.map((name) => ({ name })),
  ]);
}

/** Sends the open message, reading every thread again first. */
export function sendBulkMessage(receiving: ReadonlySet<string>) {
  const read: Read = (atom) => appAtomRegistry.get(atom);
  const message = useBulkSendStore.getState();
  const targets = new Map(message.openedWith.map((key) => [key, readTarget(read, key)] as const));
  const named = namedSkills(message, [...targets.values()]);
  const now = new Date().toISOString();
  return runBulkSend({
    check: (key) => {
      const target = targets.get(key) ?? readTarget(read, key);
      return {
        skipped:
          !receiving.has(key) ||
          skipReason({ ...target, named, source: message.source, now }) !== null,
        working: target.thread !== null && isThreadWorking(target.thread),
      };
    },
    send: async (key, text) => {
      const ref = parseScopedThreadKey(key);
      if (!ref) return "failed";
      const turn = messageTurn(ref, text);
      return sendOutcome(
        // Without the composer's race on the thread's run, which would load every thread in full.
        // One attempt only: a lost connection is then "unknown" at once, instead of a wait for
        // the machine to return that could end in a second message.
        await runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
          ...turn,
          input: { ...turn.input, resendAfterSocketLoss: false },
        }),
      );
    },
  });
}
