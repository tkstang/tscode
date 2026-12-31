// Custom (tkstang/voice): what voice's read tools read, as plain data built from T3's shells and
// thread projections. See fork/features/voice.md.
import { takesNote } from "../answerNotes.ts";
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";
import {
  pendingSubagentRequestsByThread,
  rolledUpRequest,
  subagentRequest,
  type RolledUpRequest,
} from "@t3tools/client-runtime/state/thread-shell";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RunStatus,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderRequestKind } from "@t3tools/contracts/providerPolicy";
import * as DateTime from "effect/DateTime";

import { deriveWaitingForYou } from "../waitingForYou.ts";
import { automationThreadNeedsUser } from "../mobileSpaces/automationThreads.logic.ts";

/** Home's waiting reasons, then working and quiet. */
export type VoiceThreadKind =
  | "approval"
  | "input"
  | "request"
  | "failed"
  | "limited"
  | "finished"
  | "working"
  | "quiet";

/** Needs the user to answer or approve. */
export const NEEDS_YOU: ReadonlySet<VoiceThreadKind> = new Set(["approval", "input", "request"]);

export const holdAt = (item: VoiceThreadItem | undefined) =>
  item?.needsHeld ? (item.needsHeldAt ?? 0) : undefined;
export const quietWatch = (before: number | undefined, item: VoiceThreadItem | undefined) =>
  !!item?.needsHeld && holdAt(item) !== before;

export interface VoiceThreadItem {
  /** `environmentId:threadId`, the handle table's key. */
  readonly key: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
  readonly project?: string;
  /** The environment's sidebar name. */
  readonly machine: string;
  readonly kind: VoiceThreadKind;
  readonly needsHeld?: true;
  readonly needsHeldAt?: number;
  readonly heldKind?: VoiceThreadKind;
  /** An otherwise quiet or working item can still end a watch. */
  readonly heldStop?: true;
  /** When the current wait began, for a waiting thread. */
  readonly since?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly latestRunCompletedAt?: string;
  /** A subagent, side chat or delegated task T3 shows inside a listed thread, which carries its requests. */
  readonly inside?: true;
  /** Keys of the threads inside this one whose own requests put it on the list. */
  readonly askedBy?: readonly string[];
}

export interface VoiceMachine {
  readonly environmentId: string;
  readonly label: string;
  readonly connected: boolean;
  /** Normally off (a laptop that sleeps): not named as a gap. */
  readonly expectedOffline: boolean;
}

/** While its machine is away, a thread's row can look quiet though its work goes on. */
export const machineConnected = (
  machines: readonly VoiceMachine[],
  environmentId: string,
): boolean =>
  machines.some((machine) => machine.environmentId === environmentId && machine.connected);

export interface VoiceQuestion {
  readonly id: string;
  /** A short label for the question, as T3's card shows it. */
  readonly header: string;
  readonly text: string;
  readonly options: readonly {
    readonly label: string;
    readonly description: string;
    /** What an answer sends for this option, when it differs from the label. */
    readonly value?: string;
  }[];
  readonly multiSelect: boolean;
  readonly allowFreeText: boolean;
  readonly required: boolean;
  /** Checking none of the options is an answer, as in T3's form. */
  readonly mayChooseNone?: true;
  readonly minSelections?: number;
}

export interface VoiceMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly at: string;
  readonly text: string;
  readonly runId?: string;
  readonly attachments?: readonly VoiceAttachment[];
}

/** A long paste is one too: the composer sends it as a text file. */
export interface VoiceAttachment {
  /** `image`, `file`, or one this client doesn't know. */
  readonly type: string;
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

/** A file a message links to or names, by its path as written, or one attached to it. */
export type VoiceFile = VoiceAttachment | { readonly path: string };

export type VoiceFileFailure =
  | "file-refused"
  | "file-outside"
  | "file-missing"
  | "file-not-text"
  | "file-no-access"
  | "file-unreadable";

export type VoiceFileRead =
  | { readonly text: string; readonly truncated: boolean }
  | { readonly error: VoiceFileFailure };

/** Opens files without judging them: only `documents.logic.ts` may call it. */
export interface VoiceFiles {
  /** The folder a thread works in. */
  folder(environmentId: string, threadId: string): string | undefined;
  read(environmentId: string, folder: string, path: string): Promise<VoiceFileRead>;
  attachment(environmentId: string, attachment: VoiceAttachment): Promise<VoiceFileRead>;
}

/** One thread's projection, reduced to what the read tools use. */
export interface VoiceThreadState {
  /** User and assistant prose, oldest first, without automatic messages. */
  readonly messages: readonly VoiceMessage[];
  readonly runs: readonly {
    readonly id: string;
    readonly ordinal: number;
    readonly status: OrchestrationV2RunStatus;
    readonly userMessageId: string;
    readonly completedAt?: string;
  }[];
  readonly questions: readonly { readonly createdAt: string; readonly resolvedAt?: string }[];
  readonly items: readonly {
    readonly type: string;
    /** When it started, or last changed (later, so never too early). */
    readonly at: string;
    readonly messageId?: string;
    /** The run a user message went to: a steered one joins a run another message started. */
    readonly runId?: string;
    /** A collapsed group of work items: what it hides isn't here. */
    readonly collapsed: boolean;
  }[];
  readonly pending?:
    | {
        readonly kind: "question";
        readonly requestId: string;
        /** False when the run can't take an answer any more (`not_resumable`). */
        readonly answerable: boolean;
        readonly responseMode?: "message";
        /** The agent reads every answer as text, so his own words can close it (`takesNote`). */
        readonly closable?: true;
        readonly questions: readonly VoiceQuestion[];
      }
    /** `approval` is only the kind of thing to approve: its command or path never reaches voice. */
    | { readonly kind: "needs-you-in-app"; readonly approval?: ProviderRequestKind };
  /** A request holds the agent until Thomas acts, whatever else it has asked without stopping. */
  readonly held?: true;
}

/** What is open on screen: a T3 thread, another app's session, or no thread at all. */
export type VoiceOpenThread =
  | { readonly environmentId: string; readonly threadId: string }
  | "not-t3"
  | "nothing";

/** What threads need, by thread key: their last reply says it, or they left a question open for it. */
export interface VoiceReplies {
  /** What each says it needs, most urgent first (tkstang/needs-kinds). */
  readonly needs: ReadonlyMap<string, readonly ThreadNeed[]>;
  /** Those of `needs` with a question left open (tkstang/needs-you-panel), which stands while they work on. */
  readonly asking: ReadonlySet<string>;
  /** The machines with a reply not read for that yet, a hidden thread's too: it may turn out to need him. */
  readonly unreadOn: ReadonlySet<string>;
  readonly questionsStale?: boolean;
}

export type VoiceReadFailure = "thread-unavailable";

export interface VoiceSearchMatch {
  readonly threadId: string;
}

/** The page's reads, behind one interface so the tools are tested without T3. */
export interface VoiceReads {
  /** The threads voice may bring up: those Home lists, without the ones Thomas hides. */
  items(): readonly VoiceThreadItem[];
  /**
   * Hidden ones too, only to look up a thread already part of the conversation or launched from it,
   * and to tell its name from others. Answering a hidden thread that waited hides it again.
   */
  reachable(): readonly VoiceThreadItem[];
  machines(): readonly VoiceMachine[];
  /** What Thomas hides isn't known yet, so `items` holds only threads that need him. */
  limited?(): boolean;
  /** For `get_attention` alone. Left out where the client doesn't read replies. */
  replies?(): VoiceReplies;
  /** One `getThreadProjection` read: no subscription, no visit. */
  read(environmentId: string, threadId: string): Promise<VoiceThreadState | VoiceReadFailure>;
  readonly files: VoiceFiles;
  /** T3's message search on one environment. */
  search(
    environmentId: string,
    query: string,
  ): Promise<readonly VoiceSearchMatch[] | "unavailable">;
}

export const threadItemKey = (environmentId: string, threadId: string) =>
  `${environmentId}:${threadId}`;

const isoOrUndefined = (value: string | null | undefined) => value ?? undefined;

/**
 * The threads voice may bring up. `listed` is what Home lists (`environmentId:threadId`), or
 * undefined until its rules have run. A thread they haven't judged is left out unless it waits on
 * Thomas, which no rule hides, or this session `launched` it.
 */
export function voiceListedShells(
  shells: readonly EnvironmentThreadShell[],
  listed: ReadonlySet<string> | undefined,
  launched: ReadonlySet<string>,
): readonly EnvironmentThreadShell[] {
  return shells.filter((shell) => {
    const key = threadItemKey(shell.environmentId, shell.id);
    return listed?.has(key) === true || launched.has(key) || automationThreadNeedsUser(shell);
  });
}

const shellKey = (shell: EnvironmentThreadShell) => threadItemKey(shell.environmentId, shell.id);

/** The thread another shows inside: a subagent's, a side chat's or a delegated task's. */
function parentKeyOf(shell: EnvironmentThreadShell): string | undefined {
  const { lineage, delegatedFrom, environmentId } = shell;
  if (lineage?.relationshipToParent === "subagent" || lineage?.sideChat === true)
    return lineage.parentThreadId === null
      ? undefined
      : threadItemKey(environmentId, lineage.parentThreadId);
  return delegatedFrom == null
    ? undefined
    : threadItemKey(delegatedFrom.environmentId, delegatedFrom.threadId);
}

/**
 * Each nested thread's way up to the listed one it shows inside, itself first, by key. One whose
 * chain breaks (a parent archived or not here) has none, so its own requests aren't lost.
 */
function waysUp(
  shells: readonly EnvironmentThreadShell[],
): ReadonlyMap<string, readonly EnvironmentThreadShell[]> {
  const live = new Map(
    shells
      .filter((shell) => shell.archivedAt == null && shell.deletedAt == null)
      .map((shell) => [shellKey(shell), shell]),
  );
  const ways = new Map<string, readonly EnvironmentThreadShell[]>();
  for (const [key, shell] of live) {
    const way = [shell];
    const seen = new Set([key]);
    let parentKey = parentKeyOf(shell);
    while (parentKey !== undefined && !seen.has(parentKey)) {
      seen.add(parentKey);
      const parent = live.get(parentKey);
      if (parent === undefined) break;
      way.push(parent);
      parentKey = parentKeyOf(parent);
    }
    if (parentKey === undefined && way.length > 1) ways.set(key, way);
  }
  return ways;
}

/** Whether the first thread's own request reaches the last, by T3's rule for marking parents. */
function requestReaches(way: readonly EnvironmentThreadShell[]): boolean {
  // Only the first one's request counts here, not those raised on the way.
  const sources = way.map(({ source }, at) =>
    at === 0 ? source : { ...source, pendingRuntimeRequest: null, pendingBackgroundTasks: [] },
  );
  let delegated: { parentThreadId: ThreadId; request: RolledUpRequest }[] = [];
  let from = 0;
  for (;;) {
    let to = from + 1;
    while (to < way.length && way[to]!.environmentId === way[from]!.environmentId) to += 1;
    const top = sources[to - 1]!;
    const marked = pendingSubagentRequestsByThread(sources.slice(from, to), delegated).get(top.id);
    if (to === way.length) return marked !== undefined;
    const request = marked ?? rolledUpRequest(top, subagentRequest(top));
    if (request === null) return false;
    delegated = [{ parentThreadId: way[to]!.id, request }];
    from = to;
  }
}

export function requestSources(shells: readonly EnvironmentThreadShell[]) {
  const ways = waysUp(shells);
  const askers = new Map<string, string[]>();
  for (const [key, way] of ways) {
    const [asker] = way;
    const listed = way.at(-1)!;
    if (
      listed.pendingSubagentRequest == null ||
      (asker?.source.pendingRuntimeRequest == null &&
        !asker?.source.pendingBackgroundTasks?.length) ||
      !requestReaches(way)
    )
      continue;
    askers.set(shellKey(listed), [...(askers.get(shellKey(listed)) ?? []), key]);
  }
  return { ways, askers };
}

/** Every live thread, classified by Home's rules; working and quiet threads after. */
export function voiceThreadItems(
  shells: readonly EnvironmentThreadShell[],
  context: {
    readonly now: string;
    readonly projectTitle: (environmentId: string, projectId: string) => string | undefined;
    readonly machine: (environmentId: string) => string;
  },
): VoiceThreadItem[] {
  const waiting = new Map(
    deriveWaitingForYou(shells, { now: context.now }).map((item) => [
      threadItemKey(item.environmentId, item.threadId),
      item,
    ]),
  );
  const { ways, askers } = requestSources(shells);
  return shells
    .filter((shell) => shell.archivedAt == null && shell.deletedAt == null)
    .map((shell) => {
      const key = shellKey(shell);
      const askedBy = askers.get(key);
      const wait = waiting.get(key);
      const status = resolveThreadListRowStatus(shell);
      const kind: VoiceThreadKind =
        // Voice names open requests only, so its shells carry no Blocked mark (tkstang/reply-asks).
        (wait?.reason === "blocked" ? "finished" : wait?.reason) ??
        (status === "preparing" || status === "working" || status === "waiting"
          ? "working"
          : "quiet");
      const project = context.projectTitle(shell.environmentId, shell.projectId);
      const completed = isoOrUndefined(shell.latestRun?.completedAt);
      const held = shell.needsHeld || ((!!shell.heldKinds || shell.quietQuestions) && !wait);
      const heldStop =
        held &&
        (shell.runtime?.status === "failed" ||
          shell.hasPendingUserInput ||
          shell.hasPendingApprovals ||
          shell.pendingSubagentRequest != null ||
          (shell.pendingGuestMessageCount ?? 0) > 0);
      return {
        key,
        environmentId: shell.environmentId,
        threadId: shell.id,
        title: shell.title,
        ...(project === undefined ? {} : { project }),
        machine: context.machine(shell.environmentId),
        kind,
        ...(wait?.since == null ? {} : { since: wait.since }),
        createdAt: shell.createdAt,
        updatedAt: shell.updatedAt,
        ...(held ? { needsHeld: true as const, needsHeldAt: shell.needsHeldAt ?? 0 } : {}),
        ...(heldStop
          ? {
              heldStop: true as const,
              heldKind: (shell.hasPendingApprovals || shell.pendingSubagentRequest === "approval"
                ? "approval"
                : shell.hasPendingUserInput || shell.pendingSubagentRequest === "user_input"
                  ? "input"
                  : shell.pendingGuestMessageCount
                    ? "request"
                    : shell.runtime?.lastErrorClass === "usage_limit"
                      ? "limited"
                      : "failed") as VoiceThreadKind,
            }
          : {}),
        ...(completed === undefined ? {} : { latestRunCompletedAt: completed }),
        ...(ways.has(key) ? { inside: true as const } : {}),
        ...(askedBy === undefined ? {} : { askedBy }),
      };
    });
}

/** Whether he has written since the thread's last run ended, even if the message still waits. */
function answeredSince(shell: EnvironmentThreadShell): boolean {
  const { latestUserAuthoredMessageAt: authored, latestUserMessageAt, latestRun } = shell;
  // Older servers don't say who wrote it.
  const said = authored === undefined ? latestUserMessageAt : authored;
  return Date.parse(said ?? "") > Date.parse(latestRun?.completedAt ?? "");
}

/**
 * What the marked shells need: by their last reply (`markReplyAsk`), until he writes, or by the
 * questions they left open (`markOpenQuestions`), until those are closed. One marked without needs
 * is only a guess from its wording (tkstang/reply-asks), so it isn't here.
 */
export function voiceStatedNeeds(
  marked: readonly EnvironmentThreadShell[],
  now: string,
): Pick<VoiceReplies, "needs" | "asking"> {
  // custom: writing in the thread doesn't close a Switchboard question (tkstang/needs-you-snooze)
  const stated = marked.filter(
    (shell) => shell.replyNeeds?.length && (shell.openQuestions || !answeredSince(shell)),
  );
  const byKey = new Map(stated.map((shell) => [shellKey(shell), shell]));
  const waiting = deriveWaitingForYou(stated, { now }).flatMap(
    ({ environmentId, threadId, reason }) => {
      const key = threadItemKey(environmentId, threadId);
      const shell = byKey.get(key);
      return reason === "blocked" && shell !== undefined ? [[key, shell] as const] : [];
    },
  );
  return {
    needs: new Map(waiting.map(([key, shell]) => [key, shell.replyNeeds ?? []])),
    asking: new Set(waiting.flatMap(([key, shell]) => (shell.openQuestions ? [key] : []))),
  };
}

/**
 * The threads voice may bring up, as it names them. Who a request is for is judged before anything
 * is hidden: a subagent's question to a hidden parent that is still at work isn't Thomas's.
 */
export function voiceListedItems(
  shells: readonly EnvironmentThreadShell[],
  listed: ReadonlySet<string> | undefined,
  launched: ReadonlySet<string>,
  context: Parameters<typeof voiceThreadItems>[1],
): VoiceThreadItem[] {
  const shown = new Set(voiceListedShells(shells, listed, launched).map(shellKey));
  return voiceThreadItems(shells, context).filter((item) => shown.has(item.key));
}

const iso = (value: DateTime.Utc | null | undefined) =>
  value == null ? undefined : DateTime.formatIso(value);

/** The projection as the read tools see it. */
export function voiceThreadState(projection: OrchestrationV2ThreadProjection): VoiceThreadState {
  const messages = projection.messages
    .filter(
      (message) =>
        (message.role === "user" || message.role === "assistant") &&
        message.notification === undefined &&
        message.delegatedCompletion === undefined &&
        message.workflowScript !== true &&
        message.text.trim() !== "",
    )
    .map((message) => ({
      id: message.id,
      role: message.role as "user" | "assistant",
      at: DateTime.formatIso(message.createdAt),
      text: message.text,
      ...(message.runId === null ? {} : { runId: message.runId }),
      ...(message.attachments.length === 0 ? {} : { attachments: message.attachments }),
    }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const pending = derivePendingThreadRequests(projection);
  const question = pending.userInputs[0];
  const held =
    projection.runtimeRequests.some(
      (request) => request.status === "pending" && request.responseCapability.type !== "message",
    ) ||
    // A secret card is no runtime request, and joining the turn would dismiss it. As in T3's shell,
    // one left on a run that is over asks nothing any more.
    projection.turnItems.some(
      (item) =>
        item.type === "secret_request" &&
        item.secretStatus === "pending" &&
        projection.runs.some((run) => run.id === item.runId && RUN_LIVE.has(run.status)),
    );
  return {
    messages,
    ...(held ? { held: true as const } : {}),
    runs: projection.runs.map((run) => {
      const completedAt = iso(run.completedAt);
      return {
        id: run.id,
        ordinal: run.ordinal,
        status: run.status,
        userMessageId: run.userMessageId,
        ...(completedAt === undefined ? {} : { completedAt }),
      };
    }),
    questions: projection.runtimeRequests
      .filter((request) => request.kind === "user_input")
      .map((request) => {
        const resolvedAt = iso(request.resolvedAt);
        return {
          createdAt: DateTime.formatIso(request.createdAt),
          ...(resolvedAt === undefined ? {} : { resolvedAt }),
        };
      }),
    items: projection.turnItems.map((item) => ({
      type: item.type,
      at: DateTime.formatIso(item.startedAt ?? item.updatedAt),
      ...(item.type === "user_message"
        ? { messageId: item.messageId, ...(item.runId === null ? {} : { runId: item.runId }) }
        : {}),
      collapsed: item.deferredWork !== undefined,
    })),
    ...(question !== undefined
      ? {
          pending: {
            kind: "question" as const,
            requestId: question.requestId,
            answerable: question.responseCapability !== "not_resumable",
            ...(question.responseCapability === "message"
              ? { responseMode: "message" as const }
              : {}),
            ...(question.questions.every(takesNote) ? { closable: true as const } : {}),
            questions: question.questions.map((entry) => ({
              id: entry.id,
              header: entry.header,
              text: entry.question,
              options: entry.options.map((option) => ({
                label: option.label,
                description: option.description,
                ...(option.value === undefined ? {} : { value: option.value }),
              })),
              multiSelect: entry.multiSelect,
              allowFreeText: entry.allowCustomAnswer !== false,
              required: entry.required !== false,
              ...(entry.multiSelect && entry.required !== true
                ? { mayChooseNone: true as const }
                : {}),
              ...(entry.minSelections === undefined ? {} : { minSelections: entry.minSelections }),
            })),
          },
        }
      : pending.approvals[0] !== undefined
        ? {
            pending: {
              kind: "needs-you-in-app" as const,
              approval: pending.approvals[0].requestKind,
            },
          }
        : {}),
  };
}

const RUN_OVER: ReadonlySet<OrchestrationV2RunStatus> = new Set([
  "completed",
  "failed",
  "interrupted",
  "cancelled",
  "rolled_back",
]);
/** The shell's: `isActivityRunForShell` in the server's ProjectionStore. */
const RUN_LIVE: ReadonlySet<OrchestrationV2RunStatus> = new Set([
  "preparing",
  "starting",
  "running",
  "waiting",
]);
const RUN_NOT_STARTED: ReadonlySet<OrchestrationV2RunStatus> = new Set(["queued", "preparing"]);

export const runOver = (run: VoiceThreadState["runs"][number]) => RUN_OVER.has(run.status);
export const runNotStarted = (run: VoiceThreadState["runs"][number]) =>
  RUN_NOT_STARTED.has(run.status);

/** A promoted message joins another run and its original queued run is cancelled. */
export function runForMessage(state: VoiceThreadState, messageId: string) {
  const joined = state.items.find((item) => item.messageId === messageId)?.runId;
  return (
    state.runs.find((run) => run.id === joined) ??
    state.runs.find((run) => run.userMessageId === messageId)
  );
}

/** The run under way: while a question is open, the one that asked it. */
export function activeRun(state: VoiceThreadState): VoiceThreadState["runs"][number] | undefined {
  return state.runs
    .filter((run) => !runOver(run) && !runNotStarted(run))
    .sort((a, b) => a.ordinal - b.ordinal)[0];
}

/** Everything an answer depends on: the same request with this signature is the same question. */
export function questionSignature(state: VoiceThreadState): string | undefined {
  const pending = state.pending;
  if (pending?.kind !== "question" || !pending.answerable) return undefined;
  return JSON.stringify([pending.requestId, pending.questions]);
}
