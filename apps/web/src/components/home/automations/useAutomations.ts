/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { CaptainAutomation } from "@tscode/shared/mobile-spaces/captainTeams.logic";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useContext } from "react";
import { useMessages } from "gt-react";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { environmentSummaries } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { stackedThreadToast, toastManager } from "../../ui/toast";
import { automationKey, problemCount } from "./automations.logic";

const hostsAtom = environmentAtomList(
  "captain-automations",
  Atom.family((environmentId) =>
    Atom.make((get) => {
      const query = get(serverEnvironment.scheduledTasksLive({ environmentId, input: {} }));
      const data = AsyncResult.getOrElse(query, () => null);
      return {
        environmentId,
        query,
        failed: AsyncResult.isFailure(query),
        canOperate:
          AsyncResult.isSuccess(query) &&
          get(serverEnvironment.setScheduledTaskEnabled.permissionAtom(environmentId)),
        timeZone: data?.timeZone,
        tasks: data?.tasks ?? [],
      };
    }),
  ),
);

export function useAutomationHosts() {
  return useAtomValue(hostsAtom(environmentIdsKey(useConnectedEnvironmentIds())));
}

type Hosts = ReturnType<typeof useAutomationHosts>;

// Keep the last answer while an enabled host is offline. Only Captains uses it, never Set up or the badge.
const sidebarHosts = Atom.make((get) => {
  const live = get(
    hostsAtom(environmentIdsKey(get(environmentSummaries.connectedEnvironmentIdsAtom))),
  );
  const previous = Option.getOrUndefined(get.self<{ known: Hosts }>());
  const known = get(environmentSummaries.environmentsAtom).flatMap(
    ({ environmentId, isEnabled }) => {
      if (!isEnabled) return [];
      const host = live.find((item) => item.environmentId === environmentId);
      if (host?.query._tag === "Success") return [host];
      const last = previous?.known.find((item) => item.environmentId === environmentId);
      return last ? [{ ...last, canOperate: false, failed: true }] : [];
    },
  );
  return {
    known,
    problems: problemCount(live),
    failed: live.filter((host) => host.failed).map((host) => host.environmentId),
  };
});

export function useSidebarAutomationHosts() {
  return useAtomValue(sidebarHosts);
}

export function useAutomationProblemCount() {
  return useAtomValue(sidebarHosts, (value) => value.problems);
}

type Toggle = { readonly enabled: boolean; readonly confirmedAt?: string };

const changesAtom = Atom.make<ReadonlyMap<string, Toggle>>(new Map()).pipe(Atom.keepAlive);

export function useAutomationSwitches() {
  const registry = useContext(RegistryContext);
  const messages = useMessages();
  const setEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled);
  const [changes, setChanges] = useAtom(changesAtom);
  const toggle = async (row: CaptainAutomation, enabled: boolean) => {
    const { environmentId, task } = row;
    // A previous switch on this machine may have taken seconds. Check again just before dispatch.
    const hosts = registry.get(
      hostsAtom(environmentIdsKey(registry.get(environmentSummaries.connectedEnvironmentIdsAtom))),
    );
    const host = hosts.find((item) => item.environmentId === environmentId);
    const live = host?.tasks.find((item) => item.id === task.id);
    if (
      !host?.canOperate ||
      !live ||
      !row.canOperate ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    )
      return "skipped" as const;
    const key = automationKey(row);
    const confirmed = registry.get(changesAtom).get(key);
    const latest = switchState(live, confirmed);
    if (latest.pending || latest.updatedAt !== task.updatedAt || latest.enabled === enabled)
      return "skipped" as const;
    setChanges((current) => new Map(current).set(key, { enabled }));
    const result = await setEnabled({ environmentId, input: { id: task.id, enabled } });
    setChanges((current) => {
      const next = new Map(current);
      // The command can return before the live list catches up.
      if (result._tag === "Success")
        next.set(key, { enabled, confirmedAt: result.value.task.updatedAt });
      else if (confirmed) next.set(key, confirmed);
      else next.delete(key);
      return next;
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not update automation",
          description: atomCommandFailureMessage(result, messages),
        }),
      );
    }
    if (result._tag === "Success") return result.value.task;
    return isAtomCommandInterrupted(result) ? ("unknown" as const) : undefined;
  };

  function state(row: CaptainAutomation) {
    return switchState(row.task, changes.get(automationKey(row)));
  }
  return { state, toggle, busy: [...changes.values()].some((change) => !change.confirmedAt) };
}

function switchState(task: CaptainAutomation["task"], change: Toggle | undefined) {
  const pending = change !== undefined && change.confirmedAt === undefined;
  const enabled =
    change && (!change.confirmedAt || change.confirmedAt > task.updatedAt)
      ? change.enabled
      : task.enabled;

  const updatedAt =
    change?.confirmedAt && change.confirmedAt > task.updatedAt
      ? change.confirmedAt
      : task.updatedAt;
  return { enabled, pending, updatedAt };
}
