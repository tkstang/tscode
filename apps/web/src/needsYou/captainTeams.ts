// Custom (tkstang/captain-team): captains' teams, read from
// Switchboard for every pane at once. See the maintainer page captains-list.md.
import {
  type CaptainTeam,
  parseCaptainTeams,
  type TeamChange,
  teamChangeBody,
  teamSnapshot,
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

const CACHE = "tkstang:captain-team:last:v1";
/** An unchanged list is saved again this often, for its age. */
const SAVE_MS = 5 * 60_000;
let lastSaveAt = 0;
let access: Access | null | undefined;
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
  const isSame = listed !== null && Equal.equals(listed, teams);
  listed = teams;
  lastAnswerAt = Date.now();
  publish(null);
  if (isSame && lastAnswerAt - lastSaveAt < SAVE_MS) return;
  lastSaveAt = lastAnswerAt;
  try {
    localStorage.setItem(
      CACHE,
      JSON.stringify({ url: access?.url, at: lastAnswerAt, ...teamSnapshot(teams) }),
    );
  } catch {
    // Storage can be full or disabled. The list still works in memory.
  }
}

function restore(url: string | undefined) {
  try {
    const saved: { url?: unknown; at?: unknown } | null = JSON.parse(
      localStorage.getItem(CACHE) ?? "null",
    );
    if (
      url &&
      saved?.url === url &&
      typeof saved.at === "number" &&
      saved.at > 0 &&
      saved.at <= Date.now()
    ) {
      listed = parseCaptainTeams(saved);
      lastAnswerAt = saved.at;
    } else if (saved) localStorage.removeItem(CACHE);
  } catch {
    // A bad or unavailable cache leaves the first read in charge.
  }
}

/** The access as saved now. Drops the teams of an address or token that is no longer saved. */
function syncAccess(): Access | null {
  const { endpoint, token } = readReaderAccess();
  const url = captainsUrl(endpoint);
  const current = url === undefined || token === "" ? null : { url, token };
  if (access === undefined || current?.url !== access?.url || current?.token !== access?.token) {
    // Another token can belong to someone else, so only a start of the app takes the saved list.
    const isStart = access === undefined;
    access = current;
    listed = null;
    lastSaveAt = 0;
    pending = [];
    lastReadAt = 0;
    restore(isStart ? current?.url : undefined);
    publish(listed === null ? null : lastAnswerAt);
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
  // Between the two posts of a move nobody has the rest. The change reads again when it ends.
  if (pending.length > 0) return;
  if (changes !== before) return readTeams(own);
  if (teams !== null) accept(teams);
  else if (listed !== null) publish(lastAnswerAt);
}

interface PostResult {
  readonly taken: boolean | "unsupported" | "restore-failed";
  readonly answer: readonly CaptainTeam[] | null;
}

async function postChange(own: Access, change: TeamChange): Promise<PostResult> {
  if (syncAccess() === own) {
    try {
      const response = await readerRequest(own, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(teamChangeBody(change)),
      });
      if (response.ok)
        return { taken: true, answer: parseCaptainTeams(await response.json().catch(() => null)) };
      if (response.status === 400) return { taken: "unsupported", answer: null };
    } catch {
      // Whether it arrived is for the next read to say.
    }
  }
  return { taken: false, answer: null };
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Changes a team at once here, then at Switchboard, one after the other. False when Switchboard
 * didn't take it, which puts the old team back.
 */
export function changeTeam(change: TeamChange): Promise<PostResult["taken"]> {
  const own = syncAccess();
  if (own === null || listed === null) return Promise.resolve(false);
  pending = [...pending, change];
  publish();
  const post = async () => {
    if (syncAccess() !== own) return false;
    const previous =
      "rest" in change && change.rest
        ? listed?.find((team) => team.rest && team.captain !== change.captain)
        : undefined;
    let result: PostResult;
    if (previous) {
      const off = await postChange(own, { captain: previous.captain, rest: false });
      result = off.taken === true ? await postChange(own, change) : off;
      if (off.taken === true && result.taken !== true) {
        const restored = await postChange(own, { captain: previous.captain, rest: true });
        result =
          restored.taken === true
            ? { ...restored, taken: result.taken }
            : { taken: "restore-failed", answer: off.answer };
      }
    } else result = await postChange(own, change);
    if (syncAccess() !== own) return false;
    changes += 1;
    pending = pending.filter((other) => other !== change);
    const { taken, answer } = result;
    if (answer !== null) accept(answer);
    else {
      if (taken === true) listed = withTeamChange(listed ?? NO_TEAMS, change);
      publish();
    }
    if (
      (taken === "restore-failed" || (answer === null && taken !== "unsupported")) &&
      pending.length === 0
    )
      void readTeams(own);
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
