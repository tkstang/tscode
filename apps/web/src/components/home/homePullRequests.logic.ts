/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-pull-requests): the groups on Home's Pull requests page, selecting several
// pull requests, and the message one thread gets for them. See home-pull-requests.md in the docs.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadRunWorking } from "@t3tools/client-runtime/state/thread-inbox";

import {
  type OpenPullRequestItem,
  type PullRequestAttention,
  pullRequestKey,
} from "./homePage.logic";

export type PullRequestGroupId = "needs" | "merge" | "progress" | "unknown";

const GROUP_ORDER: ReadonlyArray<PullRequestGroupId> = ["needs", "merge", "progress", "unknown"];

const PROBLEMS: ReadonlySet<PullRequestAttention> = new Set([
  "failing",
  "changes-requested",
  "conflicting",
  "rebase",
]);

export const isPullRequestProblem = (attention: PullRequestAttention) => PROBLEMS.has(attention);

/** A thread Home started for a pull request, until the thread list shows it running and linked. */
export interface LaunchedThread {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  /** The thread list has shown it, so it is gone if the list no longer does. */
  readonly seen: boolean;
}

export interface PullRequestRow {
  readonly item: OpenPullRequestItem;
  /** The thread the row names: the one at work, else the most recently updated. */
  readonly thread:
    | (Pick<LaunchedThread, "environmentId" | "threadId" | "title"> & {
        /** Home doesn't list it, so its title stays out and it can't be opened from here. */
        readonly hidden: boolean;
      })
    | null;
  readonly shell: EnvironmentThreadShell | null;
  /** A thread is on it, so no second one may start on the same branch. */
  readonly working: boolean;
  readonly otherThreads: number;
}

const threadKey = (ref: { readonly environmentId: string; readonly threadId: string }) =>
  `${ref.environmentId}:${ref.threadId}`;

const shellMap = (shells: ReadonlyArray<EnvironmentThreadShell>) =>
  new Map(
    shells.map((shell) => [
      threadKey({ environmentId: shell.environmentId, threadId: shell.id }),
      shell,
    ]),
  );

const linkedKeys = (shell: EnvironmentThreadShell): ReadonlyArray<string> =>
  (shell.pullRequests ?? []).flatMap((link) =>
    link.source === "stack-dismissed" ? [] : [pullRequestKey(link)],
  );

/** The threads at work on each pull request. Pass every thread, also those Home doesn't list. */
export function threadsAtWork(
  allThreads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyMap<string, ReadonlyArray<EnvironmentThreadShell>> {
  const byKey = new Map<string, EnvironmentThreadShell[]>();
  for (const shell of allThreads) {
    // A guest's message can wait beside a run, which goes on.
    if (shell.archivedAt != null || shell.deletedAt != null || !isThreadRunWorking(shell)) continue;
    for (const key of linkedKeys(shell)) byKey.set(key, [...(byKey.get(key) ?? []), shell]);
  }
  return byKey;
}

export function derivePullRequestRows(input: {
  readonly items: ReadonlyArray<OpenPullRequestItem>;
  /** The threads Home lists. */
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly allThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly launched: Readonly<Record<string, LaunchedThread>>;
}): PullRequestRow[] {
  const listed = shellMap(input.threads);
  const all = shellMap(input.allThreads);
  const atWork = threadsAtWork(input.allThreads);
  const isListed = (shell: EnvironmentThreadShell) =>
    listed.has(threadKey({ environmentId: shell.environmentId, threadId: shell.id }));
  return input.items.map((item) => {
    const launch = launchedOn(item.key, input.launched[item.key], all);
    const busy = atWork.get(item.key) ?? [];
    const worker = busy.find(isListed) ?? busy[0];
    const known = launch?.thread ?? item.threads[0];
    const thread =
      worker !== undefined && launch?.working !== true
        ? {
            environmentId: worker.environmentId,
            threadId: worker.id,
            title: isListed(worker) ? worker.title : "Another thread",
            hidden: !isListed(worker),
          }
        : known === undefined
          ? null
          : { ...known, hidden: false };
    const key = thread === null ? "" : threadKey(thread);
    return {
      item,
      thread,
      shell: listed.get(key) ?? all.get(key) ?? null,
      working: launch?.working === true || worker !== undefined,
      otherThreads: item.threads.filter((other) => threadKey(other) !== key).length,
    };
  });
}

/** The pull request's own link speaks for the thread once the list shows it, and its run. */
const hasArrived = (shell: EnvironmentThreadShell, key: string) =>
  shell.latestRun != null && linkedKeys(shell).includes(key);

function launchedOn(
  key: string,
  launch: LaunchedThread | undefined,
  shells: ReadonlyMap<string, EnvironmentThreadShell>,
) {
  if (launch === undefined) return null;
  const { environmentId, threadId, title } = launch;
  const thread = { environmentId, threadId, title };
  const shell = shells.get(threadKey(launch));
  if (shell === undefined) return launch.seen ? null : { thread, working: true };
  if (hasArrived(shell, key)) return null;
  return { thread, working: shell.latestRun == null || isThreadRunWorking(shell) };
}

/** `launched` after the thread list changed, or the same object when nothing did. */
export function stillLaunched(
  launched: Readonly<Record<string, LaunchedThread>>,
  allThreads: ReadonlyArray<EnvironmentThreadShell>,
): Readonly<Record<string, LaunchedThread>> {
  const entries = Object.entries(launched);
  if (entries.length === 0) return launched;
  const shells = shellMap(allThreads);
  const next = entries.flatMap(([key, launch]) => {
    const shell = shells.get(threadKey(launch));
    if (shell === undefined ? launch.seen : hasArrived(shell, key)) return [];
    return [
      [key, launch.seen || shell === undefined ? launch : { ...launch, seen: true }] as const,
    ];
  });
  const same =
    next.length === entries.length && next.every(([key, launch]) => launched[key] === launch);
  return same ? launched : Object.fromEntries(next);
}

function pullRequestGroupOf(row: Pick<PullRequestRow, "item" | "working">) {
  const { attention, isDraft } = row.item;
  if (attention === "unknown") return "unknown";
  if (!isDraft && isPullRequestProblem(attention) && !row.working) return "needs";
  if (!isDraft && (attention === "approved" || attention === "ready")) return "merge";
  return "progress";
}

/** Where each row stood when selecting began. */
export type HeldPlaces = ReadonlyArray<{
  readonly key: string;
  readonly group: PullRequestGroupId;
}>;

export interface PullRequestGroupRows {
  readonly id: PullRequestGroupId;
  readonly rows: ReadonlyArray<PullRequestRow>;
}

// A held selection can keep a failing pull request in its old group.
export function readyToMerge(groups: readonly PullRequestGroupRows[]) {
  return groups
    .flatMap((group) => group.rows)
    .filter((row) => !row.working && pullRequestGroupOf(row) === "merge")
    .map((row) => row.item);
}

/** The groups that have rows, in page order. Held rows keep their place while some are selected. */
export function groupPullRequestRows(
  rows: ReadonlyArray<PullRequestRow>,
  held: HeldPlaces | null,
): PullRequestGroupRows[] {
  const place = new Map(held?.map(({ key, group }, index) => [key, { group, index }]));
  const placed = rows.map((row, index) => {
    const kept = place.get(row.item.key);
    return {
      row,
      group: kept?.group ?? pullRequestGroupOf(row),
      index: kept?.index ?? place.size + index,
    };
  });
  placed.sort((a, b) => a.index - b.index);
  return GROUP_ORDER.flatMap((id) => {
    const inGroup = placed.filter((entry) => entry.group === id).map((entry) => entry.row);
    return inGroup.length === 0 ? [] : [{ id, rows: inGroup }];
  });
}

export const placesOf = (groups: ReadonlyArray<PullRequestGroupRows>): HeldPlaces =>
  groups.flatMap(({ id, rows }) => rows.map((row) => ({ key: row.item.key, group: id })));

/** Selects or clears one row, or everything between it and the last one. `order` is what can be selected, as listed. */
export function toggleSelected(input: {
  readonly selected: ReadonlyArray<string>;
  readonly order: ReadonlyArray<string>;
  readonly key: string;
  readonly last: string | null;
  readonly range: boolean;
}): ReadonlyArray<string> {
  const { selected, order, key } = input;
  const to = order.indexOf(key);
  if (to < 0) return selected;
  const from = input.range && input.last !== null ? order.indexOf(input.last) : -1;
  const changed = from < 0 ? [key] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
  return setSelected(selected, changed, !selected.includes(key));
}

export function setSelected(
  selected: ReadonlyArray<string>,
  keys: ReadonlyArray<string>,
  on: boolean,
): ReadonlyArray<string> {
  const rest = selected.filter((key) => !keys.includes(key));
  return on ? [...rest, ...keys] : rest;
}

export const pullRequestRef = (item: Pick<OpenPullRequestItem, "repository" | "number">) =>
  `${item.repository.split("/").pop()}#${item.number}`;

/** The same name from a key, for a pull request that is no longer listed. */
export const pullRequestRefOfKey = (key: string) => key.slice(key.lastIndexOf("/") + 1);
