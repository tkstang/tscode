import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import type {
  EnvironmentProject,
  EnvironmentThreadShell as Thread,
} from "@t3tools/client-runtime/state/models";
import {
  buildProjectGroups,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import {
  describeSidebarFilterRows,
  resolveSpacelessFilteredKeys,
} from "./automationThreads.logic.ts";
import type { CaptainTeam } from "./captainTeams.logic.ts";
import { isCaptain, resolveCaptains } from "./captains.logic.ts";
import type { MobileSpaceList } from "@t3tools/client-runtime/state/mobile-space-rows";
import { sidebarProjectNamesOf } from "./projectNames.ts";
import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  DEFAULT_SIDEBAR_SPACES_STATE,
  appendEverySpaceRows,
  compileHiddenFilters,
  resolveSpaceMemberships,
  type SpaceRow,
} from "./sidebarSpaces.logic.ts";
import type { SpaceSnapshot } from "./snapshot.ts";

export const PhoneFilters = Schema.Struct({
  selected: Schema.String,
  showHiddenProjects: Schema.Boolean,
  showHiddenThreads: Schema.Boolean,
  showAutomations: Schema.Boolean,
  everySpace: Schema.Boolean,
  // Optional, or filters saved before it existed would be dropped, and the chosen Space with them.
  workingEverySpace: Schema.optionalKey(Schema.Boolean),
  blocked: Schema.Literals(["off", "selected", "all"]),
});
export type PhoneFilters = typeof PhoneFilters.Type;
export const isPhoneFilters = Schema.is(PhoneFilters);
export const defaultFilters: PhoneFilters = {
  selected: ALL_SPACE_ID,
  showHiddenProjects: false,
  showHiddenThreads: false,
  showAutomations: false,
  everySpace: true,
  workingEverySpace: false,
  blocked: "selected",
};
const keyOf = (row: Thread) => row.environmentId + ":" + row.id;
const projectKey = (row: SpaceRow) => row.environmentId + ":" + row.projectId;

export function spaceIndex(
  snapshot: SpaceSnapshot | null,
  projects: readonly EnvironmentProject[],
) {
  const state = snapshot ?? DEFAULT_SIDEBAR_SPACES_STATE;
  const groups = snapshot
    ? pickableProjectGroups(
        buildProjectGroups({
          projects,
          groupScratchProjects: true,
          settings: {
            sidebarProjectGroupingMode: snapshot.projectGrouping,
            sidebarProjectGroupingOverrides: snapshot.projectGroupingOverrides,
          },
        }),
      ).map((group) => ({
        projectKey: group.key,
        displayName: group.label,
        memberProjectRefs: group.memberProjectRefs,
      }))
    : [];
  const byProject = new Map(
    groups.flatMap((group) =>
      group.memberProjectRefs.map((ref) => [projectKey(ref), group] as const),
    ),
  );
  const memberships = resolveSpaceMemberships(state.spaces, groups);
  return {
    spaces: state.spaces,
    memberships,
    projectOf: (ref: ScopedProjectRef) => byProject.get(projectKey(ref)),
    automationsEnabled: state.automationsSpaceEnabled,
    projectNamesOf: sidebarProjectNamesOf(groups, projects),
    classify: compileHiddenFilters(state).classify,
  };
}

export function scopeInbox(input: {
  readonly index: ReturnType<typeof spaceIndex>;
  readonly awaitingSnapshot?: boolean;
  readonly threads: readonly Thread[];
  readonly filters: PhoneFilters;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: readonly ScopedProjectRef[] | null;
  readonly automationKeys: ReadonlySet<string>;
  readonly teams?: readonly CaptainTeam[] | undefined;
  readonly superpinned?: readonly string[];
}) {
  const { index, filters, environmentId, projectRefs } = input;
  const threads = input.threads.filter(
    (t) => t.archivedAt === null && (environmentId === null || t.environmentId === environmentId),
  );
  const rows = describeSidebarFilterRows(threads, {
    ...index,
    automationKeys: input.automationKeys,
    superpins: new Set(input.superpinned),
  });
  const automations = new Set(rows.filter((r) => r.automation).map((r) => r.key));
  const onlyAutomations = filters.selected === AUTOMATIONS_SPACE_ID && index.automationsEnabled;
  const ordinal = index.spaces.findIndex((s) => s.id === filters.selected);
  const unresolved =
    input.awaitingSnapshot === true &&
    filters.selected !== ALL_SPACE_ID &&
    !onlyAutomations &&
    ordinal < 0;
  const includes = unresolved ? () => false : index.memberships[ordinal];
  const selected = onlyAutomations
    ? AUTOMATIONS_SPACE_ID
    : unresolved
      ? filters.selected
      : (index.spaces[ordinal]?.id ?? ALL_SPACE_ID);
  const projects = projectRefs && new Set(projectRefs.map(projectKey));
  const scoped = selected !== ALL_SPACE_ID;
  const inProject = (row: SpaceRow) => !projects || projects.has(projectKey(row));
  const matches = (row: Thread) =>
    inProject(row) && (onlyAutomations ? automations.has(keyOf(row)) : !includes || includes(row));
  const inSpace = new Set<string>();
  const eligible = new Set<string>();
  const statedOnly = new Set<string>();
  const later = new Set<string>();
  const refs = new Map<string, ScopedProjectRef>();
  for (const thread of threads) {
    const held = matches(thread);
    if (held) {
      inSpace.add(keyOf(thread));
      refs.set(projectKey(thread), {
        environmentId: thread.environmentId,
        projectId: thread.projectId,
      });
    }
    if (filters.blocked === "off") continue;
    const priority = (scoped && held) || isCaptain(keyOf(thread), thread.title, input.teams);
    if (priority) eligible.add(keyOf(thread));
    else if (filters.blocked === "all") later.add(keyOf(thread));
    else if (!scoped) {
      later.add(keyOf(thread));
      statedOnly.add(keyOf(thread));
    }
  }
  for (const key of later) eligible.add(key);
  // A selected Space with no resolved projects must never become the unrestricted All scope.
  const searchRefs = scoped ? [...refs.values()] : projectRefs;
  return {
    index,
    teams: input.teams,
    selected,
    scoped,
    unresolved,
    onlyAutomations,
    filters,
    /** Whose replies to read, in this order. */
    eligible,
    /** Of those, the ones that count only when the reply says what it needs, not on a guess. */
    statedOnly,
    inSpace,
    rows,
    automations,
    searchRefs,
    environmentId,
    inProject,
    includes,
  };
}

/** Questions and approvals before Blocked marks, which are only read from a reply's wording. */
const requestsFirst = (rows: readonly Thread[]) => [
  ...rows.filter((row) => !row.replyAsks),
  ...rows.filter((row) => row.replyAsks),
];

export function buildInbox(
  scope: ReturnType<typeof scopeInbox>,
  threads: readonly Thread[],
  now: string,
) {
  const { index, onlyAutomations, filters, environmentId, inSpace, automations, includes } = scope;
  const all = partitionThreadList({
    threads,
    environmentId,
    now,
    needsInputEnabled: true,
    sortSettled: (rows) => rows,
  });
  const waiting = all.needsInputThreads;
  const waitingKeys = new Set(waiting.map(keyOf));
  // A prose-only request becomes visible after the asynchronous reply check.
  const hidden = resolveSpacelessFilteredKeys(
    scope.rows.map((row) => (waitingKeys.has(row.key) ? { ...row, needsUser: true } : row)),
    filters,
  );
  const visibleKeys = new Set([...inSpace].filter((key) => onlyAutomations || !hidden.has(key)));
  const listed = waiting.filter((thread) => visibleKeys.has(keyOf(thread)));
  const hasElsewhere = !onlyAutomations && scope.scoped;
  const queue = appendEverySpaceRows({
    listed,
    everySpace: filters.everySpace && hasElsewhere ? waiting.filter(scope.inProject) : [],
    shownKeys: visibleKeys,
    filteredKeys: hidden,
    keyOf,
    memberships: index.memberships,
  });
  const captains = resolveCaptains({
    teams: scope.teams,
    listed: all.visibleThreads.filter((t) => t.settledOverride !== "settled"),
    waiting,
    filteredKeys: hidden,
    keyOf,
  });
  // An open question is a request, not a guess (tkstang/needs-you-panel).
  const requests = waiting.filter((t) => !t.replyAsks || t.openQuestions !== undefined);
  const counts = new Map(
    index.spaces.map((space, i) => [space.id, requests.filter(index.memberships[i]!).length]),
  );
  counts.set(ALL_SPACE_ID, requests.length);
  counts.set(AUTOMATIONS_SPACE_ID, requests.filter((t) => automations.has(keyOf(t))).length);
  const list: MobileSpaceList = {
    visibleKeys,
    waiting: [...requestsFirst(listed), ...requestsFirst(queue.rows.slice(listed.length))],
    elsewhereKeys: queue.elsewhereKeys,
    scoped: scope.scoped,
    ...(filters.workingEverySpace && hasElsewhere && !scope.unresolved
      ? {
          workingElsewhere: {
            includes: (thread: Thread) =>
              scope.inProject(thread) &&
              !visibleKeys.has(keyOf(thread)) &&
              !hidden.has(keyOf(thread)),
            memberships: index.memberships,
          },
        }
      : {}),
    includePending(task) {
      const row = { ...task, ...(task.message ? { threadId: task.message.threadId } : {}) };
      if (!scope.inProject(row) || (includes && !includes(row))) return false;
      // As on the Mac, hiding a thread must not hide unsent work.
      if (!onlyAutomations) return true;
      const match = index.classify({
        key: row.threadId ? row.environmentId + ":" + row.threadId : row.key,
        title: row.title,
        projectKey: projectKey(row),
        projectNames: index.projectNamesOf(row),
      });
      return match.automation;
    },
  };
  // For the Inbox, when asked. A guess it leaves out isn't marked, so it is here by the usual filters.
  // The list itself takes out those that work, which it follows for a moment after they stop.
  const idle = [...all.pinnedThreads, ...all.activeThreads].filter((thread) =>
    visibleKeys.has(keyOf(thread)),
  );
  return { list, captains, counts, waitingKeys, idle };
}
