import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { deriveProjectIdentity } from "~/projectIdentity";
import {
  hiddenMateRows,
  type CaptainTeam,
  type TeamPlace,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { captainName, isCaptain } from "@tscode/shared/mobile-spaces/captains.logic";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { replyPreview as preview } from "@tscode/shared/mobile-spaces/captainReport";
import { markdownPlainText } from "../../chat/timelineMinimapItems";
export {
  isCaptain,
  captainName,
  resolveCaptains,
  type Captains,
} from "@tscode/shared/mobile-spaces/captains.logic";

export const replyPreview = (markdown: string) => preview(markdown, markdownPlainText);

// custom: the ordinary list has a fixed order, independent of activity (tkstang/captains-section)
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function captainSection(
  teams: readonly CaptainTeam[],
  places: ReadonlyMap<string, TeamPlace>,
) {
  const known = new Set(teams.map(({ captain }) => captain));
  const first = teams.find((team) => team.rest)?.captain;
  return {
    includes: (thread: EnvironmentThreadShell, key: string) =>
      known.has(key) || isCaptain(key, thread.title),
    hiddenFirstMates: (
      tiles: readonly EnvironmentThreadShell[],
      threads: readonly EnvironmentThreadShell[],
      openKey: string | null,
    ) => {
      const listed = new Set(tiles.map(keyOf));
      const firstMates = new Set(
        teams.flatMap((team) =>
          team.firstMate && listed.has(team.captain) ? [team.firstMate] : [],
        ),
      );
      if (!firstMates.size) return null;
      return hiddenMateRows({ teams, threads, places, openKey }, (place) =>
        firstMates.has(place.mate),
      );
    },
    compare: (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
      Number(keyOf(right) === first) - Number(keyOf(left) === first) ||
      byName.compare(captainName(left.title), captainName(right.title)) ||
      keyOf(left).localeCompare(keyOf(right)),
  };
}

export interface CaptainTileState {
  tileWaiting: number;
  tileOnlyApprovals: boolean;
  tileMates: number;
  tileColor: string;
  tileUnavailable: boolean;
}

// A hidden mate still appears among the waiters. Count the captain's own
// request from its original shell, before withMateNeeds marked it as Blocked.
export function captainAttention(input: {
  readonly waiting: readonly EnvironmentThreadShell[];
  readonly places: ReadonlyMap<string, TeamPlace>;
  readonly original: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly firstMates: ReadonlySet<string>;
  readonly now: string;
}) {
  const needs = new Map<string, { count: number; onlyApprovals: boolean; forFirstMate: boolean }>();
  const add = (key: string, approval: boolean) => {
    const captain = input.places.get(key)?.captain ?? key;
    const current = needs.get(captain) ?? { count: 0, onlyApprovals: true, forFirstMate: false };
    current.count++;
    current.onlyApprovals &&= approval;
    current.forFirstMate ||= input.firstMates.has(key);
    needs.set(captain, current);
  };
  for (const item of input.waiting) {
    const key = keyOf(item);
    const thread = item.mateNeeds ? (input.original.get(key) ?? item) : item;
    if (isThreadAwaitingUser(thread)) add(key, resolveThreadListRowStatus(thread) === "approval");
  }
  // Its own unseen failure would have shown on its row. One of its helpers is its to handle.
  for (const key of input.firstMates) {
    const thread = input.original.get(key);
    if (input.places.get(key)?.mate !== key) continue;
    if (!thread || thread.settledOverride === "settled" || effectiveSnoozed(thread, input))
      continue;
    const status = resolveThreadListRowStatus(thread);
    if (status === "failed" || status === "limited") add(key, false);
  }
  return needs;
}

export function captainTiles(
  captains: readonly EnvironmentThreadShell[],
  acrossSpaces: readonly EnvironmentThreadShell[],
  attention: ReturnType<typeof captainAttention>,
  teams: readonly CaptainTeam[],
  original: ReadonlyMap<string, EnvironmentThreadShell>,
) {
  const tiles = new Map<string, CaptainTileState>();
  if (!captains.length) return tiles;
  // Resolve collisions in ID order across Spaces so switching Space or renaming
  // a captain can't change the color of its tile.
  const visible = new Set(captains.map(keyOf));
  const all = new Set([...visible, ...acrossSpaces.map(keyOf), ...teams.map((t) => t.captain)]);
  const used = new Set<string>();
  for (const key of [...all].sort()) {
    const thread = original.get(key);
    if (!thread) continue;
    const color = deriveProjectIdentity(thread.id).color;
    const index = PROJECT_ICON_COLORS.findIndex((option) => option.value === color);
    let swatch = PROJECT_ICON_COLORS[index]!;
    for (let i = 1; used.has(swatch.value) && i < PROJECT_ICON_COLORS.length; i++)
      swatch = PROJECT_ICON_COLORS[(index + i) % PROJECT_ICON_COLORS.length]!;
    used.add(swatch.value);
    if (!visible.has(key)) continue;
    const need = attention.get(key);
    tiles.set(key, {
      tileColor: swatch.swatchClassName,
      tileMates: teams.find((team) => team.captain === key)?.mates.length ?? 0,
      tileUnavailable:
        thread.connectionPhase === "offline" ||
        thread.connectionPhase === "error" ||
        thread.connectionPhase === "unsupported",
      tileWaiting: need?.count ?? 0,
      tileOnlyApprovals: need?.onlyApprovals ?? false,
    });
  }
  return tiles;
}
