// Custom (tkstang/home-cards): the Inbox's reader as cards. Beside the list it is one card that a
// swipe turns; without the list the cards before and after it peek in at the sides.
import {
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "../../lib/utils";
import { touchInbox } from "./homeInboxPass";
import type { PassRow } from "./homeInboxPass.logic";
import { CARD_GAP, type Turn, useCardSwipe } from "./useCardSwipe";

/** The page that shows when no row does. As cards, it comes after the last one. */
const END = "end";

export const currentCard = (deck: HTMLElement | null) =>
  deck?.querySelector<HTMLElement>("[data-inbox-card]:not([inert])") ?? null;

export function HomeInboxDeck(props: {
  readonly ref: Ref<HTMLElement>;
  readonly full: boolean;
  readonly previous: PassRow | null;
  readonly current: PassRow | null;
  readonly next: PassRow | null;
  readonly renderCard: (entry: PassRow, isCurrent: boolean) => ReactNode;
  readonly end: ReactNode;
  readonly onTurn: (turn: Turn) => void;
}) {
  const { full, previous, current, next } = props;
  const paneRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(props.ref, () => paneRef.current!, []);
  // Beside the list the neighbors cost nothing until the first swipe.
  const [hasSwiped, setHasSwiped] = useState(false);
  const currentId = current?.row.id ?? END;
  const places = {
    previous: previous?.row.id ?? null,
    current: currentId,
    next: next?.row.id ?? (full && current !== null ? END : null),
  };
  useCardSwipe({
    paneRef,
    trackRef,
    places,
    slides: full,
    onStart: () => setHasSwiped(true),
    onTurn: props.onTurn,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a card that goes takes its focused control with it; without this, focus and the reading place fall back to the top of the page
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && focused.closest("[inert]") === null)
      return;
    paneRef.current
      ?.querySelector<HTMLElement>(`[data-inbox-card="${CSS.escape(currentId)}"] [data-card-focus]`)
      ?.focus({ preventScroll: true });
  }, [currentId]);

  const beside = full || hasSwiped;
  const card = (id: string, place: -1 | 0 | 1, content: ReactNode) => (
    <div
      key={id}
      data-inbox-card={id}
      inert={place !== 0}
      className={cn(
        "flex min-h-0 min-w-0 flex-col",
        place === 0 ? "relative flex-1" : "absolute inset-0 overflow-hidden",
        full && "overflow-hidden rounded-xl border bg-card",
        full && place !== 0 && "opacity-60",
      )}
      style={
        place === 0
          ? undefined
          : { transform: `translateX(calc(${place * 100}% + ${place * CARD_GAP}px))` }
      }
    >
      {content}
    </div>
  );
  return (
    <div
      ref={paneRef}
      data-custom="home-cards"
      data-full-cards={full ? "" : undefined}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden",
        full ? "flex-1 py-3" : "max-md:border-t",
      )}
      onPointerDownCapture={touchInbox}
      onWheelCapture={touchInbox}
      onKeyDownCapture={touchInbox}
    >
      <div
        ref={trackRef}
        className={cn(
          "relative flex min-h-0 flex-1 flex-col",
          full && "mx-auto w-[min(100%-2.75rem,77.5rem)] lg:w-[min(100%-6.75rem,77.5rem)]",
        )}
      >
        {beside && previous !== null
          ? card(previous.row.id, -1, props.renderCard(previous, false))
          : null}
        {current === null
          ? card(END, 0, props.end)
          : card(current.row.id, 0, props.renderCard(current, true))}
        {beside && next !== null ? card(next.row.id, 1, props.renderCard(next, false)) : null}
      </div>
    </div>
  );
}
