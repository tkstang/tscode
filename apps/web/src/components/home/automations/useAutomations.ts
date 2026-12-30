/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { CaptainAutomation } from "@tscode/shared/mobile-spaces/captainTeams.logic";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds } from "~/state/environments";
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

const countAtom = Atom.family((key: string) =>
  Atom.make((get) => problemCount(get(hostsAtom(key)))),
);
export function useAutomationProblemCount() {
  return useAtomValue(countAtom(environmentIdsKey(useConnectedEnvironmentIds())));
}

type Toggle = { readonly enabled: boolean; readonly confirmedAt?: string };

const changesAtom = Atom.make<ReadonlyMap<string, Toggle>>(new Map()).pipe(Atom.keepAlive);

export function useAutomationSwitches() {
  const messages = useMessages();
  const setEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled);
  const [changes, setChanges] = useAtom(changesAtom);
  const toggle = async (row: CaptainAutomation, enabled: boolean) => {
    const { environmentId, task } = row;
    if (!row.canOperate || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope))
      return;
    const key = automationKey(row);
    const confirmed = changes.get(key);
    if (confirmed && !confirmed.confirmedAt) return;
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
    return result._tag === "Success" ? result.value.task : undefined;
  };

  function state(row: CaptainAutomation) {
    const { task } = row;
    const key = automationKey(row);
    const change = changes.get(key);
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
  return { state, toggle };
}
