import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { deriveProjectIdentity } from "~/projectIdentity";
import type { CaptainTeam, TeamPlace } from "@tscode/shared/mobile-spaces/captainTeams.logic";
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

export function captainSection(teams: readonly CaptainTeam[]) {
  const known = new Set(teams.map(({ captain }) => captain));
  const first = teams.find((team) => team.rest)?.captain;
  return {
    includes: (thread: EnvironmentThreadShell, key: string) =>
      known.has(key) || isCaptain(key, thread.title),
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

// One pass over waiters for the whole grid. A hidden mate is in this list in its own right,
// so use the captain's original shell for its own request (tkstang/captains-section).
export function captainTiles(
  captains: readonly EnvironmentThreadShell[],
  acrossSpaces: readonly EnvironmentThreadShell[],
  waiting: readonly EnvironmentThreadShell[],
  teams: readonly CaptainTeam[],
  places: ReadonlyMap<string, TeamPlace>,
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
    tiles.set(key, {
      tileColor: swatch.swatchClassName,
      tileMates: teams.find((team) => team.captain === key)?.mates.length ?? 0,
      tileUnavailable:
        thread.connectionPhase === "offline" ||
        thread.connectionPhase === "error" ||
        thread.connectionPhase === "unsupported",
      tileWaiting: 0,
      tileOnlyApprovals: true,
    });
  }
  for (const item of waiting) {
    const key = keyOf(item);
    const tile = tiles.get(places.get(key)?.captain ?? key);
    if (!tile) continue;
    const thread = item.mateNeeds ? (original.get(key) ?? item) : item;
    if (!isThreadAwaitingUser(thread)) continue;
    tile.tileWaiting++;
    if (resolveThreadListRowStatus(thread) !== "approval") tile.tileOnlyApprovals = false;
  }
  return tiles;
}
