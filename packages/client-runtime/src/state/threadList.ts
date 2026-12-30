import { ProjectId, type EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  foldSearchQuery,
  isMessageWordMatch,
  rankSearchItems,
  scoreThreadSearch,
  type ThreadSearchSubject,
} from "@t3tools/shared/paletteSearch";

import { scopeThreadRef, scopedThreadKey } from "../environment/scoped.ts";
import { threadKey as threadEntityKey } from "./entities.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { OlderSettledScope } from "./olderSettledThreads.ts";
import {
  isThreadWorking,
  sortInboxThreadsByReturn,
  sortWorkingThreadsBySend,
} from "./threadInbox.ts";
import {
  insertLead,
  threadSearchMatchKey,
  threadSearchSubject,
  type ThreadSearchShell,
  type EnvironmentThreadSearchMatch,
} from "./threadSearch.ts";
import { adjacentGroupMembers, placePinnedGroups } from "./threadGroups.ts";
import { effectiveSnoozed } from "./threadSettled.ts";
import { isShownUnderParent, movedThreadCopyKeys } from "./threadShell.ts";
import {
  sortActiveThreadsByOrderKey,
  sortPinnedThreadsByOrderKey,
  sortSettledThreads,
  type SettledThreadTimestampInput,
} from "./threadSort.ts";

export const THREAD_LIST_SETTLED_INITIAL_COUNT = 10;
export const THREAD_LIST_SETTLED_PAGE_COUNT = 25;

export type ThreadListSection =
  | "needsInput"
  // custom: only the ordinary web list opts in (tkstang/captains-section)
  | "captains"
  | "pinned"
  | "active"
  | "working"
  | "snoozed"
  | "settled";

type AwaitingUserInput = Pick<
  EnvironmentThreadShell,
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingGuestMessageCount"
  | "pendingSubagentRequest"
  | "replyAsks"
  | "needsHeld"
  | "heldKinds"
  | "mateNeeds"
  | "replyAsksInPlace"
>;

/**
 * The thread asks the user something: an approval, a question, a subagent's request or a guest's
 * message. A ready plan does not count: the server keeps any unused proposal actionable, so
 * abandoned plans would pile up here. Its row still says Plan Ready in its own place.
 */
export function isThreadAwaitingUser(thread: AwaitingUserInput): boolean {
  // custom: an awake mate can still need attention (tkstang/snooze-needs)
  if (thread.needsHeld) return !!thread.mateNeeds;
  // custom: only requests in the snapshot are quiet (tkstang/snooze-all)
  const held = thread.heldKinds;
  if (
    (!held?.approval && thread.hasPendingApprovals) ||
    (!held?.input && thread.hasPendingUserInput)
  )
    return true;
  if (!held?.subagent && thread.pendingSubagentRequest != null) return true;
  if (thread.replyAsks && !thread.replyAsksInPlace) return true;
  return !held?.guest && (thread.pendingGuestMessageCount ?? 0) > 0;
}

export type VisibleThreadListThread = Pick<
  EnvironmentThreadShell,
  "archivedAt" | "environmentId" | "id" | "lineage"
> & {
  readonly projectId: string;
  readonly handoff?: EnvironmentThreadShell["handoff"];
};

export interface FilterVisibleThreadListOptions {
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly scopedProjectKeys?: ReadonlySet<string> | null | undefined;
  readonly delegatedUnderParent?: ReadonlySet<string> | undefined;
}

const EMPTY_KEYS: ReadonlySet<string> = new Set();
const NO_MESSAGE_MATCHES: ThreadListMessageMatches = new Map();
const EMPTY_THREADS: ReadonlyArray<never> = [];

function sortSnoozedThreads<T extends { readonly snoozedUntil?: string | null | undefined }>(
  threads: readonly T[],
): T[] {
  if (threads.length < 2) return [...threads];
  return threads
    .map((thread) => ({ thread, wake: Date.parse(thread.snoozedUntil ?? "") || 0 }))
    .sort((left, right) => left.wake - right.wake)
    .map(({ thread }) => thread);
}

function sameElements<T>(left: readonly T[], right: readonly T[]) {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

/** Reuses the last sorted array while the input (and context) hold the same objects in order. */
function reuseLastSort<T>(sort: (threads: readonly T[], context: readonly T[]) => readonly T[]) {
  let last: { input: readonly T[]; context: readonly T[]; output: readonly T[] } | undefined;
  return (threads: readonly T[], context: readonly T[] = threads): readonly T[] => {
    if (
      last !== undefined &&
      sameElements(threads, last.input) &&
      sameElements(context, last.context)
    ) {
      return last.output;
    }
    const output = sort(threads, context);
    last = { input: threads, context, output };
    return output;
  };
}

/** Reuses the last sorted settled array when input elements are reference-identical. */
export function createMemoizedSettledThreadSorter<
  T extends SettledThreadTimestampInput & { readonly id: string },
>(): (settled: readonly T[]) => readonly T[] {
  return reuseLastSort<T>((settled) => sortSettledThreads(settled));
}

/**
 * Section order and the list layout sort the same pinned and active threads on each shell
 * update; sharing these lets the second sort reuse the first while nothing in it changed.
 */
export function createMemoizedSectionThreadSorters<T extends PartitionableThread>() {
  return {
    pinned: reuseLastSort<T>((threads) => sortPinnedThreadsByOrderKey(threads)),
    active: reuseLastSort<T>((threads, context) =>
      sortActiveThreadsByOrderKey(threads, undefined, context),
    ),
  };
}

export type ThreadListSectionSorters<T extends PartitionableThread> = ReturnType<
  typeof createMemoizedSectionThreadSorters<T>
>;

/**
 * Visible threads for a thread list: unarchived, not shown under a listed parent
 * (subagents, side chats, or delegated tasks in `delegatedUnderParent`), within
 * the optional environment/project scope, and without departed handoff copies
 * whose continuation is also listed.
 */
export function filterVisibleThreadListThreads<T extends VisibleThreadListThread>(
  threads: readonly T[],
  options: FilterVisibleThreadListOptions = {},
): T[] {
  const delegatedUnderParent = options.delegatedUnderParent ?? EMPTY_KEYS;
  const environmentId = options.environmentId ?? null;
  const scopedProjectKeys = options.scopedProjectKeys ?? null;
  const listed = threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      !isShownUnderParent(
        { environmentId: thread.environmentId, threadId: thread.id },
        thread.lineage,
        delegatedUnderParent,
      ) &&
      (environmentId === null || thread.environmentId === environmentId) &&
      (scopedProjectKeys === null ||
        scopedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`)),
  );
  // Only a continuation the list shows hides its source; otherwise both would vanish.
  const movedCopies = movedThreadCopyKeys(listed);
  if (movedCopies.size === 0) return listed;
  return listed.filter(
    (thread) =>
      !movedCopies.has(
        threadEntityKey({ environmentId: thread.environmentId, threadId: thread.id }),
      ),
  );
}

export function resolveThreadListSection(input: {
  readonly snoozed: boolean;
  readonly settled: boolean;
  readonly pinned: boolean;
  readonly working?: boolean | undefined;
  readonly needsInput?: boolean | undefined;
}): ThreadListSection {
  if (input.snoozed) return "snoozed";
  if (input.settled) return "settled";
  if (input.needsInput) return "needsInput";
  if (input.pinned) return "pinned";
  if (input.working) return "working";
  return "active";
}

export type PartitionableThread = Pick<
  EnvironmentThreadShell,
  | "archivedAt"
  | "createdAt"
  | "environmentId"
  | "handoff"
  | "group"
  | "hasActionableProposedPlan"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "id"
  | "interactionMode"
  | "latestRun"
  | "latestUserAuthoredMessageAt"
  | "latestUserMessageAt"
  | "lineage"
  | "pendingGuestMessageCount"
  | "pendingSubagentRequest"
  | "pendingUserInputAt"
  | "pinOrderKey"
  | "pinnedAt"
  | "projectId"
  | "remoteWorking"
  | "openQuestions"
  | "replyAsks"
  | "replyAsksInPlace"
  | "runtime"
  | "settledAt"
  | "settledOverride"
  | "snoozedAt"
  | "snoozedUntil"
  | "unsettledAt"
  | "updatedAt"
  | "activeOrderKey"
> & {
  readonly source?: Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest">;
};

export interface PartitionThreadListInput<T extends PartitionableThread> {
  readonly threads: readonly T[];
  readonly now: string;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly scopedProjectKeys?: ReadonlySet<string> | null | undefined;
  readonly delegatedUnderParent?: ReadonlySet<string> | undefined;
  /** Settled threads with queued offline outbox messages stay out of Settled. */
  readonly queuedThreadKeys?: ReadonlySet<string> | undefined;
  readonly workingShelfEnabled?: boolean | undefined;
  /**
   * Pinned threads and group members also wait in Working, one thread at a time. Each keeps its
   * place in Pinned or its group while it works, so it returns to that exact place.
   */
  readonly workingIncludesPinnedAndGrouped?: boolean | undefined;
  /** Pinned lists pinned threads only. Without it, one pinned member brings its whole group. */
  readonly pinnedThreadsOnly?: boolean | undefined;
  /**
   * Threads waiting on the user list in a Needs Input section. Each keeps its place in
   * Pinned, its group or Active while it waits, so it returns to that exact place.
   */
  readonly needsInputEnabled?: boolean | undefined;
  // custom: open captains keep one place while they wait or work (tkstang/captains-section)
  readonly isCaptain?: ((thread: T, key: string) => boolean) | undefined;
  readonly isAwaitingUser?: ((thread: T) => boolean) | undefined;
  /** Boring mode: sort active threads by user's latest message instead of order key. */
  readonly sortActiveBySend?: boolean | undefined;
  readonly isWorking?: ((thread: T) => boolean) | undefined;
  readonly inboxReturnAt?: ((thread: T) => number | undefined) | undefined;
  readonly sortSettled?: ((threads: readonly T[]) => readonly T[]) | undefined;
  readonly sortSections?: ThreadListSectionSorters<T> | undefined;
  readonly overrideThread?:
    | ((
        thread: T,
        threadKey: string,
      ) => { readonly section: ThreadListSection; readonly thread: T } | null)
    | undefined;
}

export interface ThreadListPartition<T> {
  readonly visibleThreads: readonly T[];
  readonly needsInputThreads: readonly T[];
  readonly captainThreads: readonly T[];
  readonly pinnedThreads: readonly T[];
  readonly activeThreads: readonly T[];
  readonly workingThreads: readonly T[];
  readonly snoozedThreads: readonly T[];
  readonly settledThreads: readonly T[];
  readonly searchableThreads: readonly T[];
  readonly nextSnoozeWakeAt: string | null;
  /**
   * Pinned and Active in order, also listing the working threads that keep a place there. Equal to
   * `pinnedThreads` and `activeThreads` unless `workingIncludesPinnedAndGrouped` or
   * `needsInputEnabled` is set.
   */
  readonly pinnedPlaces: readonly T[];
  readonly activePlaces: readonly T[];
}

export function partitionThreadList<T extends PartitionableThread>(
  input: PartitionThreadListInput<T>,
): ThreadListPartition<T> {
  const visibleThreads = filterVisibleThreadListThreads(input.threads, {
    environmentId: input.environmentId,
    scopedProjectKeys: input.scopedProjectKeys,
    delegatedUnderParent: input.delegatedUnderParent,
  });
  const workingShelfEnabled = input.workingShelfEnabled === true;
  const workingTakesAll = workingShelfEnabled && input.workingIncludesPinnedAndGrouped === true;
  const checkWorking = input.isWorking ?? isThreadWorking;
  const needsInputEnabled = input.needsInputEnabled === true;
  const checkAwaiting = input.isAwaitingUser ?? isThreadAwaitingUser;
  const queuedThreadKeys = input.queuedThreadKeys?.size ? input.queuedThreadKeys : undefined;
  const needsInput: T[] = [];
  const captainThreads: T[] = [];
  const pinned: T[] = [];
  const active: T[] = [];
  const working: T[] = [];
  const snoozed: T[] = [];
  const settled: T[] = [];

  for (const thread of visibleThreads) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const overridden = input.overrideThread?.(thread, key) ?? null;
    // custom: a parked captain follows the usual wake and settlement rules, including a
    // pending drop back into the list (tkstang/captains-section)
    if (overridden !== null) {
      pushToSection(
        overridden.section !== "settled" &&
          overridden.section !== "snoozed" &&
          input.isCaptain?.(overridden.thread, key)
          ? "captains"
          : overridden.section,
        overridden.thread,
        needsInput,
        captainThreads,
        pinned,
        active,
        working,
        snoozed,
        settled,
      );
      continue;
    }
    const isSnoozed = effectiveSnoozed(thread, { now: input.now });
    const isSettled = thread.settledOverride === "settled" && queuedThreadKeys?.has(key) !== true;
    if (!isSnoozed && !isSettled && input.isCaptain?.(thread, key)) {
      captainThreads.push(thread);
      continue;
    }
    const isPinned = thread.pinnedAt != null;
    // custom: T3 can settle a thread while a question is open (tkstang/needs-you-panel)
    const isAwaiting =
      needsInputEnabled &&
      !isSnoozed &&
      (!isSettled || thread.openQuestions !== undefined) &&
      checkAwaiting(thread);
    const isWorking = isAwaiting
      ? false
      : workingTakesAll
        ? !isSnoozed && !isSettled && checkWorking(thread)
        : // A group stays in place while its members work, so its threads never wait in Working.
          !isSnoozed &&
          !isSettled &&
          !isPinned &&
          workingShelfEnabled &&
          !thread.group &&
          checkWorking(thread);
    const section = resolveThreadListSection({
      snoozed: isSnoozed,
      settled: isSettled && !isAwaiting,
      pinned: isPinned && !isWorking,
      working: isWorking,
      needsInput: isAwaiting,
    });
    pushToSection(
      section,
      thread,
      needsInput,
      captainThreads,
      pinned,
      active,
      working,
      snoozed,
      settled,
    );
  }

  // A working or waiting thread keeps its place: it holds its pinned group in Pinned, and it is
  // sorted with the section it left, then left out, so its group and the rows around it do not move.
  const workingAway = workingTakesAll ? working : [];
  // custom: a settled one left no place (tkstang/needs-you-panel)
  const away = [
    ...workingAway,
    ...needsInput.filter((thread) => thread.settledOverride !== "settled"),
  ];
  const pinnedElsewhere = away.filter((thread) => thread.pinnedAt != null);
  const pinnedGroups = new Set<string>();
  if (input.pinnedThreadsOnly !== true) {
    placePinnedGroups(pinned, active, pinnedElsewhere);
    for (const { group } of [...pinned, ...pinnedElsewhere]) if (group) pinnedGroups.add(group.id);
  }
  const holdsPinnedPlace = (thread: T) =>
    thread.pinnedAt != null || (thread.group != null && pinnedGroups.has(thread.group.id));
  // An unpinned member of a pinned group holds a place in that group too.
  const pinnedAway = away.filter(holdsPinnedPlace);
  // An ungrouped working thread keeps one too, for the threads it started (tkstang/thread-nesting),
  // until it returns to the top of Active as the Working shelf has it.
  const activeWorking = away.filter((thread) => !holdsPinnedPlace(thread));
  const pinnedAndAway = [...pinned, ...pinnedAway];
  const pinnedPlaces = adjacentGroupMembers(
    input.sortSections?.pinned(pinnedAndAway) ?? sortPinnedThreadsByOrderKey(pinnedAndAway),
  );
  // Project folders show flat rows, so hidden groups must not change send order.
  const activeAndAway = [...active, ...activeWorking];
  const activePlaces = input.sortActiveBySend
    ? sortWorkingThreadsBySend(activeAndAway)
    : adjacentGroupMembers(
        workingShelfEnabled
          ? sortInboxThreadsByReturn(activeAndAway, input.inboxReturnAt, visibleThreads)
          : (input.sortSections?.active(activeAndAway, visibleThreads) ??
              sortActiveThreadsByOrderKey(activeAndAway, undefined, visibleThreads)),
        true,
      );
  const awayAtWork = new Set<T>([...pinnedAway, ...activeWorking]);
  const withoutAway = (threads: readonly T[]) =>
    awayAtWork.size === 0 ? threads : threads.filter((thread) => !awayAtWork.has(thread));
  const pinnedThreads = withoutAway(pinnedPlaces);
  const activeThreads = withoutAway(activePlaces);
  // A shelf that takes every working thread lists them flat by latest send alone, like Needs Input.
  const workingThreads = workingTakesAll
    ? sortWorkingThreadsBySend(working)
    : adjacentGroupMembers(sortWorkingThreadsBySend(working), true);
  // Flat, newest send first: a waiting thread is answered on its own, so its group adds nothing.
  const needsInputThreads = sortWorkingThreadsBySend(needsInput);
  const snoozedByWake = sortSnoozedThreads(snoozed);
  const snoozedThreads = adjacentGroupMembers(snoozedByWake, true);
  // Settled stays in settled order: the shelf pages by thread, then gathers each page's groups.
  const settledThreads = (input.sortSettled ?? sortSettledThreads)(settled);
  // Read before grouping: listing groups first can put a later wake on the first row.
  const nextSnoozeWakeAt =
    snoozedByWake.find((thread) => thread.snoozedUntil != null)?.snoozedUntil ?? null;

  return {
    visibleThreads,
    needsInputThreads,
    captainThreads,
    pinnedThreads,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    searchableThreads: [
      ...needsInputThreads,
      ...captainThreads,
      ...pinnedThreads,
      ...activeThreads,
      ...workingThreads,
      ...snoozedThreads,
      ...settledThreads,
    ],
    nextSnoozeWakeAt,
    pinnedPlaces,
    activePlaces,
  };
}

function pushToSection<T>(
  section: ThreadListSection,
  thread: T,
  needsInput: T[],
  captains: T[],
  pinned: T[],
  active: T[],
  working: T[],
  snoozed: T[],
  settled: T[],
): void {
  switch (section) {
    case "needsInput":
      needsInput.push(thread);
      break;
    case "captains":
      captains.push(thread);
      break;
    case "pinned":
      pinned.push(thread);
      break;
    case "active":
      active.push(thread);
      break;
    case "working":
      working.push(thread);
      break;
    case "snoozed":
      snoozed.push(thread);
      break;
    case "settled":
      settled.push(thread);
      break;
  }
}

function routeThreadOnly<T extends Pick<EnvironmentThreadShell, "environmentId" | "id">>(
  threads: readonly T[],
  routeThreadKey: string | null,
): readonly T[] {
  if (routeThreadKey === null) return EMPTY_THREADS;
  const routeThread = threads.find(
    (thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) === routeThreadKey,
  );
  return routeThread === undefined ? EMPTY_THREADS : [routeThread];
}

export interface DeriveThreadListShelvesInput<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "id">,
> {
  readonly workingThreads: readonly T[];
  readonly snoozedThreads: readonly T[];
  readonly settledThreads: readonly T[];
  readonly workingShelfExpanded: boolean;
  readonly snoozedShelfExpanded: boolean;
  readonly settledShelfExpanded: boolean;
  readonly workingRouteThreadKey: string | null;
  readonly parkedRouteThreadKey: string | null;
  readonly settledLimit: number;
  readonly isListedSettled?: ((thread: T) => boolean) | undefined;
  readonly unloadedSettledCount?: number | undefined;
}

export interface DerivedThreadListShelves<T> {
  readonly listedSettledThreads: readonly T[];
  readonly visibleSettledThreads: readonly T[];
  readonly renderedSettledThreads: readonly T[];
  readonly visibleSnoozedThreads: readonly T[];
  readonly visibleWorkingThreads: readonly T[];
  readonly workingCount: number;
  readonly snoozedCount: number;
  readonly settledCount: number;
  readonly hiddenSettledCount: number;
}

export function deriveThreadListShelves<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "id" | "group">,
>(input: DeriveThreadListShelvesInput<T>): DerivedThreadListShelves<T> {
  const listedSettledThreads =
    input.isListedSettled === undefined
      ? input.settledThreads
      : input.settledThreads.filter(input.isListedSettled);
  const settledCount = input.settledThreads.length + (input.unloadedSettledCount ?? 0);
  // The limit counts threads in settled order, so a large group fills a page and loads no further.
  // Older members sort below the rows already shown, so they never push one off the page.
  const limited =
    listedSettledThreads.length > input.settledLimit
      ? listedSettledThreads.slice(0, input.settledLimit)
      : listedSettledThreads;
  const routeSettled =
    input.parkedRouteThreadKey === null ||
    limited.some(
      (thread) =>
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) ===
        input.parkedRouteThreadKey,
    )
      ? undefined
      : input.settledThreads.find(
          (thread) =>
            scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) ===
            input.parkedRouteThreadKey,
        );
  const pagedSettled = routeSettled === undefined ? limited : [...limited, routeSettled];
  // A group's shown members list together under one heading, at its newest member's place.
  const visibleSettledThreads = adjacentGroupMembers(
    pagedSettled.length === input.settledThreads.length ? input.settledThreads : pagedSettled,
  );
  const renderedSettledThreads = input.settledShelfExpanded
    ? visibleSettledThreads
    : routeThreadOnly(visibleSettledThreads, input.parkedRouteThreadKey);
  const visibleSnoozedThreads = input.snoozedShelfExpanded
    ? input.snoozedThreads
    : routeThreadOnly(input.snoozedThreads, input.parkedRouteThreadKey);
  const visibleWorkingThreads = input.workingShelfExpanded
    ? input.workingThreads
    : routeThreadOnly(input.workingThreads, input.workingRouteThreadKey);

  return {
    listedSettledThreads,
    visibleSettledThreads,
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    workingCount: input.workingThreads.length,
    snoozedCount: input.snoozedThreads.length,
    settledCount,
    hiddenSettledCount: Math.max(0, settledCount - visibleSettledThreads.length),
  };
}

/** Message matches by `threadSearchMatchKey`, best first; `leads` marks `leadFor`. */
export type ThreadListMessageMatches = ReadonlyMap<string, { readonly leads?: boolean }>;

export interface ThreadListSearchOptions<T> {
  readonly projectTitleOf?: (thread: T) => string | null | undefined;
  readonly environmentLabelOf?: (thread: T) => string | null | undefined;
  readonly titleLimit?: number;
}

/**
 * Thread list search results: title, branch, project, environment, and pull
 * request matches ranked as the command palette ranks them, then threads listed
 * only because their messages match (`contentMatches`), in `messageMatches` order. The one
 * that leads goes above threads matched only by project or environment name, as in the palette.
 */
export function searchThreadList<
  T extends ThreadSearchShell & {
    readonly environmentId: EnvironmentId;
    readonly id: ThreadId;
  },
>(
  threads: readonly T[],
  query: string,
  messageMatches: ThreadListMessageMatches = NO_MESSAGE_MATCHES,
  // oxlint-disable-next-line effecttsgo/global-date -- Search recency uses wall-clock time outside an Effect runtime.
  now = Date.now(),
  searchOptions?: ThreadListSearchOptions<T>,
): { readonly results: ReadonlyArray<T>; readonly contentMatches: ReadonlyArray<T> } {
  const normalizedQuery = foldSearchQuery(query);
  if (normalizedQuery.length === 0) return { results: [], contentMatches: [] };
  const rankedTitles = rankSearchItems(threads, (thread, options) =>
    scoreThreadSearch(
      normalizedQuery,
      threadSearchSubject(
        thread,
        searchOptions?.projectTitleOf?.(thread) ?? null,
        searchOptions?.environmentLabelOf?.(thread),
      ),
      now,
      {
        ...options,
        picks: false,
      },
    ),
  );
  // Apply any title cap before excluding title matches from contentMatches so overflow message hits stay reachable.
  const titleMatches =
    searchOptions?.titleLimit === undefined
      ? rankedTitles
      : rankedTitles.slice(0, searchOptions.titleLimit);
  const listed = new Set(titleMatches.map(({ item }) => item));
  // In the order the server ranked their messages, as the palette lists them.
  const threadByKey = new Map(
    threads.map((thread) => [
      threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
      thread,
    ]),
  );
  let lead: T | undefined;
  const contentMatches = [...messageMatches].flatMap(([key, { leads }]) => {
    const thread = threadByKey.get(key);
    if (leads) lead = thread;
    return thread && !listed.has(thread) ? [thread] : [];
  });
  const rows = [...titleMatches.map(({ item }) => item), ...contentMatches];
  if (lead === undefined) return { results: rows, contentMatches };
  const byName = new Set(
    titleMatches.flatMap(({ item, match }) => (match.contextOnly ? [item] : [])),
  );
  const results = insertLead(rows, lead, (thread) => byName.has(thread));
  // A title one typo away lists the lead too. Moved up for its messages, it shows one.
  return results !== rows && listed.has(lead)
    ? { results, contentMatches: [lead, ...contentMatches] }
    : { results, contentMatches };
}

/**
 * Whether a message match may lead a thread list (`nextShownOrder`'s `canLead`): not one for the
 * open thread, nor for a thread the list already shows for its title, links, project or environment.
 */
export function canLeadThreadList(input: {
  readonly match: EnvironmentThreadSearchMatch | undefined;
  readonly subject: ThreadSearchSubject | undefined;
  readonly openThreadKey: string | null;
  readonly query: string;
  readonly now: number;
}): boolean {
  const { match, subject } = input;
  return (
    match !== undefined &&
    subject !== undefined &&
    isMessageWordMatch(match.quality) &&
    scopedThreadKey(scopeThreadRef(match.environmentId, match.threadId)) !== input.openThreadKey &&
    scoreThreadSearch(foldSearchQuery(input.query), subject, input.now, { picks: false }) === null
  );
}

/** The thread list's older-settled scope per environment: its scoped projects, or every project. */
export function resolveOlderSettledScopes(input: {
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly scopedProjectKeys?: ReadonlySet<string> | null | undefined;
  readonly projectRefs?:
    | ReadonlyArray<{
        readonly environmentId: EnvironmentId;
        readonly projectId: ProjectId;
      }>
    | null
    | undefined;
}): ReadonlyArray<OlderSettledScope> {
  const { environmentIds, scopedProjectKeys = null, projectRefs = null } = input;
  if (scopedProjectKeys === null && projectRefs === null) {
    return environmentIds.map((environmentId) => ({ environmentId, projectIds: null }));
  }
  return environmentIds.flatMap((environmentId): ReadonlyArray<OlderSettledScope> => {
    const projectIds =
      projectRefs !== null
        ? projectRefs.flatMap((ref) => (ref.environmentId === environmentId ? [ref.projectId] : []))
        : (() => {
            const prefix = `${environmentId}:`;
            return [...scopedProjectKeys!].flatMap((key) =>
              key.startsWith(prefix) ? [ProjectId.make(key.slice(prefix.length))] : [],
            );
          })();
    return projectIds.length === 0 ? [] : [{ environmentId, projectIds }];
  });
}

export * from "./threadListLayout.ts";
