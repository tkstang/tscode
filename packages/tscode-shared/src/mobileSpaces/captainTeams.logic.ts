// Custom (tkstang/captain-team): Switchboard's teams and how they appear in the lists.
// See the maintainer page captains-list.md.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadReferenceRef } from "@t3tools/client-runtime/thread-origin";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  scheduledTaskThreadMode,
  type ScheduledTask,
  type ScheduledTaskListResult,
} from "@t3tools/contracts/scheduledTask";
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";
import {
  filterVisibleThreadListThreads,
  isThreadAwaitingUser,
} from "@t3tools/client-runtime/state/thread-list";
import { isShownUnderParent } from "@t3tools/client-runtime/state/thread-shell";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";

import { threadRoots } from "../threadRoots.ts";
import { isCaptain } from "./captains.logic.ts";
import { quickestNeedsFirst } from "./inboxSections.ts";
import { needUrgency } from "./replyNeeds.logic.ts";

export const REPORT_KINDS = ["asks-in-text", "stuck", "risk", "finished"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportItem {
  readonly thread: string;
  readonly kind: ReportKind;
  readonly headline: string;
  readonly at: string;
  readonly evidence: string;
  readonly next: string | null;
  readonly done: string | null;
  readonly change: "new" | "changed" | "same";
}

export interface CaptainReport {
  readonly at: string;
  readonly items: readonly ReportItem[];
}

/** Threads go by their scoped key everywhere here, as in the lists. */
export interface CaptainTeam {
  readonly captain: string;
  readonly firstMate: string | null;
  readonly report?: CaptainReport;
  readonly rest?: boolean;
  /** With the first mate. */
  readonly mates: readonly string[];
}

const PREFIX = "t3code";

/** Switchboard's name for a thread, from its scoped key. */
export function switchboardKey(key: string): string {
  const at = key.indexOf(":");
  return [PREFIX, key.slice(0, at), key.slice(at + 1)].map(encodeURIComponent).join("/");
}

function readKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const [prefix, environmentId, threadId, ...rest] = value.split("/");
  if (prefix !== PREFIX || !environmentId || !threadId || rest.length > 0) return null;
  try {
    return `${decodeURIComponent(environmentId)}:${decodeURIComponent(threadId)}`;
  } catch {
    return null;
  }
}

type Fields = Readonly<Record<string, unknown>>;
const fields = (value: unknown): Fields | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null;
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null);
const time = (value: unknown) => {
  const written = text(value);
  return written !== null && Number.isFinite(Date.parse(written)) ? written : null;
};

function readItem(value: unknown): ReportItem[] {
  const item = fields(value);
  const thread = readKey(item?.thread);
  const headline = text(item?.headline);
  const at = time(item?.at);
  const evidence = text(item?.evidence);
  const kind = REPORT_KINDS.find((known) => known === item?.kind);
  if (
    !item ||
    !thread ||
    !headline ||
    !kind ||
    !at ||
    !evidence ||
    [...headline].length > 160 ||
    [...evidence].length > 240
  )
    return [];
  const { change } = item;
  if (change !== "new" && change !== "changed" && change !== "same") return [];
  return [
    {
      thread,
      kind,
      headline,
      at,
      evidence,
      next: text(item.next),
      done: text(item.done),
      change,
    },
  ];
}

/** Switchboard's teams, checked field by field, or null when it isn't a version 1 answer. */
export function parseCaptainTeams(body: unknown): readonly CaptainTeam[] | null {
  const answer = fields(body);
  if (answer?.v !== 1 || !Array.isArray(answer.teams)) return null;
  const taken = new Set<string>();
  return answer.teams.flatMap((value): CaptainTeam[] => {
    const team = fields(value);
    const captain = readKey(team?.captain);
    if (!team || !captain) return [];
    const mates = list(team.mates).flatMap((mate) => {
      const key = readKey(fields(mate)?.key);
      // A thread is on one team at most.
      if (key === null || key === captain || taken.has(key)) return [];
      taken.add(key);
      return [key];
    });
    const firstMate = readKey(team.firstMate);
    const report = fields(team.report);
    const at = time(report?.at);
    return [
      {
        captain,
        ...(at ? { report: { at, items: list(report?.items).flatMap(readItem) } } : {}),
        ...(team.rest === true ? { rest: true } : {}),
        firstMate: firstMate !== null && mates.includes(firstMate) ? firstMate : null,
        mates,
      },
    ];
  });
}

/** Persist only fields we read. Never keep the credentials or an unchecked response. */
export function teamSnapshot(teams: readonly CaptainTeam[]) {
  return {
    v: 1,
    teams: teams.map(({ captain, firstMate, mates, rest, report }) => ({
      captain: switchboardKey(captain),
      firstMate: firstMate && switchboardKey(firstMate),
      mates: mates.map((key) => ({ key: switchboardKey(key) })),
      rest,
      report: report && {
        at: report.at,
        items: report.items.map((item) => ({ ...item, thread: switchboardKey(item.thread) })),
      },
    })),
  };
}

export type TeamChange =
  | { readonly captain: string; readonly isCaptain: boolean }
  | { readonly captain: string; readonly rest: boolean }
  | { readonly thread: string; readonly captain: string | null }
  | { readonly captain: string; readonly firstMate: string | null };

export const teamChangeBody = (change: TeamChange) => {
  const captain = change.captain === null ? null : switchboardKey(change.captain);
  if ("thread" in change) return { v: 1, thread: switchboardKey(change.thread), captain };
  if ("isCaptain" in change || "rest" in change) return { v: 1, ...change, captain };
  const { firstMate } = change;
  return { v: 1, captain, firstMate: firstMate === null ? null : switchboardKey(firstMate) };
};

/** The teams as Switchboard will list them after the change. */
export function withTeamChange(
  teams: readonly CaptainTeam[],
  change: TeamChange,
): readonly CaptainTeam[] {
  if ("isCaptain" in change || "rest" in change) {
    const { captain } = change;
    if ("isCaptain" in change && !change.isCaptain)
      return teams.filter((team) => team.captain !== captain);
    const next = withTeamChange(teams, { thread: captain, captain: null });
    const listed = next.some((team) => team.captain === captain)
      ? next
      : [...next, { captain, firstMate: null, mates: [] }];
    return "rest" in change
      ? listed.map((team) =>
          team.captain === captain
            ? { ...team, rest: change.rest }
            : change.rest && team.rest
              ? { ...team, rest: false }
              : team,
        )
      : listed;
  }
  if ("firstMate" in change && change.firstMate === null)
    return teams.map((team) =>
      team.captain === change.captain ? { ...team, firstMate: null } : team,
    );
  const thread = "thread" in change ? change.thread : change.firstMate!;
  const { captain } = change;
  const join = (team: CaptainTeam): CaptainTeam => ({
    ...team,
    mates: team.mates.includes(thread) ? team.mates : [...team.mates, thread],
    firstMate: "firstMate" in change ? thread : team.firstMate,
  });
  const next = teams.flatMap((team) => {
    if (team.captain === captain) return [join(team)];
    if (!team.mates.includes(thread)) return [team];
    const mates = team.mates.filter((mate) => mate !== thread);
    const firstMate = team.firstMate === thread ? null : team.firstMate;
    return [{ ...team, mates, firstMate }];
  });
  return captain === null || teams.some((team) => team.captain === captain)
    ? next
    : [...next, join({ captain, firstMate: null, mates: [] })];
}

export const teamOfMate = (teams: readonly CaptainTeam[], key: string) =>
  teams.find((team) => team.mates.includes(key));

interface TaskHost {
  readonly environmentId: EnvironmentId;
  readonly canOperate: boolean;
  readonly timeZone: string | undefined;
}

export interface CaptainAutomation extends TaskHost {
  readonly task: ScheduledTask;
}

export function captainAutomations(
  captains: readonly string[],
  teams: readonly CaptainTeam[],
  hosts: readonly (TaskHost & Pick<ScheduledTaskListResult, "tasks">)[],
) {
  const owners = new Map(captains.map((key) => [key, key]));
  for (const { captain, firstMate } of teams) {
    if (firstMate && owners.has(captain) && !owners.has(firstMate)) owners.set(firstMate, captain);
  }
  const byCaptain = new Map<string, CaptainAutomation[]>();
  for (const { tasks, ...host } of hosts) {
    for (const task of tasks) {
      if (!task.createdFrom) continue;
      const creator = threadReferenceRef(task.createdFrom, host.environmentId);
      const captain = owners.get(scopedThreadKey(creator));
      if (!captain) continue;
      const rows = byCaptain.get(captain) ?? [];
      rows.push({ ...host, task });
      byCaptain.set(captain, rows);
    }
  }
  const next = (task: ScheduledTask) => (task.nextRunAt ? Date.parse(task.nextRunAt) : Infinity);
  for (const rows of byCaptain.values()) {
    rows.sort(
      ({ task: a }, { task: b }) =>
        Number(b.enabled) - Number(a.enabled) ||
        Number(b.lastRunStatus === "failed") - Number(a.lastRunStatus === "failed") ||
        next(a) - next(b),
    );
  }
  return byCaptain;
}

export function groupCaptainAutomations(
  rows: readonly CaptainAutomation[],
  threads: ReadonlyMap<string, EnvironmentThreadShell>,
  unavailable: ReadonlySet<EnvironmentId>,
) {
  const byThread = new Map<string, ScheduledTask[]>();
  const withoutThread: ScheduledTask[] = [];
  for (const { environmentId, task } of rows) {
    const key = task.threadId && scopedThreadKey({ environmentId, threadId: task.threadId });
    // A new-thread task can still point at its last run.
    if (
      !key ||
      scheduledTaskThreadMode(task) === "new_thread" ||
      unavailable.has(environmentId) ||
      threads.get(key)?.archivedAt !== null
    ) {
      withoutThread.push(task);
      continue;
    }
    const group = byThread.get(key) ?? [];
    group.push(task);
    byThread.set(key, group);
  }
  return { byThread, withoutThread };
}

export function restThreadList(
  shells: readonly Shell[],
  delegatedUnderParent: ReadonlySet<string>,
) {
  const threads = filterVisibleThreadListThreads(shells, { delegatedUnderParent });
  const excluded: string[] = [];
  if (threads.length !== shells.length) {
    const listed = new Set(threads);
    for (const shell of shells) {
      if (listed.has(shell)) continue;
      const ref = { environmentId: shell.environmentId, threadId: shell.id };
      // Only helpers inherit their parent's place. Archived rows and moved copies are out.
      if (
        shell.archivedAt !== null ||
        !isShownUnderParent(ref, shell.lineage, delegatedUnderParent)
      )
        excluded.push(keyOf(shell));
    }
  }
  return { threads, excluded };
}

/**
 * Which of those threads `rest` takes, by the rows of the automation rules. Null for `now` counts a
 * snoozed one as if it were awake, for the bulk snoozes, which have to reach what they put aside.
 */
export function restCandidates(
  { threads, excluded }: ReturnType<typeof restThreadList>,
  rows: readonly { readonly key: string; readonly automation: boolean }[],
  now: string | null,
): ReadonlyMap<string, boolean> {
  const candidates = new Map(excluded.map((key) => [key, false]));
  rows.forEach(({ key, automation }, index) => {
    const thread = threads[index]!;
    candidates.set(
      key,
      !automation &&
        thread.settledOverride !== "settled" &&
        (now === null || !effectiveSnoozed(thread, { now })),
    );
  });
  return candidates;
}

export const isClosedThread = (
  thread: Partial<Pick<Shell, "archivedAt" | "settledOverride">> | undefined,
) => !!thread?.archivedAt || thread?.settledOverride === "settled";

export interface TeamPlace {
  readonly captain: string;
  /** The mate itself, or the one it is nested under. */
  readonly mate: string;
  readonly rest?: boolean;
}

/**
 * The team each thread counts with: its own, or that of the nearest mate above it. The way up ends
 * at a captain, whose own threads are nobody's mates. `parentOf` can lead in a circle.
 */
export function teamPlaces(
  teams: readonly CaptainTeam[],
  keys: Iterable<string>,
  parentOf: (key: string) => string | null | undefined,
  titleOf: (key: string) => string | undefined,
  /** Of the threads a list shows by themselves, which ones `rest` takes. Helpers aren't among them. */
  restCandidates?: ReadonlyMap<string, boolean>,
  /** Settled or archived. Such a captain keeps none of the threads it started from `rest`. */
  isClosed: (key: string) => boolean = () => false,
) {
  const captainOf = new Map(
    teams.flatMap(({ captain, mates }) => mates.map((mate) => [mate, captain] as const)),
  );
  for (const key of captainOf.keys()) {
    if (isCaptain(key, titleOf(key), teams)) captainOf.delete(key);
  }
  const places = new Map<string, TeamPlace>();
  const main = teams.find((team) => team.rest);
  if (!main && captainOf.size === 0) return { places, unknown: new Set<string>() };
  const all = [...keys];
  const stops = (key: string) => captainOf.has(key) || isCaptain(key, titleOf(key), teams);
  const { roots, unknown } = threadRoots(all, (key) => (stops(key) ? key : undefined), parentOf);
  for (const [key, mate] of roots) {
    const captain = captainOf.get(mate);
    if (captain !== undefined) places.set(key, { captain, mate });
  }
  if (!main || !restCandidates) return { places, unknown };
  for (const key of all) {
    const root = roots.get(key);
    if (places.has(key) || (root && !isClosed(root)) || restCandidates.get(key) === false) continue;
    // The highest open thread above it. One that is settled or gone holds nobody back.
    let mate = restCandidates.get(key) ? key : undefined;
    const seen = new Set([key]);
    let above = parentOf(key);
    while (above && !seen.has(above)) {
      seen.add(above);
      // Another crew, or an open captain, begins here.
      if (stops(above) && (captainOf.has(above) || !isClosed(above))) {
        above = null;
        break;
      }
      const candidate = restCandidates.get(above);
      if (candidate === false && mate === undefined) break;
      if (candidate) mate = above;
      above = parentOf(above);
    }
    if (above && restCandidates.get(key)) mate = key;
    if (mate) places.set(key, { captain: main.captain, mate, rest: true });
  }
  return { places, unknown };
}

interface TeamEntry {
  readonly key: string;
  waiting: Shell | null;
  readonly items: ReportItem[];
}

export interface TeamRow {
  readonly key: string;
  /** One note per thread, including its live need and all the findings about it. */
  readonly entries: readonly TeamEntry[];
}

export interface TeamSections {
  readonly firstMate: TeamRow | null;
  readonly needs: readonly TeamRow[];
  readonly reported: readonly TeamRow[];
  readonly newCount: number;
  readonly working: readonly TeamRow[];
  readonly quiet: readonly TeamRow[];
  /** Threads that wait on the user, the first mate's included. */
  readonly waitingCount: number;
  readonly others: number;
}

type Shell = EnvironmentThreadShell;
const keyOf = (thread: Pick<Shell, "environmentId" | "id">) =>
  `${thread.environmentId}:${thread.id}`;

/** Each mate lists once, with the first mate always in its own row. */
export function teamSections(input: {
  readonly team: CaptainTeam;
  readonly now?: string;
  readonly threadByKey: ReadonlyMap<string, Shell>;
  readonly places: ReadonlyMap<string, TeamPlace>;
  /** Every thread that waits on the user, or works, whatever the filters leave out. */
  readonly waiting: readonly Shell[];
  readonly working: readonly Shell[];
}): TeamSections {
  const { team, places } = input;
  const rowOf = (key: string) => {
    const place = places.get(key);
    return place?.captain === team.captain ? place.mate : team.mates.includes(key) ? key : null;
  };
  const rows = new Map<string, Map<string, TeamEntry>>();
  const entry = (key: string) => {
    const mate = rowOf(key)!;
    const entries = rows.get(mate) ?? new Map<string, TeamEntry>();
    rows.set(mate, entries);
    const note = entries.get(key) ?? { key, waiting: null, items: [] };
    entries.set(key, note);
    return note;
  };
  const items = (team.report?.items ?? [])
    .filter((item) => {
      const thread = input.threadByKey.get(item.thread);
      return (
        item.thread !== team.captain &&
        item.thread !== team.firstMate &&
        rowOf(item.thread) !== null &&
        thread?.archivedAt === null &&
        !thread.needsHeld &&
        !thread.quietQuestions &&
        !thread.heldKinds &&
        (!input.now || !effectiveSnoozed(thread, { now: input.now })) &&
        thread.settledOverride !== "settled"
      );
    })
    .sort((a, b) => Number(a.change === "same") - Number(b.change === "same"));
  const waiting = quickestNeedsFirst(
    input.waiting.filter((thread) => rowOf(keyOf(thread)) !== null),
  );
  for (const thread of waiting) entry(keyOf(thread)).waiting = thread;
  const needs = new Set(rows.keys());
  for (const item of items) entry(item.thread).items.push(item);
  const row = (key: string): TeamRow => ({
    key,
    // Its own first: they stand under its title, and those of a nested thread under their name.
    entries: [...(rows.get(key)?.values() ?? [])].sort(
      (a, b) => Number(b.key === key) - Number(a.key === key),
    ),
  });
  const working = new Set(input.working.map((thread) => rowOf(keyOf(thread))));
  const others = team.rest
    ? [...places].flatMap(([key, place]) =>
        place.rest &&
        place.captain === team.captain &&
        place.mate === key &&
        input.threadByKey.has(key)
          ? [key]
          : [],
      )
    : [];
  const rest = [...team.mates, ...others]
    .filter((key) => key !== team.firstMate && !rows.has(key))
    .map(row);
  return {
    firstMate: team.firstMate === null ? null : row(team.firstMate),
    needs: [...needs].filter((key) => key !== team.firstMate).map(row),
    reported: [...rows.keys()].filter((key) => key !== team.firstMate && !needs.has(key)).map(row),
    newCount: items.filter((item) => item.change === "new").length,
    working: rest.filter(({ key }) => working.has(key)),
    quiet: rest.filter(({ key }) => !working.has(key)),
    waitingCount: waiting.length,
    others: others.length,
  };
}

/**
 * What "Hide captains' mates" leaves out: threads on the team of a captain that the lists show, so
 * that nothing they need goes missing. Never the open thread.
 */
export function hiddenMates(input: {
  readonly teams: readonly CaptainTeam[];
  readonly threads: readonly Shell[];
  readonly places: ReadonlyMap<string, TeamPlace>;
  /** Left out by the other filters. */
  readonly filteredKeys: ReadonlySet<string>;
  /** Machines the open list leaves out, or another count that shows beside it. */
  readonly excludedEnvironmentIds: ReadonlySet<string>;
  readonly openKey: string | null;
  readonly now: string;
}): ReadonlySet<string> {
  const { now } = input;
  const captains = new Set(
    input.threads
      .filter(
        (thread) =>
          isCaptain(keyOf(thread), thread.title, input.teams) &&
          thread.archivedAt === null &&
          thread.settledOverride !== "settled" &&
          !effectiveSnoozed(thread, { now }) &&
          !input.excludedEnvironmentIds.has(thread.environmentId) &&
          !input.filteredKeys.has(keyOf(thread)),
      )
      .map(keyOf),
  );
  return hiddenMateRows(
    input,
    (place, thread) =>
      captains.has(place.captain) && !input.excludedEnvironmentIds.has(thread.environmentId),
  );
}

// custom: the grid hides just the first mate's branch. Both filters keep the
// open row and use the nearest mate chosen by teamPlaces (tkstang/captains-section).
export function hiddenMateRows(
  input: {
    readonly teams: readonly CaptainTeam[];
    readonly threads: readonly Shell[];
    readonly places: ReadonlyMap<string, TeamPlace>;
    readonly openKey: string | null;
  },
  hides: (place: TeamPlace, thread: Shell) => boolean,
): ReadonlySet<string> {
  const hidden = new Set<string>();
  for (const thread of input.threads) {
    const key = keyOf(thread);
    const place = input.places.get(key);
    if (
      place &&
      !place.rest &&
      key !== input.openKey &&
      hides(place, thread) &&
      !isCaptain(key, thread.title, input.teams)
    )
      hidden.add(key);
  }
  return hidden;
}

type MateNeeds = NonNullable<Shell["mateNeeds"]>;

const REQUEST_KINDS = {
  approval: "approve",
  input: "decide",
  request: "review",
  action: "do",
} as const;

/** A card, an approval or a guest's message. What a reply or an open question asks is `replyNeeds`. */
function cardOf(thread: Shell) {
  const request = resolveThreadRequest(thread);
  return request === "action" && thread.replyAsks ? null : request;
}

function needsOf(thread: Shell): readonly ThreadNeed[] {
  const card = cardOf(thread);
  return [
    ...(card ? [{ kinds: [REQUEST_KINDS[card]], time: null, noRush: false, what: "" }] : []),
    ...(thread.replyNeeds ?? []),
  ];
}

function mateNeeds(mates: readonly Shell[], captain: Shell): MateNeeds {
  // A guess from a reply's wording is no request, on the captain either.
  const requests = mates.filter((mate) => mate.openQuestions || cardOf(mate));
  return {
    count: mates.length + (isThreadAwaitingUser(captain) ? 1 : 0),
    needs: mates.flatMap(needsOf).sort((a, b) => needUrgency(a) - needUrgency(b)),
    ...(requests.length === 0
      ? {}
      : {
          asked: {
            since: requests.map((mate) => mate.openQuestions?.since ?? mate.updatedAt).sort()[0]!,
            version: requests
              .map((mate) => `${keyOf(mate)}@${mate.openQuestions?.version ?? ""}`)
              .join(),
          },
        }),
  };
}

const marked = new WeakMap<Shell, { readonly said: string; readonly thread: Shell }>();

/** The captain as one that waits on the user for its hidden mates too. */
export function withMateNeeds(captain: Shell, mates: MateNeeds | undefined): Shell {
  if (mates === undefined) return captain;
  const said = JSON.stringify(mates);
  const known = marked.get(captain);
  // One copy per shell, so memoized rows and sorted lists keep their identity.
  if (known?.said === said) return known.thread;
  const { replyAsksInPlace, replyNeeds, ...shell } = captain;
  const needs = [...(replyAsksInPlace ? [] : (replyNeeds ?? [])), ...mates.needs].sort(
    (a, b) => needUrgency(a) - needUrgency(b),
  );
  const openQuestions = captain.openQuestions ?? mates.asked;
  const thread: Shell = {
    ...shell,
    // A card of its own stays a request, which the mark for a reply would turn into Blocked.
    ...(cardOf(captain) ? {} : { replyAsks: true }),
    ...(needs.length === 0 ? {} : { replyNeeds: needs }),
    ...(openQuestions === undefined ? {} : { openQuestions }),
    mateNeeds: mates,
  };
  marked.set(captain, { said, thread });
  return thread;
}

/** The threads, with what the hidden mates need on their captains. */
export function countOnCaptains(
  threads: readonly Shell[],
  hidden: ReadonlySet<string>,
  places: ReadonlyMap<string, TeamPlace>,
  now: string,
): readonly Shell[] {
  if (hidden.size === 0) return threads;
  const waiting = new Map<string, Shell[]>();
  for (const thread of threads) {
    const key = keyOf(thread);
    if (
      !hidden.has(key) ||
      !isThreadAwaitingUser(thread) ||
      effectiveSnoozed(thread, { now }) ||
      (thread.settledOverride === "settled" && thread.openQuestions === undefined)
    )
      continue;
    const { captain } = places.get(key)!;
    waiting.set(captain, [...(waiting.get(captain) ?? []), thread]);
  }
  if (waiting.size === 0) return threads;
  return threads.map((thread) => {
    const mates = waiting.get(keyOf(thread));
    return mates ? withMateNeeds(thread, mateNeeds(mates, thread)) : thread;
  });
}
