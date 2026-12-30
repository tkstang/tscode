/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useNavigate, useSearch, useRouter } from "@tanstack/react-router";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import { useMessages } from "gt-react";
import { useState } from "react";
import { requestConfirmDialog } from "~/confirmDialog";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useSidebarTeams } from "../../sidebar/captains/useSidebarTeams";
import { useThreadOrigins } from "../../sidebar/viewThreads";
import { Button } from "../../ui/button";
import { stackedThreadToast, toastManager } from "../../ui/toast";
import { EMPTY_DRAFT } from "../../settings/ScheduledTasksSettings";
import { useHome } from "../HomePage";
import { automationRows, duplicateName, type AutomationRow } from "./automations.logic";
import { editAutomation, type AutomationDraft } from "./automationDraft.logic";
import { AutomationEditor } from "./AutomationEditor";
import { AutomationList } from "./AutomationList";

interface Edit {
  readonly environmentId: EnvironmentId;
  readonly draft: AutomationDraft;
  readonly original: ScheduledTask | null;
}
export interface Machine {
  environmentId: EnvironmentId;
  label: string;
  timeZone: string | undefined;
}

export function AutomationSetup() {
  const { automationHosts, projectTitle, nowMs } = useHome();
  const { environments } = useEnvironments();
  const projects = useProjects();
  const messages = useMessages();
  const origins = useThreadOrigins(useQuietThreadShells());
  const { teams, places } = useSidebarTeams({
    origins,
    connectedEnvironmentIds: automationHosts.map((host) => host.environmentId),
  });
  const hosts = automationHosts.map(({ tasks, environmentId, canOperate, timeZone }) => ({
    tasks,
    environmentId,
    canOperate,
    timeZone,
    machine:
      environments.find((env) => env.environmentId === environmentId)?.label ?? environmentId,
  }));
  const machines = hosts
    .filter((host) => host.canOperate)
    .map((host) => ({
      environmentId: host.environmentId,
      label: host.machine,
      timeZone: host.timeZone,
    }));
  const unavailable = environments.filter(
    (env) =>
      env.entry.enabled &&
      !automationHosts.some(
        (host) => host.environmentId === env.environmentId && host.query._tag === "Success",
      ),
  );
  const rows = automationRows(hosts, origins.threadByKey, teams, places, projectTitle);
  const { taskId, environmentId, create } = useSearch({ from: "/_chat/home/automations/" });
  const navigate = useNavigate();
  const router = useRouter();
  const [edits, setEdits] = useState<ReadonlyMap<string, Edit>>(new Map());
  const [deleting, setDeleting] = useState(false);
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask);
  const key = create ? "new" : environmentId && taskId ? `${environmentId}:${taskId}` : "";
  const row = rows.find((entry) => entry.key === key);
  const pending = edits.get(key);
  const hostId = pending?.environmentId ?? row?.environmentId ?? machines[0]?.environmentId;
  const project = projects
    .filter((item) => item.environmentId === hostId && item.archivedAt == null)
    .sort((a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt))[0];
  const draft =
    pending?.draft ??
    (row
      ? editAutomation(row.task)
      : { ...EMPTY_DRAFT, projectId: project?.id ?? "", hours: null });
  const close = () => {
    // A slow save or delete may finish while a different editor is open.
    const location = router.state.location;
    if (
      location.pathname.replace(/\/$/, "") !== "/home/automations" ||
      location.search.taskId !== taskId ||
      location.search.environmentId !== environmentId ||
      !!location.search.create !== !!create
    )
      return;
    void navigate({ to: "/home/automations", search: {} });
  };
  const discard = (keys: readonly string[]) =>
    setEdits((current) => {
      const next = new Map(current);
      for (const id of keys) next.delete(id);
      return next;
    });
  const change = (edit: Edit) => setEdits((current) => new Map(current).set(key, edit));
  const duplicate = async (entry: AutomationRow) => {
    if (
      edits.has("new") &&
      !(await requestConfirmDialog("Replace the unsaved new automation with this copy?"))
    )
      return;
    const copy = {
      ...editAutomation(entry.task),
      editingId: null,
      savedThreadId: "",
      title: duplicateName(entry.task.title, rows),
    };
    setEdits((current) =>
      new Map(current).set("new", {
        environmentId: entry.environmentId,
        original: null,
        draft: copy,
      }),
    );
    void navigate({ to: "/home/automations", search: { create: true } });
  };
  const deleteRows = async (selected: readonly AutomationRow[]) => {
    if (deleting || !selected.length) return;
    const what =
      selected.length === 1 ? `“${selected[0]!.name}”` : `${selected.length} automations`;
    const message = `Delete ${what}? This cannot be undone. Threads and their history will stay.`;
    if (!(
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message)
    ))
      return;
    setDeleting(true);
    const deleted = await Promise.all(
      selected.map(async (entry) => {
        if (
          !entry.canOperate ||
          !readEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope)
        )
          return null;
        const result = await remove({
          environmentId: entry.environmentId,
          input: { id: entry.task.id },
        });
        if (result._tag === "Success") return entry.key;
        if (!isAtomCommandInterrupted(result))
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: `Couldn’t delete ${entry.name}`,
              description: atomCommandFailureMessage(result, messages),
            }),
          );
        return null;
      }),
    );
    setDeleting(false);
    discard(deleted.filter((id) => id !== null));
    if (deleted.includes(key)) close();
  };
  return (
    <div className="@container/setup flex min-h-0 flex-1 flex-col">
      {unavailable.length > 0 && (
        <div role="status" className="border-b px-4 py-2 text-xs text-warning-foreground">
          Waiting for automations from {unavailable.map((env) => env.label).join(", ")}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <AutomationList
          rows={rows}
          now={nowMs}
          active={key}
          editing={edits}
          deleting={deleting}
          onDelete={deleteRows}
          onOpen={(entry) =>
            void navigate({
              to: "/home/automations",
              search: { environmentId: entry.environmentId, taskId: entry.task.id },
            })
          }
        />
        {key && (
          <aside
            key={key}
            className="absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col border-l bg-background @min-[60rem]/setup:static @min-[60rem]/setup:w-[27rem] @min-[60rem]/setup:shrink-0"
          >
            {hostId && (row || create || pending) ? (
              <AutomationEditor
                row={row}
                draft={draft}
                environmentId={hostId}
                machines={machines}
                dirty={!!pending || !!create}
                original={pending?.original ?? row?.task ?? null}
                canOperate={
                  !deleting &&
                  (create
                    ? machines.some((machine) => machine.environmentId === hostId)
                    : !!row?.canOperate)
                }
                onChange={(next) =>
                  change({
                    environmentId: hostId,
                    draft: next,
                    original: pending?.original ?? row?.task ?? null,
                  })
                }
                onMove={(id, next) => change({ environmentId: id, draft: next, original: null })}
                onClose={close}
                onDiscard={() => discard([key])}
                onDuplicate={duplicate}
                onDelete={(entry) => deleteRows([entry])}
              />
            ) : (
              <div className="flex items-center justify-between gap-2 p-4 text-sm">
                This automation is unavailable.
                <Button variant="outline" size="sm" onClick={close}>
                  Close
                </Button>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
