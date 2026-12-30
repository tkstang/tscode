/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useAtom } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { useNavigate, useSearch, useRouter } from "@tanstack/react-router";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import { useMessages } from "gt-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { registerCommands } from "~/shortcuts/dispatcher";
import { homeKeysAllowed } from "../homeKeys";
import { useAutomationSwitches } from "./useAutomations";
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

const editsAtom = Atom.make({
  edits: new Map<string, Edit>(),
  keys: new Set<string>(),
}).pipe(Atom.keepAlive);

export interface Machine {
  environmentId: EnvironmentId;
  label: string;
  timeZone: string | undefined;
}

export function AutomationSetup() {
  const { automationHosts, projectTitle, nowMs, taskFeeds } = useHome();
  const waiting = taskFeeds.filter((feed) => feed.state === "loading");
  const failed = taskFeeds.filter((feed) => feed.state === "unavailable");
  const answered = taskFeeds.some((feed) => feed.state === "ready");
  return (
    <div className="@container/setup flex min-h-0 flex-1 flex-col">
      {(!answered || waiting.length > 0 || failed.length > 0) && (
        <div role="status" className="border-b px-4 py-2 text-xs text-warning-foreground">
          {!taskFeeds.length && <p>No machines are connected.</p>}
          {waiting.length > 0 && (
            <p>Waiting for automations from {waiting.map((feed) => feed.label).join(", ")}</p>
          )}
          {failed.length > 0 && (
            <p>Couldn’t load automations from {failed.map((feed) => feed.label).join(", ")}</p>
          )}
        </div>
      )}
      <AutomationRows
        automationHosts={automationHosts}
        projectTitle={projectTitle}
        nowMs={nowMs}
        answered={answered}
      />
    </div>
  );
}

type SetupData = Pick<ReturnType<typeof useHome>, "automationHosts" | "nowMs"> & {
  answered: boolean;
};

// Crew membership uses quiet thread shells. Keep live Home updates and editor typing outside this calculation.
function AutomationRows({
  automationHosts,
  projectTitle,
  nowMs,
  answered,
}: SetupData & Pick<ReturnType<typeof useHome>, "projectTitle">) {
  const { environments } = useEnvironments();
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
      environments.find((env) => env.environmentId === environmentId)?.label ?? "Unknown machine",
  }));
  const machines = hosts
    .filter((host) => host.canOperate)
    .map((host) => ({
      environmentId: host.environmentId,
      label: host.machine,
      timeZone: host.timeZone,
    }));
  const rows = automationRows(hosts, origins.threadByKey, teams, places, projectTitle);
  return (
    <AutomationWorkspace
      rows={rows}
      machines={machines}
      automationHosts={automationHosts}
      nowMs={nowMs}
      answered={answered}
    />
  );
}

function AutomationWorkspace({
  rows,
  machines,
  automationHosts,
  nowMs,
  answered,
}: SetupData & {
  rows: readonly AutomationRow[];
  machines: readonly Machine[];
}) {
  const projects = useProjects();
  const messages = useMessages();
  const { taskId, environmentId, create, captain } = useSearch({
    from: "/_chat/home/automations/",
  });
  const scope = captain ? { captain } : {};
  const navigate = useNavigate();
  const router = useRouter();
  const [{ edits, keys }, setEdits] = useAtom(editsAtom);
  const switches = useAutomationSwitches();
  const panel = useRef<HTMLElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask);
  const key = create ? "new" : environmentId && taskId ? `${environmentId}:${taskId}` : "";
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
    void navigate({ to: "/home/automations", search: scope });
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- return focus when the overlaid editor gives the narrow list back
  useLayoutEffect(() => {
    const node = panel.current;
    if (!key) {
      returnTo.current?.focus();
      returnTo.current = null;
    } else if (node && getComputedStyle(node).position === "absolute") {
      returnTo.current = node.parentElement?.querySelector('[aria-current="true"]') ?? null;
      node.focus();
    }
  }, [key]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape belongs to a popup first, then to the open editor
  useEffect(() => {
    if (!key) return;
    return registerCommands(
      {},
      {
        when: homeKeysAllowed,
        onKeyDown: (event) => {
          if (
            event.key !== "Escape" ||
            event.isComposing ||
            event.defaultPrevented ||
            document.querySelector(
              '[aria-haspopup="menu"][aria-expanded="true"], [role="combobox"][aria-expanded="true"]',
            )
          )
            return false;
          event.preventDefault();
          close();
          return true;
        },
      },
    );
  }, [key, close]);
  const discard = (ids: readonly string[]) =>
    setEdits((current) => {
      const next = new Map(current.edits);
      for (const id of ids) next.delete(id);
      return next.size === current.edits.size
        ? current
        : { edits: next, keys: new Set(next.keys()) };
    });
  const change = (edit: Edit, id = key) =>
    setEdits((current) => ({
      edits: new Map(current.edits).set(id, edit),
      keys: current.keys.has(id) ? current.keys : new Set(current.keys).add(id),
    }));
  const row = rows.find((entry) => entry.key === key);
  const switchState = row && switches.state(row);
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
  const duplicate = async (entry: AutomationRow) => {
    const message = "Replace the unsaved new automation with this copy?";
    if (edits.has("new") && !((await requestConfirmDialog(message)) ?? window.confirm(message)))
      return;
    const copy = {
      ...editAutomation(entry.task),
      editingId: null,
      savedThreadId: "",
      title: duplicateName(entry.task.title, rows),
    };
    change(
      {
        environmentId: entry.environmentId,
        original: null,
        draft: copy,
      },
      "new",
    );
    void navigate({ to: "/home/automations", search: { ...scope, create: true } });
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
    <div className="relative flex min-h-0 flex-1">
      <AutomationList
        key={captain ?? ""}
        captain={captain}
        rows={rows}
        now={nowMs}
        active={key}
        editing={keys}
        answered={answered}
        switches={switches}
        deleting={deleting}
        onDelete={deleteRows}
        onOpen={(entry) =>
          void navigate({
            to: "/home/automations",
            search: { ...scope, environmentId: entry.environmentId, taskId: entry.task.id },
          })
        }
      />
      {key && (
        <aside
          key={key}
          ref={panel}
          aria-label="Automation editor"
          tabIndex={-1}
          className="absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col border-l bg-background @min-[60rem]/setup:static @min-[60rem]/setup:w-[27rem] @min-[60rem]/setup:shrink-0"
        >
          {hostId && (row || create || pending) ? (
            <AutomationEditor
              row={
                row && switchState
                  ? { ...row, task: { ...row.task, enabled: switchState.enabled } }
                  : undefined
              }
              switching={switchState?.pending ?? false}
              deleted={
                !create &&
                !row &&
                automationHosts.some(
                  (host) => host.environmentId === hostId && host.query._tag === "Success",
                )
              }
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
  );
}
