// Custom (tkstang/home-snooze): what the Snooze view shows, on the Mac and the phone: every Space with
// its groups and threads, what is quiet in each and when the first of it ends. See the maintainer page
// snooze-all.md.
import type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

import { snoozeNeeds } from "./bulkSnooze.ts";
import { liveGroupLinks } from "./groupLinks.ts";
import { recentActivityAt } from "./listOrder.ts";
import type { Holds, NeedChoices } from "./needHolds.ts";
import type { QuestionGroups } from "./openQuestions.logic.ts";
import { resolveSpaceMemberships, type SidebarSpace } from "./sidebarSpaces.logic.ts";
import type { SnoozeScope, SnoozeScopeSources } from "./snoozeScope.ts";

/** How much of a row is quiet, in requests or in threads that sleep. */
export interface SnoozeState {
  /** Members with a request, or that can sleep. Distinct threads, also when one is listed twice. */
  readonly total: number;
  readonly quiet: number;
  /** The earliest end among the quiet ones, in Unix milliseconds. */
  readonly until: number | null;
  /** What keeps a thread quiet, or a Space by its own snooze. Null for a group, which has no snooze of its own. */
  readonly by: "own" | "space" | "thread" | null;
}

export interface SnoozeNode {
  /** Unique by place, since a thread can be in two Spaces. */
  readonly key: string;
  /** Loose is the last row, for threads in no permanent Space. */
  readonly kind: "space" | "loose" | "group" | "subgroup" | "thread";
  readonly name: string;
  /** What an action on this row takes. Null for the loose row. */
  readonly scope: SnoozeScope | null;
  /** The thread itself, as environment:id. Null for every other row. */
  readonly threadKey: string | null;
  /** What a thread asks, whether or not it is quiet. */
  readonly waits: "approval" | "request" | null;
  readonly needs: SnoozeState;
  /** Null for a Space, whose threads can't sleep as one. */
  readonly threads: SnoozeState | null;
  /** The IDs of a thread's other permanent Spaces, where a quiet Space can still leave it visible. */
  readonly alsoIn: readonly string[];
  /** Members of a group that an action takes too although this Space doesn't list them. */
  readonly outside: number;
  /** Members that the filters hide. They count above but aren't named. */
  readonly hidden: number;
  readonly children: readonly SnoozeNode[];
}

export interface SnoozeViewInput {
  readonly now: number;
  /** Every loaded thread with what it asks, whatever a snooze holds of it. */
  readonly threads: readonly Thread[];
  readonly spaces: readonly SidebarSpace[];
  readonly projectGroups: ReturnType<SnoozeScopeSources["projectGroups"]>;
  readonly groupLinks: GroupLinks;
  /** As in the bulk scope, including manual nesting and known launch links. */
  readonly parentOf: (key: string) => string | null | undefined;
  readonly choices: NeedChoices;
  /** What the snoozed Spaces hold, seen from outside them. */
  readonly outside: Holds;
  readonly allQuestions: QuestionGroups["allByThread"];
  readonly rolledNeeds: (thread: Thread) => readonly string[] | undefined;
  readonly isHidden: (thread: Thread) => boolean;
}

export type BuildSnoozeView = (input: SnoozeViewInput) => readonly SnoozeNode[];

const keyOf = (t: Thread) => t.environmentId + ":" + t.id;

function one(total: boolean, until: number | null, by: SnoozeState["by"]): SnoozeState {
  return {
    total: Number(total),
    quiet: Number(until !== null),
    until,
    by: until === null ? null : by,
  };
}

function member(input: SnoozeViewInput, thread: Thread, now: string, spaces: string[]) {
  const key = keyOf(thread);
  const { ids, fresh, questions, open, remembered } = snoozeNeeds(
    thread,
    input.rolledNeeds(thread),
    input.choices,
    input.allQuestions,
  );
  const asks = ids.length + questions.length > 0;
  const settled = thread.settledOverride === "settled";
  const asleep = effectiveSnoozed(thread, { now }) ? Date.parse(thread.snoozedUntil!) : null;
  if (settled && !asks && asleep === null) return;
  let needs = one(asks, asks ? asleep : null, "thread");
  // Each kind of hold can cover the whole thread. It stays quiet until the last one lets go.
  if (asks && input.outside?.space?.(thread)) {
    const firstSpace = Math.min(...spaces.map((id) => input.choices.active.get(id)!));
    if (firstSpace > (needs.until ?? 0)) needs = one(true, firstSpace, "space");
  }
  if (asks && !fresh.length && !open.length) {
    const firstRequest = Math.min(
      ...ids.map((id) => remembered!.holds[id]!),
      ...questions.map((q) => Date.parse(q.snoozedUntil!)),
    );
    if (firstRequest > (needs.until ?? 0)) needs = one(true, firstRequest, "own");
  }
  const waits: SnoozeNode["waits"] = !asks
    ? null
    : thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval"
      ? "approval"
      : "request";
  return {
    key,
    name: thread.title,
    spaces,
    waits,
    needs,
    threads: one(!settled || asleep !== null, asleep, "own"),
    hidden: input.isHidden(thread),
    rank: asks && !needs.quiet ? 0 : asleep !== null || needs.quiet ? 1 : 2,
    recent: recentActivityAt(thread),
  };
}

type Member = NonNullable<ReturnType<typeof member>>;

function totals(members: Iterable<Member>, column: "needs" | "threads"): SnoozeState {
  let total = 0;
  let quiet = 0;
  let until = Infinity;
  for (const member of members) {
    const state = member[column];
    total += state.total;
    quiet += state.quiet;
    until = Math.min(until, state.until ?? Infinity);
  }
  return { total, quiet, until: quiet ? until : null, by: null };
}

// A group's action follows children even past a settled parent and outside the Space showing it.
function groupsOf(threads: Iterable<Thread>, input: SnoozeViewInput) {
  const children = new Map<string, string[]>();
  const groups = new Map<string, { name: string; keys: Set<string> }>();
  for (const thread of threads) {
    const key = keyOf(thread);
    const parent = input.parentOf(key);
    if (parent) {
      const list = children.get(parent) ?? [];
      list.push(key);
      children.set(parent, list);
    }
    if (!thread.group) continue;
    const { id, name } = thread.group;
    const group = groups.get(id) ?? { name, keys: new Set<string>() };
    group.keys.add(key);
    groups.set(id, group);
  }
  const links = liveGroupLinks(input.groupLinks, new Set(groups.keys()));
  const byThread = new Map<string, Set<string>>();
  for (const [id, { keys }] of groups) {
    for (const key of keys) {
      for (const child of children.get(key) ?? []) keys.add(child);
      const ids = byThread.get(key) ?? new Set<string>();
      ids.add(id);
      byThread.set(key, ids);
    }
  }
  // A thread under a subgroup and its outer group needs just the more specific place.
  for (const ids of byThread.values()) for (const id of ids) if (links[id]) ids.delete(links[id]!);
  return { groups, links, byThread };
}

function summarize(members: Set<Member>) {
  return {
    size: members.size,
    needs: totals(members, "needs"),
    threads: totals(members, "threads"),
    hidden: [...members].filter((row) => row.hidden).length,
  };
}

interface Section {
  members: Set<Member>;
  direct: Member[];
  groups: Map<string, Section>;
}

function section(): Section {
  return { members: new Set(), direct: [], groups: new Map() };
}

export const buildSnoozeView: BuildSnoozeView = (input) => {
  const now = DateTime.formatIso(DateTime.makeUnsafe(input.now));
  const spaces = input.spaces.filter((s) => !s.temporary);
  const includes = resolveSpaceMemberships(spaces, input.projectGroups);
  const loaded = new Map<string, Thread>();
  for (const thread of input.threads)
    if (!thread.archivedAt && !thread.deletedAt) loaded.set(keyOf(thread), thread);
  const { groups, links, byThread } = groupsOf(loaded.values(), input);
  const rows: Member[] = [];
  for (const thread of loaded.values()) {
    if (!isListedThreadLineage(thread.lineage)) continue;
    const inSpaces = spaces.filter((_, i) => includes[i]!(thread)).map((s) => s.id);
    const row = member(input, thread, now, inSpaces);
    if (row) rows.push(row);
  }
  rows.sort((a, b) => a.rank - b.rank || b.recent - a.recent);

  const roots = new Map(spaces.map((s) => [s.id, section()]));
  const loose = section();
  const all = new Map<string, Set<Member>>();
  function add(parent: Section, id: string, row: Member) {
    const group = parent.groups.get(id) ?? section();
    parent.groups.set(id, group);
    group.members.add(row);
    const members = all.get(id) ?? new Set<Member>();
    members.add(row);
    all.set(id, members);
    return group;
  }
  for (const row of rows) {
    const places = row.spaces.length ? row.spaces.map((id) => roots.get(id)!) : [loose];
    const ids = byThread.get(row.key);
    for (const place of places) {
      place.members.add(row);
      if (!ids) {
        place.direct.push(row);
        continue;
      }
      for (const id of ids) {
        const outer = links[id];
        const parent = outer ? add(place, outer, row) : place;
        add(parent, id, row).direct.push(row);
      }
    }
  }

  const summaries = new Map([...all].map(([id, members]) => [id, summarize(members)]));
  function branch(part: Section, space: SidebarSpace | undefined, id?: string): SnoozeNode {
    const root = space ? "space:" + space.id : "loose";
    const key = id ? JSON.stringify([root, id]) : root;
    const { needs, threads, size, hidden } = id ? summaries.get(id)! : summarize(part.members);
    const own = !id && space ? input.choices.active.get(space.id) : undefined;
    const children = [...part.groups].map(([group, nested]) => branch(nested, space, group));
    for (const row of part.direct) {
      if (row.hidden) continue;
      children.push({
        kind: "thread",
        key: JSON.stringify([key, "thread", row.key]),
        name: row.name,
        scope: { kind: "threads", ids: new Set([row.key]) },
        threadKey: row.key,
        waits: row.waits,
        needs: row.needs,
        threads: row.threads,
        alsoIn: row.spaces.filter((s) => s !== space?.id),
        outside: 0,
        hidden: 0,
        children: [],
      });
    }
    return {
      key,
      kind: id ? (links[id] ? "subgroup" : "group") : space ? "space" : "loose",
      name: id ? groups.get(id)!.name : (space?.name ?? "No Space"),
      scope: id
        ? { kind: "groups", ids: new Set([id]) }
        : space
          ? { kind: "space", id: space.id }
          : null,
      threadKey: null,
      waits: null,
      alsoIn: [],
      needs: own === undefined ? needs : { ...needs, by: "own", until: own },
      threads: !id && space ? null : threads,
      outside: size - part.members.size,
      hidden,
      children,
    };
  }
  const result = spaces.map((space) => branch(roots.get(space.id)!, space));
  if (loose.members.size) result.push(branch(loose, undefined));
  return result;
};
