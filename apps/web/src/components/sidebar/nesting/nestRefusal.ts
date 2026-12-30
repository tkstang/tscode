/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/thread-nesting): why a thread or group can't go where it is held, said beside the
// pointer and, where a mark on a row explains it, on that row.
import { create } from "zustand";

import { toastManager } from "../../ui/toast";

const REFUSALS = {
  pinned: "Pinned threads can't be nested",
  settled: "Settled threads can't be nested",
  snoozed: "Snoozed threads can't be nested",
  "holder-settled": "Settled threads can't hold others",
  "holder-snoozed": "Snoozed threads can't hold others",
  "holder-hidden": "Hidden threads can't hold others",
  elsewhere: "It lists in another Space",
  below: "It belongs under the dragged thread",
  same: "It is already nested there",
  several: "To nest several, use Nest under…",
  off: "Nest started threads is off",
  folders: "Threads don't nest in project folders",
  "group-holds-groups": "A group with groups inside can't go inside another",
  // custom: (tkstang/captain-team)
  captain: "A captain can't join a crew",
  "on-team": "It is already in this crew",
} as const;

export interface NestRefusal {
  readonly reason: keyof typeof REFUSALS;
  /** The row that is in the way, or null when none is. A pin shows on its own row instead. */
  readonly markKey: string | null;
  /** The thread it would list under. */
  readonly parentKey: string;
}

/** Where a drag can go, or why it can't. */
export type NestResult = { readonly parentKey: string; readonly reason?: undefined } | NestRefusal;

export const refusalLabel = ({ reason }: Pick<NestRefusal, "reason">) => REFUSALS[reason];

/** Where a thread lists, as far as nesting goes. */
export type NestPlace = "here" | "settled" | "snoozed" | "elsewhere";

export interface NestRules {
  /** Undefined for a row that is no thread of this list. */
  readonly placeOf: (key: string) => NestPlace | undefined;
  /** Why nothing nests in this list now, if so. */
  readonly off: "off" | "folders" | null;
  /** Whether its pin keeps it from listing under that thread. */
  readonly isPinned: (key: string, parentKey: string) => boolean;
  /** One a filter hides, which lists only while it is open. */
  readonly isHidden: (key: string) => boolean;
  /** Of nested threads and of inner headings. */
  readonly parentKeys: ReadonlyMap<string, string>;
  readonly startedBy: (key: string) => string | null;
}

/**
 * The thread that `draggedKey` nests under when put on `overKey`, which is the one that row lists
 * under, if any. Or why it can't. Null where neither says anything, as over itself or a heading.
 */
export function resolveNest(
  draggedKey: string,
  overKey: string,
  rules: NestRules,
): NestResult | null {
  if (overKey === draggedKey) return null;
  const parentKey = rules.parentKeys.get(overKey) ?? overKey;
  const [from, to] = [rules.placeOf(draggedKey), rules.placeOf(parentKey)];
  if (from === undefined || to === undefined) return null;
  const refuse = (reason: NestRefusal["reason"], markKey: string | null) => ({
    reason,
    markKey,
    parentKey,
  });
  if (rules.off !== null) return refuse(rules.off, null);
  if (parentKey === draggedKey) return refuse("below", overKey);
  if (parentKey === rules.parentKeys.get(draggedKey)) return refuse("same", parentKey);
  if (from === "elsewhere") return refuse("elsewhere", null);
  if (from !== "here") return refuse(from, null);
  if (to === "elsewhere") return refuse("elsewhere", parentKey);
  if (to !== "here") return refuse(`holder-${to}`, parentKey);
  if (rules.isHidden(parentKey)) return refuse("holder-hidden", parentKey);
  // Under a thread it started itself, each would list under the other.
  const seen = new Set<string>();
  for (let next = rules.startedBy(parentKey); next !== null && !seen.has(next);) {
    if (next === draggedKey) return refuse("below", parentKey);
    seen.add(next);
    next = rules.startedBy(next);
  }
  // Last, since taking the pin away is all it needs then.
  return rules.isPinned(draggedKey, parentKey) ? refuse("pinned", null) : { parentKey };
}

/** The thread whose pin shows in red, in every row it has. */
const useRefusedPin = create<{ readonly key: string | null }>(() => ({ key: null }));
export const useIsPinRefused = (key: string) => useRefusedPin((state) => state.key === key);

const PIN_SHOWS_MS = 6_000;
let fades: ReturnType<typeof setTimeout> | undefined;

export function showRefusedPin(key: string | null) {
  clearTimeout(fades);
  fades = undefined;
  if (useRefusedPin.getState().key !== key) useRefusedPin.setState({ key });
}

/** After a pinned thread was let go over another: its pin stays red while the way out is offered. */
export function offerUnpinAndNest(key: string, title: string, unpinAndNest: () => void) {
  showRefusedPin(key);
  const over = () => {
    if (useRefusedPin.getState().key === key) showRefusedPin(null);
  };
  fades = setTimeout(over, PIN_SHOWS_MS);
  const toast = toastManager.add({
    type: "info",
    title: REFUSALS.pinned,
    description: `Folding would hide ${title}, which you pinned.`,
    actionProps: {
      children: "Unpin and nest",
      onClick: () => {
        toastManager.close(toast);
        over();
        unpinAndNest();
      },
    },
  });
}
