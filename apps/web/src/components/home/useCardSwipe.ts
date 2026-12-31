// Custom (tkstang/home-cards): two fingers sideways turn a card, which follows them. The sidebar's
// Spaces read the same gesture (`trackSwipe`): one moves one card, and its run-out moves nothing.
import {
  INITIAL_SWIPE_TRACKER,
  trackSwipe,
} from "@tscode/shared/mobile-spaces/sidebarSpaces.logic";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { insideHorizontalScroller } from "../sidebar/spaces/useSpaceSwitchGestures";

export type Turn = -1 | 1;

/** Between two cards, in pixels. */
export const CARD_GAP = 10;
/** As long without an event ends the gesture, as `trackSwipe` counts it. */
const QUIET_MS = 220;
/** How much of the way a card goes where there is no other one. */
const RESISTANCE = 0.25;

function slide(track: HTMLElement, from: number): void {
  for (const animation of track.getAnimations()) animation.cancel();
  if (from === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  track.animate([{ translate: `${from}px 0` }, { translate: "0 0" }], {
    duration: 260,
    easing: "cubic-bezier(.22,.8,.3,1)",
  });
}

export interface CardPlaces {
  readonly previous: string | null;
  readonly current: string;
  readonly next: string | null;
}

/** Moves `track` inside `pane`. The cards beside the current one are one card's width and gap away. */
export function useCardSwipe(input: {
  readonly paneRef: RefObject<HTMLElement | null>;
  readonly trackRef: RefObject<HTMLElement | null>;
  readonly places: CardPlaces;
  /** Whether a turn without a swipe, as by a key or an answer, slides too. */
  readonly slides: boolean;
  /** A sideways gesture has begun. */
  readonly onStart: () => void;
  readonly onTurn: (turn: Turn) => void;
}) {
  const { paneRef, trackRef, places } = input;
  const canTurn = useStableCallback(
    (turn: Turn) => (turn === 1 ? places.next : places.previous) !== null,
  );
  const onStart = useStableCallback(input.onStart);
  const onTurn = useStableCallback(input.onTurn);
  /** The swipe that turns to the next card drawn, and how far it had moved this one. */
  const swiped = useRef<{ readonly turn: Turn; readonly moved: number } | null>(null);
  /** The gesture under way: what it adds up to, and how far it has moved the card. */
  const gesture = useRef({ tracker: INITIAL_SWIPE_TRACKER, moved: 0 });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scopes wheel and desktop gesture listeners to the mounted cards
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    // T3's own history swipe leaves these alone from their first event.
    pane.setAttribute("data-space-swipes", "");
    const now = gesture.current;
    let quiet: number | undefined;
    const follow = (by: number) => {
      const track = trackRef.current;
      if (!track) return;
      if (now.moved === 0 && by !== 0) {
        for (const animation of track.getAnimations()) animation.cancel();
        onStart();
      }
      now.moved = by;
      track.style.translate = by === 0 ? "" : `${by}px 0`;
    };
    const rest = () => {
      window.clearTimeout(quiet);
      const from = now.moved;
      follow(0);
      if (from !== 0 && trackRef.current) slide(trackRef.current, from);
    };
    const end = () => {
      now.tracker = INITIAL_SWIPE_TRACKER;
      rest();
    };
    const unsubscribe = window.desktopBridge?.onTrackpadScrollEnd?.(end);
    const onWheel = (event: WheelEvent) => {
      // Pinch zoom arrives as ctrl+wheel; shift+wheel is a mouse's sideways scroll.
      if (event.ctrlKey || event.shiftKey || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return;
      if (event.deltaX === 0 && event.deltaY === 0) return;
      if (insideHorizontalScroller(event.target, pane)) return;
      if (pane.querySelector("[data-inbox-card]:not([inert]) [data-decision-brief]")) {
        // Momentum after Back still belongs to the brief, even if a card has an unsent pick.
        now.tracker = { ...INITIAL_SWIPE_TRACKER, lastAt: event.timeStamp, locked: true };
        return rest();
      }
      const result = trackSwipe(now.tracker, event);
      const total = now.tracker.accumulated + event.deltaX;
      now.tracker = result.tracker;
      if (result.move !== 0) {
        if (!canTurn(result.move)) return rest();
        window.clearTimeout(quiet);
        swiped.current = { turn: result.move, moved: -total };
        now.moved = 0;
        onTurn(result.move);
        return;
      }
      const { accumulated, axis, locked } = now.tracker;
      if (axis !== "x" || locked) return;
      const isFree = accumulated === 0 || canTurn(accumulated > 0 ? 1 : -1);
      follow(-accumulated * (isFree ? 1 : RESISTANCE));
      window.clearTimeout(quiet);
      quiet = window.setTimeout(rest, QUIET_MS);
    };
    pane.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.clearTimeout(quiet);
      unsubscribe?.();
      pane.removeAttribute("data-space-swipes");
      pane.removeEventListener("wheel", onWheel);
    };
  }, [paneRef, trackRef, canTurn, onStart, onTurn]);

  const drawn = useRef(places);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the new card has to start where the old one's neighbor was, before the page paints
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = places;
    const track = trackRef.current;
    if (!track || before.current === places.current) return;
    const swipe = swiped.current;
    swiped.current = null;
    const turn =
      swipe?.turn ??
      (!input.slides
        ? 0
        : before.next === places.current
          ? 1
          : before.previous === places.current
            ? -1
            : 0);
    const { tracker } = gesture.current;
    const moved = swipe?.moved ?? gesture.current.moved;
    // The rest of a gesture meant the card that went, as when its answer arrived meanwhile.
    if (tracker.axis === "x")
      gesture.current.tracker = { ...tracker, accumulated: 0, locked: true };
    gesture.current.moved = 0;
    track.style.translate = "";
    slide(track, turn === 0 ? 0 : turn * (track.clientWidth + CARD_GAP) + moved);
  });
}
