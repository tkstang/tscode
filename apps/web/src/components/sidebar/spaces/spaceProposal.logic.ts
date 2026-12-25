/**
 * Custom (tkstang/space-proposals): Space changes an agent proposes in a chat message, as a
 * ```t3-spaces block. They are edits, not whole Spaces, so an old proposal can't undo newer changes.
 */
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { SidebarSpace } from "./sidebarSpaces.logic";
import { makeSpaceId } from "./sidebarSpaces.logic";
import {
  orderSpaces,
  settleTakes,
  takeGroups,
  withoutSpace,
  withSpaceColors,
  type TakenGroup,
} from "./spaceDots.logic";

export const SPACE_PROPOSAL_LANGUAGE = "t3-spaces";

const key = Schema.NonEmptyString.check(Schema.isTrimmed());
/** `${environmentId}:${id}`, as the agent tools list projects and threads. */
const refs = Schema.optionalKey(
  Schema.Array(key.check(Schema.isPattern(/^[^:]+:.+$/s))).check(Schema.isMaxLength(100)),
);
const Members = {
  projects: refs,
  groups: Schema.optionalKey(Schema.Array(key).check(Schema.isMaxLength(100))),
  threads: refs,
};
const Proposal = Schema.Struct({
  version: Schema.Literal(1),
  changes: Schema.Array(
    Schema.Union([
      Schema.Struct({
        do: Schema.Literal("create"),
        name: key,
        temporary: Schema.optionalKey(Schema.Boolean),
        emoji: Schema.optionalKey(key.check(Schema.isMaxLength(16))),
        ...Members,
      }),
      Schema.Struct({
        do: Schema.Literal("edit"),
        space: key,
        name: Schema.optionalKey(key),
        add: Schema.optionalKey(Schema.Struct(Members)),
        remove: Schema.optionalKey(Schema.Struct(Members)),
      }),
      Schema.Struct({ do: Schema.Literal("delete"), space: key }),
    ]),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(30)),
});
export type SpaceProposal = typeof Proposal.Type;
type SpaceChange = SpaceProposal["changes"][number];
type MemberRefs = Pick<Extract<SpaceChange, { do: "create" }>, "projects" | "groups" | "threads">;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Proposal), {
  onExcessProperty: "error",
});

export const parseSpaceProposal = (code: string) => Option.getOrNull(decode(code));

/** What this app has loaded. A proposal naming anything else can't be shown, so it isn't applied. */
export interface ProposalSources {
  /** By `${environmentId}:${projectId}`. */
  readonly projects: ReadonlyMap<string, { readonly key: string; readonly name: string }>;
  readonly groups: ReadonlyMap<string, { readonly name: string; readonly projectRefs: string[] }>;
  /** Titles by thread id: a thread keeps its place when it changes machine. */
  readonly threads: ReadonlyMap<string, string>;
}

export interface ProposalRow {
  /** Identity after resolving: two machines' copies of a project are one. */
  readonly member: string;
  readonly sign: "+" | "−";
  readonly kind: "Project" | "Group" | "Thread";
  readonly name: string;
}
export interface ProposalCard {
  readonly title: string;
  readonly note: string;
  readonly rows: readonly ProposalRow[];
}
export interface ProposalPlan {
  readonly cards: readonly ProposalCard[];
  /** Why it can't be applied as it stands; null when it can. */
  readonly problem: string | null;
  readonly spaces: ReadonlyArray<SidebarSpace>;
}

const threadIdOf = (ref: string) => ref.slice(ref.indexOf(":") + 1);

export function planSpaceProposal(
  proposal: SpaceProposal,
  current: ReadonlyArray<SidebarSpace>,
  sources: ProposalSources,
  /** Makes the ids of new temporary Spaces, which an older build can't make from a name. */
  seed: string,
): ProposalPlan {
  let spaces = current;
  let problem: string | null = null;
  const fail = (reason: string) => {
    problem ??= reason;
  };
  // One change per name, so the box can't list steps that cancel or reverse each other.
  const named = new Set<string>();
  const claim = (name: string) => {
    if (named.has(name))
      fail(`“${name}” is in more than one change. Ask for one change per Space.`);
    named.add(name);
  };

  // A later new Space would take the group back out of the one whose card lists it.
  const taken = new Set<string>();
  const addedToPermanent = new Set<string>();

  const resolve = (members: MemberRefs | undefined, sign: ProposalRow["sign"]) => {
    const rows: ProposalRow[] = [];
    const missing = (kind: ProposalRow["kind"], ref: string) => {
      rows.push({ member: `missing ${ref}`, sign, kind, name: `Not loaded · ${ref}` });
      fail(`A ${kind.toLowerCase()} isn't loaded here. Connect its machine and try again.`);
    };
    const seen = new Set<string>();
    /** Repeats would list twice, and a repeated thread or take stops publishing to the phone. */
    const repeated = (entry: string) => seen.size === seen.add(entry).size;
    const projectKeys = (members?.projects ?? []).flatMap((ref) => {
      const project = sources.projects.get(ref);
      if (!project) {
        missing("Project", ref);
        return [];
      }
      if (repeated(`project ${project.key}`)) return [];
      rows.push({ member: `project ${project.key}`, sign, kind: "Project", name: project.name });
      return [project.key];
    });
    const groups = (members?.groups ?? []).flatMap((groupId): TakenGroup[] => {
      const group = sources.groups.get(groupId);
      if (!group) {
        missing("Group", groupId);
        return [];
      }
      if (repeated(`group ${groupId}`)) return [];
      rows.push({ member: `group ${groupId}`, sign, kind: "Group", name: group.name });
      return [{ groupId, projectRefs: group.projectRefs }];
    });
    const threadKeys = (members?.threads ?? []).flatMap((ref) => {
      const title = sources.threads.get(threadIdOf(ref));
      if (title === undefined) {
        missing("Thread", ref);
        return [];
      }
      if (repeated(`thread ${threadIdOf(ref)}`)) return [];
      rows.push({ member: `thread ${threadIdOf(ref)}`, sign, kind: "Thread", name: title });
      return [ref];
    });
    return { rows, projectKeys, groups, threadKeys };
  };

  /** By name, as the user reads it. Null, with the reason kept, when it isn't one editable Space. */
  const find = (wanted: string) => {
    claim(wanted);
    const matches = spaces.filter((space) => space.name === wanted);
    if (matches.length === 1 && !matches[0]!.rest) return matches[0]!;
    fail(
      matches.length > 1
        ? `More than one Space is called “${wanted}”.`
        : matches.length === 1
          ? `“${wanted}” lists everything else, so its contents can't be changed.`
          : `There is no Space called “${wanted}”.`,
    );
    return null;
  };

  const cards = proposal.changes.map((change, index): ProposalCard => {
    if (change.do === "create") {
      const { rows, projectKeys, groups, threadKeys } = resolve(change, "+");
      const temporary = change.temporary === true;
      claim(change.name);
      if (spaces.some((space) => space.name === change.name)) {
        fail(`There is already a Space called “${change.name}”.`);
      }
      const id = temporary
        ? `temporary:${seed}-${index}`
        : makeSpaceId(change.name, [...current, ...spaces]);
      const space: SidebarSpace = {
        id,
        name: change.name,
        projectKeys,
        ...(groups.length > 0 ? { groupIds: groups.map((group) => group.groupId) } : {}),
        ...(threadKeys.length > 0 ? { threadKeys } : {}),
        ...(change.emoji ? { icon: { kind: "emoji" as const, emoji: change.emoji } } : {}),
        ...(temporary ? { temporary } : {}),
      };
      spaces = withSpaceColors(orderSpaces([...spaces, space]));
      // Temporary shows, permanent takes (dec_7hct5vpd4a5y).
      if (!temporary) {
        spaces = takeGroups(spaces, id, groups);
        for (const { groupId } of groups) {
          if (taken.has(groupId))
            fail("Two new Spaces would take the same group. Make one temporary.");
          taken.add(groupId);
        }
      }
      return {
        title: change.name,
        note: temporary
          ? "New temporary Space"
          : groups.length > 0
            ? "New Space. Its groups leave your other permanent Spaces."
            : "New Space",
        rows,
      };
    }

    const space = find(change.space);
    if (change.do === "delete") {
      if (space) spaces = withoutSpace(spaces, space.id);
      return {
        title: space?.name ?? change.space,
        note: "Removed. Its projects, groups and threads stay.",
        rows: [],
      };
    }

    const added = resolve(change.add, "+");
    const removed = resolve(change.remove, "−");
    if (added.rows.some((row) => removed.rows.some((other) => row.member === other.member))) {
      fail("The same thing is both added and taken out.");
    }
    const renamed = change.name !== undefined && change.name !== space?.name;
    if (renamed) claim(change.name);
    if (renamed && spaces.some((other) => other.name === change.name)) {
      fail(`There is already a Space called “${change.name}”.`);
    }
    if (space) {
      if (!space.temporary) {
        for (const { groupId } of added.groups) addedToPermanent.add(groupId);
      }
      const groupIds = edited(
        space.groupIds,
        added.groups.map((group) => group.groupId),
        removed.groups.map((group) => group.groupId),
      );
      const goneThreads = new Set(removed.threadKeys.map(threadIdOf));
      const listedThreads = new Set((space.threadKeys ?? []).map(threadIdOf));
      if (
        removed.projectKeys.some((entry) => !space.projectKeys.includes(entry)) ||
        removed.groups.some((group) => !space.groupIds?.includes(group.groupId)) ||
        [...goneThreads].some((id) => !listedThreads.has(id))
      ) {
        fail(`“${space.name}” doesn't list everything this would take out.`);
      }
      const threadKeys = [
        ...(space.threadKeys ?? []),
        ...added.threadKeys.filter((ref) => !listedThreads.has(threadIdOf(ref))),
      ].filter((ref) => !goneThreads.has(threadIdOf(ref)));
      const { groupIds: _groupIds, threadKeys: _threadKeys, ...rest } = space;
      const next: SidebarSpace = {
        ...rest,
        name: change.name ?? space.name,
        projectKeys: edited(space.projectKeys, added.projectKeys, removed.projectKeys),
        ...(groupIds.length > 0 ? { groupIds } : {}),
        ...(threadKeys.length > 0 ? { threadKeys } : {}),
      };
      spaces = settleTakes(spaces.map((other) => (other === space ? next : other)));
    }
    return {
      title: space?.name ?? change.space,
      note: renamed ? `Renamed to ${change.name}` : "Changed",
      rows: [...added.rows, ...removed.rows],
    };
  });

  if ([...taken].some((id) => addedToPermanent.has(id))) {
    fail("A new Space would take a group another change adds. Make the new Space temporary.");
  }
  return { cards, problem, spaces: problem === null ? spaces : current };
}

function edited(
  keys: readonly string[] | undefined,
  add: readonly string[],
  remove: readonly string[],
): string[] {
  const gone = new Set(remove);
  return [...new Set([...(keys ?? []), ...add])].filter((entry) => !gone.has(entry));
}
