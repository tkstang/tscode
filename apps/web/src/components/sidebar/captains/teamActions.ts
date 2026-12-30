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
import { CAPTAIN_TITLE, captainName } from "./captains.logic";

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
export const takesMates = (thread: Pick<Thread, "title"> | undefined) =>
  thread !== undefined && CAPTAIN_TITLE.test(thread.title) && useCaptainTeams.getState().available;

const isOnTeam = (key: string, captainKey: string) =>
  teamOfMate(useCaptainTeams.getState().teams, key)?.captain === captainKey;

/** Why a thread can't go on this team, if so. */
export function refusesTeam(key: string, captainKey: string) {
  if (isOnTeam(key, captainKey)) return "on-team";
  const title = titleOf(key);
  const leads = useCaptainTeams.getState().teams.some(({ captain }) => captain === key);
  return leads || (title && CAPTAIN_TITLE.test(title)) ? "captain" : null;
}

async function change(changes: readonly TeamChange[]) {
  const taken = await Promise.all(changes.map(changeTeam));
  const failed = taken.filter((ok) => !ok).length;
  if (failed > 0) {
    toastManager.add({
      type: "error",
      title: "Couldn’t change the crew",
      description:
        failed === changes.length
          ? "Switchboard didn’t take it, so the crew is as it was."
          : `Switchboard didn’t take ${failed} of ${changes.length} changes.`,
    });
  }
  return changes.filter((_, at) => taken[at]);
}

/** Puts threads back where they were, a first mate as first mate. */
function undoOf(before: readonly CaptainTeam[], key: string): readonly TeamChange[] {
  const team = teamOfMate(before, key);
  return [
    { thread: key, captain: team?.captain ?? null },
    ...(team?.firstMate === key ? [{ captain: team.captain, firstMate: key }] : []),
  ];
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
        void change(done.flatMap((key) => undoOf(before, key)));
      },
    },
  });
}

type TeamActionId =
  | `team-add:${string}`
  | "team-add"
  | "team-leave"
  | "team-first"
  | "team-not-first";

/** The row menu's items under Organize, for one thread or a selection. None without teams. */
export function teamActions(threads: readonly Thread[], captains: readonly Thread[]) {
  const { available, teams } = useCaptainTeams.getState();
  const keys = threads.map(keyOf);
  const joinable = available ? keys.filter((key) => refusesTeam(key, "") === null) : [];
  const mates = available ? keys.filter((key) => teamOfMate(teams, key)) : [];
  const teamsOf = new Set(mates.map((key) => teamOfMate(teams, key)!.captain));
  const [only] = teamsOf;
  const single = keys.length === 1 && mates.length === 1 ? teamOfMate(teams, mates[0]!) : undefined;
  const isFirst = single?.firstMate === mates[0];
  const choices = captains.filter((captain) =>
    joinable.some((key) => !isOnTeam(key, keyOf(captain))),
  );
  const items: ReadonlyArray<ContextMenuItem<TeamActionId>> = [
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
    ...(single
      ? [
          isFirst
            ? { id: "team-not-first" as const, label: "No longer first mate" }
            : { id: "team-first" as const, label: "Make first mate" },
        ]
      : []),
  ];
  return {
    items,
    handle(id: string | null): id is TeamActionId {
      if (id === "team-leave") void putOnTeam(mates, null);
      else if (id === "team-first" || id === "team-not-first") {
        if (single)
          void change([
            { captain: single.captain, firstMate: id === "team-first" ? mates[0]! : null },
          ]);
      } else if (id?.startsWith("team-add:"))
        void putOnTeam(joinable, id.slice("team-add:".length));
      else return false;
      return true;
    },
  };
}
