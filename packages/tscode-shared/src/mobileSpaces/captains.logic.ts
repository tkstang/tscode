// Custom (tkstang/captains-list): which threads are captains, their order, and what their latest
// reply shows. See fork/features/captains-list.md.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";

import type { CaptainTeam } from "./captainTeams.logic.ts";

const CAPTAIN_TITLE = /^\[capt(?:ain)?\]\s*/i;

/** A title can still name a captain before Switchboard has answered. */
export function isCaptain(
  key: string,
  title: string | undefined,
  teams: readonly CaptainTeam[] = [],
) {
  return CAPTAIN_TITLE.test(title ?? "") || teams.some((team) => team.captain === key);
}

/** The captain's title without its mark; a title that is only the mark stays as it is. */
export function captainName(title: string): string {
  return title.replace(CAPTAIN_TITLE, "") || title;
}

export interface Captains {
  /** Those waiting on the user first, then the latest activity. */
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly needInput: number;
  readonly needApproval: number;
}

/**
 * Captains of every Space. `listed` and `waiting` are the sidebar's own sections across Spaces,
 * so a snoozed question does not count, as it does not in Needs Input.
 */
export function resolveCaptains(input: {
  readonly teams?: readonly CaptainTeam[] | undefined;
  /** Every open thread: not settled, archived or listed under a parent. */
  readonly listed: ReadonlyArray<EnvironmentThreadShell>;
  readonly waiting: ReadonlyArray<EnvironmentThreadShell>;
  /** Rows the Filters leave out of every Space. */
  readonly filteredKeys: ReadonlySet<string>;
  readonly keyOf: (thread: EnvironmentThreadShell) => string;
  // custom: what the tiles count, by captain, so that the hat agrees (tkstang/captains-section)
  readonly attention?: ReadonlyMap<
    string,
    { readonly onlyApprovals: boolean; readonly forFirstMate: boolean }
  >;
}): Captains {
  const captains = input.listed.filter(
    (thread) =>
      isCaptain(input.keyOf(thread), thread.title, input.teams) &&
      !input.filteredKeys.has(input.keyOf(thread)),
  );
  const waitingKeys = new Set(input.waiting.map(input.keyOf));
  const ranked = captains.map((thread) => ({
    thread,
    waiting:
      waitingKeys.has(input.keyOf(thread)) ||
      input.attention?.get(input.keyOf(thread))?.forFirstMate === true,
    at: Date.parse(resolveThreadActivityTimestamp(thread) ?? "") || 0,
  }));
  ranked.sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.at - a.at);
  const waiting = ranked.filter((entry) => entry.waiting);
  const needApproval = waiting.filter(
    ({ thread }) =>
      input.attention?.get(input.keyOf(thread))?.onlyApprovals ??
      resolveThreadListRowStatus(thread) === "approval",
  ).length;
  return {
    threads: ranked.map((entry) => entry.thread),
    needInput: waiting.length - needApproval,
    needApproval,
  };
}
