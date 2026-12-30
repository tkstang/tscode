// Custom (tkstang/captain-team): captains' teams, read from
// Switchboard for every pane at once. See the maintainer page captains-list.md.
import {
  type CaptainTeam,
  parseCaptainTeams,
  type TeamChange,
  teamChangeBody,
  withTeamChange,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { captainsUrl } from "@tscode/shared/mobile-spaces/openQuestions.logic";
import * as Equal from "effect/Equal";
import { create } from "zustand";

import { readReaderAccess, subscribeReaderAccess } from "../components/home/homeReader";
import { type Access, isAnyWindowVisible, readerRequest } from "./openQuestions";

const POLL_MS = 15_000;
const NO_TEAMS: readonly CaptainTeam[] = [];

interface CaptainTeamsState {
  /** False until this address has listed its teams once. Then nothing here shows any control. */
  readonly available: boolean;
  /** With the user's own changes, also those still on their way. */
  readonly teams: readonly CaptainTeam[];
  /** Since when, in ms, Switchboard has not answered. The teams are from then. */
  readonly staleSince: number | null;
}

const NOTHING: CaptainTeamsState = { available: false, teams: NO_TEAMS, staleSince: null };
export const useCaptainTeams = create<CaptainTeamsState>(() => NOTHING);

let access: Access | null = null;
/** As Switchboard last listed them. */
let listed: readonly CaptainTeam[] | null = null;
let pending: readonly TeamChange[] = [];
let lastAnswerAt = 0;
let lastReadAt = 0;
/** Goes up with each change that ended, since a read from before it lists the old teams. */
let changes = 0;

/** Sets only what differs, so a list that says the same renders nothing. */
function publish(staleSince = useCaptainTeams.getState().staleSince) {
  const state = useCaptainTeams.getState();
  const teams = pending.reduce(withTeamChange, listed ?? NO_TEAMS);
  const next = {
    available: listed !== null,
    teams: Equal.equals(state.teams, teams) ? state.teams : teams,
    staleSince,
  };
  if (!Equal.equals(state, next)) useCaptainTeams.setState(next);
}

function accept(teams: readonly CaptainTeam[]) {
  listed = teams;
  lastAnswerAt = Date.now();
  publish(null);
}

/** The access as saved now. Drops the teams of an address or token that is no longer saved. */
function syncAccess(): Access | null {
  const { endpoint, token } = readReaderAccess();
  const url = captainsUrl(endpoint);
  const current = url === undefined || token === "" ? null : { url, token };
  if (current?.url !== access?.url || current?.token !== access?.token) {
    access = current;
    listed = null;
    pending = [];
    lastReadAt = 0;
    publish(null);
  }
  return access;
}

async function readTeams(own: Access): Promise<void> {
  lastReadAt = Date.now();
  const before = changes;
  let teams: readonly CaptainTeam[] | null = null;
  try {
    const response = await readerRequest(own);
    if (response.ok) teams = parseCaptainTeams(await response.json());
  } catch {
    // The teams keep their time, which says enough.
  }
  if (syncAccess() !== own) return;
  if (changes !== before) return readTeams(own);
  if (teams !== null) accept(teams);
  else if (listed !== null) publish(lastAnswerAt);
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Changes a team at once here, then at Switchboard, one after the other. False when Switchboard
 * didn't take it, which puts the old team back.
 */
export function changeTeam(change: TeamChange): Promise<boolean> {
  const own = syncAccess();
  if (own === null || listed === null) return Promise.resolve(false);
  pending = [...pending, change];
  publish();
  const post = async () => {
    if (syncAccess() !== own) return false;
    let taken = false;
    let answer: readonly CaptainTeam[] | null = null;
    try {
      const response = await readerRequest(own, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(teamChangeBody(change)),
      });
      taken = response.ok;
      if (taken) answer = parseCaptainTeams(await response.json().catch(() => null));
    } catch {
      // Whether it arrived is for the next read to say.
    }
    if (syncAccess() !== own) return taken;
    changes += 1;
    pending = pending.filter((other) => other !== change);
    if (answer !== null) accept(answer);
    else {
      if (taken) listed = withTeamChange(listed ?? NO_TEAMS, change);
      publish();
      if (pending.length === 0) void readTeams(own);
    }
    return taken;
  };
  const done = queue.then(post);
  queue = done;
  return done;
}

/** One reader serves every pane and pop-out of this page. */
export function startCaptainTeamReads(): () => void {
  const tick = () => {
    const own = syncAccess();
    if (own !== null && isAnyWindowVisible() && Date.now() - lastReadAt >= POLL_MS)
      void readTeams(own);
  };
  tick();
  // Late rather than early: a timer that fires a moment too soon would skip a round.
  const timer = setInterval(tick, POLL_MS + 100);
  const stopAccess = subscribeReaderAccess(tick);
  document.addEventListener("visibilitychange", tick);
  return () => {
    clearInterval(timer);
    stopAccess();
    document.removeEventListener("visibilitychange", tick);
  };
}
