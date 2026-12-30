/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { scheduledTaskDefaultModel } from "@t3tools/client-runtime/scheduled-task-model";
import { scheduledTaskWorktreeBaseRef } from "@t3tools/client-runtime/scheduled-task-worktree";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { clampManagedRuntimeMode } from "@t3tools/contracts/managedPolicy";
import {
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  reportedScheduledRunStatus,
  type ScheduledTask,
  type ScheduledTaskUpsertInput,
} from "@t3tools/contracts/scheduledTask";
import { createModelSelection } from "@t3tools/shared/model";
import { Link } from "@tanstack/react-router";
import { useMessages } from "gt-react";
import { EllipsisIcon, PlayIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useClientSettings, useEnvironmentSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { useProjects, useThreadModelSelection } from "~/state/entities";
import { useEnvironment } from "~/state/environments";
import { useManagedPolicy } from "~/state/managedPolicy";
import { usePaginatedBranches } from "~/state/queries";
import { providersIgnoringCheckedAtAtom, serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatDateTimeTimestamp } from "~/timestampFormat";
import { ProviderModelPicker } from "../../chat/ProviderModelPicker";
import { ScheduledTaskDestination } from "../../settings/ScheduledTasksSettings";
import {
  scheduleDraftErrors,
  unbindDraftFromThread,
} from "../../settings/scheduledTasksSettings.logic";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "../../settings/settingsLayout";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Textarea } from "../../ui/textarea";
import { stackedThreadToast, toastManager } from "../../ui/toast";
import {
  automationInput,
  configurationChanged,
  type AutomationDraft,
} from "./automationDraft.logic";
import { RUN_STATUS, type AutomationRow } from "./automations.logic";
import type { Machine } from "./AutomationSetup";
import { AutomationWhen } from "./AutomationWhen";

interface EditorProps {
  row: AutomationRow | undefined;
  original: ScheduledTask | null;
  draft: AutomationDraft;
  environmentId: EnvironmentId;
  machines: readonly Machine[];
  dirty: boolean;
  canOperate: boolean;
  switching: boolean;
  saving: boolean;
  saveError: string;
  onSave: (input: ScheduledTaskUpsertInput) => void;
  deleted: boolean;
  onChange: (draft: AutomationDraft) => void;
  onMove: (environmentId: EnvironmentId, draft: AutomationDraft) => void;
  onClose: () => void;
  onDiscard: () => void;
  onDuplicate: (row: AutomationRow) => void;
  onDelete: (row: AutomationRow) => void;
}

export function AutomationEditor(props: EditorProps) {
  const {
    row,
    original,
    draft,
    environmentId,
    machines,
    dirty,
    canOperate,
    onChange,
    onClose,
    onDiscard,
  } = props;
  const messages = useMessages();
  const [running, setRunning] = useState(false);
  const busy = running || props.saving;
  const lock = useRef(false);
  const editor = useRef<HTMLElement>(null);
  const [checkOpen, setCheckOpen] = useState(!!draft.gateScript);
  const [error, setError] = useState("");
  const run = useAtomCommand(serverEnvironment.runScheduledTaskNow);
  const format = useClientSettings((settings) => settings.timestampFormat);
  const env = useEnvironment(environmentId);
  const descriptor = env?.serverConfig?.environment;
  const caps = descriptor?.capabilities;
  const gates = caps?.scheduledTaskGateScripts === true;
  const threadModes = caps?.scheduledTaskThreadModes === true;
  const offersHours =
    gates && (descriptor?.platform.os === "linux" || descriptor?.platform.os === "darwin");
  const projects = useProjects().filter(
    (project) =>
      project.environmentId === environmentId &&
      (!project.archivedAt || project.id === draft.projectId),
  );
  const project = projects.find((item) => item.id === draft.projectId);
  const providers = useAtomValue(providersIgnoringCheckedAtAtom(environmentId));
  const settings = useEnvironmentSettings(environmentId);
  const managedPolicy = useManagedPolicy(environmentId);
  const instances = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const model =
    draft.modelSelection ??
    scheduledTaskDefaultModel({ providers, settings, managedPolicy }, project ?? null);
  const bound = useThreadModelSelection(
    draft.threadId ? scopeThreadRef(environmentId, draft.threadId as ThreadId) : null,
  );
  const shown = draft.threadId ? bound : model;
  const automatic =
    !draft.threadId && draft.workspaceMode === "worktree" && !draft.baseRef && !!project;
  const branches = usePaginatedBranches({
    environmentId,
    cwd: automatic ? project.workspaceRoot : null,
    query: "",
  });
  const loading = automatic && !branches.data && !branches.error;
  const input = automationInput(
    original
      ? draft
      : {
          ...draft,
          runtimeMode:
            clampManagedRuntimeMode(managedPolicy, draft.runtimeMode) ?? draft.runtimeMode,
        },
    row?.task ?? null,
    {
      model,
      baseRef: scheduledTaskWorktreeBaseRef(draft.baseRef, branches.refs),
      gates,
      threadModes,
      sendMode: caps?.scheduledTaskSendMode === true,
    },
  );
  const stale = original && row && configurationChanged(original, row.task);
  const webhook = draft.scheduleMode === "webhook";
  const disabled = !canOperate || busy;
  const unsupportedOnce =
    draft.scheduleMode === "once" && !caps?.oneTimeSchedules && original?.schedule.type !== "once";
  const canSave =
    !disabled &&
    !props.switching &&
    !stale &&
    !webhook &&
    !unsupportedOnce &&
    !loading &&
    !!project;
  const problem =
    draft.scheduleMode === "interval" && !(Number(draft.intervalMinutes) >= 1)
      ? "Enter an interval of at least one minute."
      : scheduleDraftErrors(draft, messages)[0]?.description;
  const legacy =
    original?.schedule.type === "interval" &&
    original.schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS;
  const change = (patch: Partial<AutomationDraft>) => {
    if (disabled) return;
    setError("");
    onChange({ ...draft, ...patch });
  };
  const runNow = async () => {
    if (
      !row ||
      disabled ||
      lock.current ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    )
      return;
    lock.current = true;
    setRunning(true);
    const result = await run({ environmentId, input: { id: row.task.id } });
    setRunning(false);
    lock.current = false;
    if (result._tag === "Success") {
      toastManager.add(stackedThreadToast({ type: "success", title: "Run requested" }));
    } else if (!isAtomCommandInterrupted(result)) {
      const description = atomCommandFailureMessage(result, messages);
      if (editor.current) setError(description);
      else
        toastManager.add(
          stackedThreadToast({ type: "error", title: `Couldn’t run ${draft.title}`, description }),
        );
    }
  };
  const cancel = () => {
    onDiscard();
    onClose();
  };
  return (
    <>
      <header ref={editor} className="flex items-center gap-2 border-b p-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {row?.name ?? original?.title ?? "New automation"}
        </h2>
        {row && canOperate && (
          <>
            {!webhook && (
              <SharedTooltipTrigger
                label="Runs the saved automation now, ignoring hours and checks"
                render={
                  <Button
                    variant="outline"
                    size="compact"
                    disabled={busy || !!row.task.blockedByPolicy}
                    onClick={() => void runNow()}
                  />
                }
              >
                <PlayIcon />
                Run now
              </SharedTooltipTrigger>
            )}
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    disabled={busy}
                    aria-label="More actions"
                  />
                }
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                {!webhook && <MenuItem onClick={() => props.onDuplicate(row)}>Duplicate</MenuItem>}
                <MenuItem variant="destructive" onClick={() => props.onDelete(row)}>
                  Delete…
                </MenuItem>
              </MenuPopup>
            </Menu>
          </>
        )}
        <Button size="icon-xs" variant="ghost" aria-label="Close editor" onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      {stale && (
        <div role="alert" className="border-b p-3 text-sm text-warning-foreground">
          This automation changed elsewhere. Your draft hasn’t been saved.{" "}
          <Button variant="outline" size="compact" disabled={busy} onClick={onDiscard}>
            Load latest
          </Button>
        </div>
      )}
      {props.deleted ? (
        <p role="alert" className="p-3 text-sm text-warning-foreground">
          This automation was deleted elsewhere. You can still copy your draft.
        </p>
      ) : (
        !canOperate && (
          <p className="p-3 text-sm text-muted-foreground">Read only on this machine.</p>
        )
      )}
      {row && (row.task.blockedByPolicy || row.task.lastRunError) && (
        <p className="border-b p-3 text-sm wrap-anywhere text-destructive">
          {row.task.blockedByPolicy ?? row.task.lastRunError}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto text-xs">
        {webhook && row ? (
          <div className="space-y-3 border-b p-4">
            <p>Runs when a webhook arrives on {row.machine}.</p>
            <p className="text-sm whitespace-pre-wrap wrap-anywhere">{draft.prompt}</p>
            <Link
              className="font-medium underline"
              to="/settings/scheduled-tasks"
              search={{ environmentId, taskId: row.task.id }}
            >
              Edit in Settings
            </Link>
          </div>
        ) : (
          <fieldset disabled={disabled} className="min-w-0 divide-y">
            <div className="space-y-3 p-4">
              <label className="block space-y-1.5">
                <span className="text-muted-foreground">Name</span>
                <Input
                  aria-label="Name"
                  value={draft.title}
                  onChange={(event) => change({ title: event.target.value })}
                />
              </label>
              <AutomationWhen
                draft={draft}
                change={change}
                disabled={disabled}
                offersOnce={caps?.oneTimeSchedules === true || original?.schedule.type === "once"}
                offersHours={offersHours}
                timeZone={
                  row?.timeZone ??
                  machines.find((machine) => machine.environmentId === environmentId)?.timeZone
                }
              />
              {legacy && (
                <p role="status" className="text-warning-foreground">
                  Saving replaces the old interval of less than a minute.
                </p>
              )}
              {unsupportedOnce && (
                <p role="alert" className="text-destructive">
                  This machine doesn’t support one-time schedules.
                </p>
              )}
              {problem && (
                <p role="alert" className="text-destructive">
                  {problem}
                </p>
              )}
            </div>
            <label className="block space-y-2 p-4">
              <span className="font-medium">What the agent is told</span>
              <Textarea
                aria-label="Instructions"
                rows={5}
                placeholder="What should the agent do each time?"
                value={draft.prompt}
                onChange={(event) => change({ prompt: event.target.value })}
              />
            </label>
            <div className="space-y-3 p-4">
              <h3 className="font-medium">Where it runs</h3>
              {!original ? (
                <div className="flex flex-wrap gap-2">
                  <div className="min-w-36 flex-1">
                    <Select
                      value={environmentId}
                      disabled={disabled || !!draft.gateScript || !!draft.hours}
                      onValueChange={(id) => {
                        if (id && id !== environmentId)
                          props.onMove(id, {
                            ...draft,
                            projectId: "",
                            threadId: "",
                            modelSelection: null,
                            baseRef: "",
                            workspaceMode: "worktree",
                            sourceWorkspace: undefined,
                            threadMode: "new_thread",
                          });
                      }}
                    >
                      <SelectTrigger size="sm" aria-label="Machine">
                        <SelectValue>{env?.label}</SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {machines.map((machine) => (
                          <SelectItem key={machine.environmentId} value={machine.environmentId}>
                            {machine.label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                  <div className="min-w-36 flex-1">
                    <Select
                      value={draft.projectId}
                      disabled={disabled}
                      onValueChange={(id) => {
                        if (id && id !== draft.projectId)
                          change({
                            projectId: id,
                            threadId: "",
                            baseRef: "",
                            workspaceMode: "worktree",
                            sourceWorkspace: undefined,
                            modelSelection: null,
                          });
                      }}
                    >
                      <SelectTrigger size="sm" aria-label="Project">
                        <SelectValue>{project?.title ?? "Choose project"}</SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {projects.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.title}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  {env?.label} · {project?.title ?? "Project not loaded"}
                  {row?.owner && ` · ${row.captain}`}
                </p>
              )}
              <ScheduledTaskDestination
                unloadedThreadLabel="Thread not loaded"
                environmentId={environmentId}
                projectId={draft.projectId}
                threadId={draft.threadId ? (draft.threadId as ThreadId) : null}
                threadMode={draft.threadMode}
                disabled={disabled || !threadModes || !project}
                onSelect={(threadId) => change({ threadId })}
                onThreadModeChange={
                  threadModes && !disabled
                    ? (threadMode) =>
                        change({
                          ...(threadMode === "new_thread" ? unbindDraftFromThread(draft) : {}),
                          threadMode,
                        })
                    : undefined
                }
              />
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Model</span>
                {shown ? (
                  <ProviderModelPicker
                    environmentId={environmentId}
                    disabled={disabled || !!draft.threadId}
                    activeInstanceId={shown.instanceId}
                    model={shown.model}
                    lockedProvider={null}
                    instanceEntries={instances}
                    modelOptionsByInstance={getCustomModelOptionsByInstance(
                      settings,
                      providers,
                      shown.instanceId,
                      shown.model,
                      { keepHiddenSelection: true },
                    )}
                    isComposerOwned={false}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    onInstanceModelChange={(id, name) => {
                      if (model?.instanceId !== id || model.model !== name)
                        change({ modelSelection: createModelSelection(id, name) });
                    }}
                  />
                ) : draft.threadId ? (
                  "Thread’s model"
                ) : (
                  "No available model"
                )}
              </div>
            </div>
            {gates && (
              <details
                className="space-y-2 p-4"
                open={checkOpen}
                onToggle={(event) => setCheckOpen(event.currentTarget.open)}
              >
                <summary className="cursor-pointer font-medium">
                  Check first, before a model starts
                </summary>
                <p className="text-muted-foreground">
                  Scheduled runs start only if this command exits successfully within 60 seconds.
                  Run now skips this check and any hours.
                </p>
                <Textarea
                  aria-label="Check first"
                  dir="ltr"
                  value={draft.gateScript}
                  onChange={(event) => change({ gateScript: event.target.value })}
                />
              </details>
            )}
          </fieldset>
        )}
        {row && (
          <div className="space-y-2 border-t p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium">Last dispatch</h3>
              <Link
                to="/home/automations/runs"
                search={{ environmentId, taskId: row.task.id }}
                className="underline"
              >
                Last runs
              </Link>
            </div>
            {!row.task.threadId && (
              <p className="text-muted-foreground">
                Some runs may be missing if their threads are no longer loaded.
              </p>
            )}
            <p>
              {RUN_STATUS[reportedScheduledRunStatus(row.task)]}
              {row.task.lastRunAt && ` · ${formatDateTimeTimestamp(row.task.lastRunAt, format)}`}
            </p>
            {row.task.threadId && (
              <Link
                className="underline"
                to="/$environmentId/$threadId"
                params={{ environmentId, threadId: row.task.threadId }}
              >
                Open thread
              </Link>
            )}
          </div>
        )}
      </div>
      {(props.saveError || error) && (
        <p role="alert" className="border-t p-3 text-xs text-destructive">
          {props.saveError || error}
        </p>
      )}
      {dirty && !webhook && (
        <footer className="flex items-center justify-end gap-2 border-t p-3">
          {loading && <span className="text-xs text-muted-foreground">Loading branch…</span>}
          <Button size="sm" variant="outline" onClick={cancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!canSave || !input}
            onClick={() => {
              if (canSave && input) props.onSave(input);
            }}
          >
            {props.saving ? "Saving…" : original ? "Save" : "Create"}
          </Button>
        </footer>
      )}
    </>
  );
}
