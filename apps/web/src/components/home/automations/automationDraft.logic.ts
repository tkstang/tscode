/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ProjectId, ScheduledTaskId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  type ScheduledTask,
  type ScheduledTaskUpsertInput,
} from "@t3tools/contracts/scheduledTask";
import {
  scheduleFromDraft,
  taskToDraft,
  type DraftState,
} from "../../settings/scheduledTasksSettings.logic";

export interface Hours {
  readonly from: number;
  readonly until: number;
}

const duration = ({ from, until }: Hours) => (until - from + 24) % 24;

// Match date's zero-padded output as text. No shell arithmetic, variables, or changes to the user's check.
function hoursLine(hours: Hours) {
  const allowed = Array.from({ length: duration(hours) }, (_, i) =>
    String((hours.from + i) % 24).padStart(2, "0"),
  );
  return `case "$(date +%H)" in ${allowed.join("|")}) ;; *) exit 1 ;; esac # TS Code hours ${hours.from}-${hours.until}`;
}

export function readCheck(script = "") {
  const cut = script.indexOf("\n");
  const line = cut === -1 ? script : script.slice(0, cut);
  const match = / # TS Code hours (\d{1,2})-(\d{1,2})$/.exec(line);
  if (match) {
    const hours = { from: Number(match[1]), until: Number(match[2]) };
    if (hours.from < 24 && hours.until < 24 && duration(hours) > 0 && hoursLine(hours) === line)
      return { hours, check: cut === -1 ? "" : script.slice(cut + 1) };
  }
  return { hours: null, check: script };
}

export function writeCheck(hours: Hours | null, check: string) {
  return hours ? hoursLine(hours) + (check ? "\n" + check : "") : check;
}

export interface AutomationDraft extends DraftState {
  readonly hours: Hours | null;
  readonly sourceWorkspace?: ScheduledTask["workspaceStrategy"] | undefined;
  readonly interval?: { readonly amount: string; readonly unit: "hours" | "minutes" };
}

export function editAutomation(task: ScheduledTask): AutomationDraft {
  const { hours, check } = readCheck(task.gateScript);
  return {
    ...taskToDraft(task),
    hours,
    gateScript: check,
    sourceWorkspace: task.workspaceStrategy,
  };
}

export function startsLabel(draft: AutomationDraft) {
  const condition = draft.gateScript.trim() ? " when the check passes" : "";
  if (draft.scheduleMode === "webhook") return "Starts on an accepted webhook.";
  if (draft.scheduleMode === "once") return `Starts a model once${condition}.`;
  const minutes = Number(draft.intervalMinutes);
  const count =
    draft.scheduleMode === "fixed"
      ? draft.weekdays.size
      : Math.ceil(((draft.hours ? duration(draft.hours) : 24) * 60) / minutes);
  if (!Number.isFinite(count) || count < 1) return "";
  return `Starts a model up to ${count} ${count === 1 ? "time" : "times"} a ${draft.scheduleMode === "fixed" ? "week" : "day"}${condition}.`;
}

export function automationInput(
  draft: AutomationDraft,
  live: ScheduledTask | null,
  options: {
    readonly model: ModelSelection | null;
    readonly baseRef: string;
    readonly gates: boolean;
    readonly threadModes: boolean;
    readonly sendMode: boolean;
  },
): ScheduledTaskUpsertInput | null {
  const modelSelection = draft.modelSelection ?? options.model;
  if (
    (draft.editingId && !live) ||
    !draft.title.trim() ||
    !draft.prompt.trim() ||
    !draft.projectId ||
    !modelSelection ||
    (draft.hours !== null && draft.hours.from === draft.hours.until)
  )
    return null;
  const schedule = scheduleFromDraft(draft);
  if (
    !schedule ||
    (schedule.type === "interval" &&
      (!Number.isSafeInteger(schedule.everyMs) ||
        schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS))
  )
    return null;
  // Unbinding a root thread defaults to a worktree. Rebinding brings back its full workspace.
  const source = draft.sourceWorkspace;
  const workspaceStrategy =
    source && (draft.threadId || source.type === draft.workspaceMode)
      ? source
      : draft.workspaceMode === "root"
        ? { type: "root" as const }
        : draft.workspaceMode === "existing_worktree"
          ? { type: "existing_worktree" as const, worktreePath: draft.existingWorktreePath }
          : {
              type: "worktree" as const,
              baseRef: draft.baseRef || options.baseRef,
              startFromOrigin: draft.startFromOrigin,
            };
  const gate = writeCheck(draft.hours, draft.gateScript);
  return {
    ...(draft.editingId ? { id: draft.editingId as ScheduledTaskId, requireExisting: true } : {}),
    title: draft.title.trim(),
    prompt: draft.prompt.trim(),
    enabled: live?.enabled ?? true,
    schedule,
    projectId: draft.projectId as ProjectId,
    threadId: draft.threadId ? (draft.threadId as ThreadId) : null,
    ...(draft.savedThreadId && !draft.threadId ? { unbindThread: true } : {}),
    ...(options.threadModes ? { threadMode: draft.threadMode } : {}),
    ...(options.sendMode ? { sendMode: draft.sendMode } : {}),
    workspaceStrategy,
    modelSelection,
    runtimeMode: draft.runtimeMode,
    interactionMode: draft.interactionMode,
    ...(options.gates ? { gateScript: gate.trim() ? gate : null } : {}),
    creationSource: live?.creationSource ?? "web",
  };
}

// Dispatch timestamps and outcomes can change every minute without invalidating an open draft.
export function configurationChanged(original: ScheduledTask, live: ScheduledTask) {
  const configuration = (task: ScheduledTask) =>
    JSON.stringify([
      task.title,
      task.prompt,
      task.schedule,
      task.projectId,
      task.threadId,
      task.threadMode,
      task.sendMode,
      task.workspaceStrategy,
      task.modelSelection,
      task.runtimeMode,
      task.interactionMode,
      task.gateScript,
    ]);
  return configuration(original) !== configuration(live);
}
