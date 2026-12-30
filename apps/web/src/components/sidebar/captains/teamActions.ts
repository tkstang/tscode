/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/captain-team): putting threads on a captain's team, which the user sees as its
// crew, and taking them off, from the
// row's menu and by a drop, with Undo. See the maintainer page captains-list.md.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import {
  type CaptainTeam,
  type TeamChange,
  teamOfMate,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";

import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { changeTeam, useCaptainTeams } from "~/needsYou/captainTeams";
import { readThreadShell } from "~/state/entities";
import { toastManager } from "../../ui/toast";
import { keyOf } from "../viewThreads";
import { isCaptain, captainName } from "./captains.logic";

type Thread = EnvironmentThreadShell;

const short = (name: string) => (name.length > 40 ? `${name.slice(0, 39)}…` : name);
const titleOf = (key: string) => {
  const ref = parseScopedThreadKey(key);
  return ref && readThreadShell(ref)?.title.trim();
};
const teamName = (captainKey: string) => {
  const title = titleOf(captainKey);
  return title ? `${short(captainName(title))}’s crew` : "the captain’s crew";
};

export const teamDropLabel = (captainKey: string) => `Add to ${teamName(captainKey)}`;

/** Whether this thread can hold others as its team, rather than nest them. */
export const takesMates = (thread: Thread | undefined) => {
  const { available, teams } = useCaptainTeams.getState();
  return available && thread !== undefined && isCaptain(keyOf(thread), thread.title, teams);
};

const isOnTeam = (key: string, captainKey: string) =>
  teamOfMate(useCaptainTeams.getState().teams, key)?.captain === captainKey;

/** Why a thread can't go on this team, if so. */
export function refusesTeam(key: string, captainKey: string) {
  if (isOnTeam(key, captainKey)) return "on-team";
  return isCaptain(key, titleOf(key) ?? undefined, useCaptainTeams.getState().teams)
    ? "captain"
    : null;
}

async function change(changes: readonly TeamChange[]) {
  const taken = await Promise.all(changes.map(changeTeam));
  const failed = taken.filter((ok) => ok !== true).length;
  if (failed > 0) {
    toastManager.add({
      type: "error",
      title: "Couldn’t change the crew",
      description: taken.includes("restore-failed")
        ? "Couldn’t restore the previous captain. Check which crew looks after the other threads."
        : taken.includes("unsupported")
          ? "This version of Switchboard doesn’t understand that change."
          : failed === changes.length
            ? "Switchboard didn’t take it, so the crew is as it was."
            : `Switchboard didn’t take ${failed} of ${changes.length} changes.`,
    });
  }
  return changes.filter((_, at) => taken[at] === true);
}

/** Puts threads back where they were, a first mate as first mate. */
function undoOf(before: readonly CaptainTeam[], key: string): readonly TeamChange[] {
  const team = teamOfMate(before, key);
  return [
    { thread: key, captain: team?.captain ?? null },
    ...(team?.firstMate === key ? [{ captain: team.captain, firstMate: key }] : []),
  ];
}

// Check the whole batch before issuing its first change. Undo must not reclaim a
// thread or a responsibility that has since been assigned elsewhere.
function undoCrew(changes: readonly TeamChange[], movedTo: string | null = null) {
  const { available, teams } = useCaptainTeams.getState();
  const byCaptain = new Map(teams.map((team) => [team.captain, team]));
  const captainChange = changes.find((entry) => "isCaptain" in entry)?.captain;
  const unchanged = changes.every((change) => {
    if ("rest" in change) return !teams.some((team) => team.rest);
    if ("isCaptain" in change) {
      const crew = byCaptain.get(change.captain);
      return (
        !teamOfMate(teams, change.captain) &&
        (change.isCaptain ? !crew : crew && !crew.rest && crew.mates.length === 0)
      );
    }
    if (change.captain && change.captain !== captainChange && !byCaptain.has(change.captain))
      return false;
    if ("firstMate" in change) return !byCaptain.get(change.captain)?.firstMate;
    const now = teamOfMate(teams, change.thread);
    return (
      (now?.captain ?? null) === movedTo &&
      now?.firstMate !== change.thread &&
      (change.thread === captainChange || !byCaptain.has(change.thread))
    );
  });
  if (available && unchanged) void change(changes);
  else
    toastManager.add({
      type: "error",
      title: "Couldn’t undo the crew change",
      description: "The crew has changed since then. Nothing was undone.",
    });
}

function firstMateAction(captain: string, thread: string, promote: boolean) {
  return {
    label: promote ? "Promote to first mate" : "Demote first mate",
    run: async () => {
      const done = await change([{ captain, firstMate: promote ? thread : null }]);
      if (done.length)
        toastManager.add({
          type: "success",
          title: promote ? "Promoted to first mate" : "Demoted first mate",
          description: short(titleOf(thread) || "Thread"),
        });
    },
  };
}

/** Puts threads on a captain's team, or takes them off theirs with null. */
export async function putOnTeam(keys: readonly string[], captainKey: string | null) {
  const { teams: before } = useCaptainTeams.getState();
  const moved = keys.filter((key) =>
    captainKey === null
      ? teamOfMate(before, key) !== undefined
      : refusesTeam(key, captainKey) === null,
  );
  if (moved.length === 0) return;
  const from = new Set(moved.map((key) => teamOfMate(before, key)?.captain));
  const [only] = from;
  const team =
    captainKey !== null
      ? teamName(captainKey)
      : from.size === 1 && only !== undefined
        ? teamName(only)
        : "their crews";
  const done = (await change(moved.map((thread) => ({ thread, captain: captainKey })))).flatMap(
    (taken) => ("thread" in taken ? [taken.thread] : []),
  );
  if (done.length === 0) return;
  const what = done.length === 1 ? short(titleOf(done[0]!) || "Thread") : `${done.length} threads`;
  const toast = toastManager.add({
    type: "success",
    title: captainKey === null ? `Left ${team}` : `Added to ${team}`,
    description: what,
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        undoCrew(
          done.flatMap((key) => undoOf(before, key)),
          captainKey,
        );
      },
    },
  });
}

async function setCaptain(captain: string, make: boolean) {
  const { teams } = useCaptainTeams.getState();
  const team = teams.find((entry) => entry.captain === captain);
  if (make === !!team || !(await change([{ captain, isCaptain: make }])).length) return;
  const previous = teamOfMate(teams, captain);
  const undo: TeamChange[] = team
    ? [
        { captain, isCaptain: true },
        ...team.mates.map((thread) => ({ thread, captain })),
        ...(team.firstMate ? [{ captain, firstMate: team.firstMate }] : []),
        ...(team.rest ? [{ captain, rest: true }] : []),
      ]
    : [{ captain, isCaptain: false }, ...(previous ? undoOf(teams, captain) : [])];
  const toast = toastManager.add({
    type: "success",
    title: make
      ? "Promoted to captain"
      : team && isCaptain(captain, titleOf(captain) ?? undefined)
        ? "Demoted captain. The title still marks a captain."
        : "Demoted captain",
    description: short(titleOf(captain) || "Thread"),
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        undoCrew(undo);
      },
    },
  });
}

type TeamActionId =
  | "team-rest"
  | "team-make-captain"
  | "team-end-captain"
  | `team-add:${string}`
  | "team-add"
  | "team-leave"
  | "team-first"
  | "team-not-first";

/** The row menu's items under Organize, for one thread or a selection. None without teams. */
export function teamActions(
  threads: readonly Thread[],
  captains: readonly Thread[],
  { available, teams } = useCaptainTeams.getState(),
) {
  const keys = threads.map(keyOf);
  const joinable = available ? keys.filter((key) => refusesTeam(key, "") === null) : [];
  const mates = available ? keys.filter((key) => teamOfMate(teams, key)) : [];
  const teamsOf = new Set(mates.map((key) => teamOfMate(teams, key)!.captain));
  const [only] = teamsOf;
  const single = keys.length === 1 && mates.length === 1 ? teamOfMate(teams, mates[0]!) : undefined;
  const isFirst = single?.firstMate === mates[0];
  const role = single && firstMateAction(single.captain, mates[0]!, !isFirst);
  const choices = captains.filter((captain) =>
    joinable.some((key) => !isOnTeam(key, keyOf(captain))),
  );
  const key = available && keys.length === 1 ? keys[0] : undefined;
  const named = teams.find((team) => team.captain === key);
  const captain = key && isCaptain(key, threads[0]!.title, teams);
  const items: ReadonlyArray<ContextMenuItem<TeamActionId>> = [
    ...(key && (named || !captain)
      ? [
          named
            ? { id: "team-end-captain" as const, label: "Demote captain" }
            : { id: "team-make-captain" as const, label: "Promote to captain" },
        ]
      : []),
    ...(captain
      ? [
          {
            id: "team-rest" as const,
            label: "Look after threads without a captain",
            checked: !!named?.rest,
          },
        ]
      : []),
    ...(joinable.length > 0 && choices.length > 0
      ? [
          {
            id: "team-add" as const,
            label: "Add to a captain’s crew",
            children: choices.map((captain) => ({
              id: `team-add:${keyOf(captain)}` as const,
              label: short(captainName(captain.title)),
            })),
          },
        ]
      : []),
    ...(mates.length > 0
      ? [
          {
            id: "team-leave" as const,
            label: `Leave ${teamsOf.size === 1 ? teamName(only!) : "their crews"}`,
          },
        ]
      : []),
    ...(role
      ? [{ id: isFirst ? ("team-not-first" as const) : ("team-first" as const), label: role.label }]
      : []),
  ];
  return {
    items,
    demoteFirstMate: named?.firstMate && firstMateAction(named.captain, named.firstMate, false),
    handle(id: string | null): id is TeamActionId {
      if (key && (id === "team-end-captain" || id === "team-make-captain"))
        void setCaptain(key, id === "team-make-captain");
      else if (key && id === "team-rest") void change([{ captain: key, rest: !named?.rest }]);
      else if (id === "team-leave") void putOnTeam(mates, null);
      else if (id === "team-first" || id === "team-not-first") {
        void role?.run();
      } else if (id?.startsWith("team-add:"))
        void putOnTeam(joinable, id.slice("team-add:".length));
      else return false;
      return true;
    },
  };
}
