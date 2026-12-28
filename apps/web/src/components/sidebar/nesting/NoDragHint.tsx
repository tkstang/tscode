// Custom (tkstang/thread-nesting): a list whose threads can't be dragged says so while one tries.
import { BanIcon } from "lucide-react";
import { type PointerEvent, useState } from "react";
import { createPortal } from "react-dom";

import { usePortalContainer } from "../../ui/portal-container";

const DRAG_DISTANCE = 6;

export function useNoDragHint(reason: string | null) {
  const container = usePortalContainer();
  const [point, setPoint] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const isRow = (event.target as Element).closest("[data-sidebar-row]") !== null;
    // A finger that moves scrolls the list.
    if (!isRow || event.button !== 0 || event.pointerType === "touch") return;
    const from = { x: event.clientX, y: event.clientY };
    // A Space window has a document of its own.
    const page = event.currentTarget.ownerDocument;
    const ends = new AbortController();
    const end = () => {
      ends.abort();
      setPoint(null);
    };
    const options = { signal: ends.signal, capture: true };
    let dragging = false;
    page.addEventListener(
      "pointermove",
      ({ clientX: x, clientY: y, buttons }) => {
        if ((buttons & 1) === 0) return end();
        dragging ||= Math.hypot(x - from.x, y - from.y) > DRAG_DISTANCE;
        if (dragging) setPoint({ x, y });
      },
      options,
    );
    page.addEventListener("pointerup", end, options);
    page.addEventListener("pointercancel", end, options);
    page.addEventListener("keydown", (key) => key.key === "Escape" && end(), options);
    // Not captured: the press itself takes the focus from whatever had it.
    page.defaultView?.addEventListener("blur", end, { signal: ends.signal });
  };
  return {
    onPointerDown: reason === null ? undefined : onPointerDown,
    hint:
      reason === null || point === null
        ? null
        : createPortal(
            <div
              role="status"
              className="pointer-events-none fixed left-0 top-0 z-[100] flex max-w-72 items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg"
              style={{ transform: `translate(${point.x + 12}px, ${point.y + 12}px)` }}
            >
              <BanIcon aria-hidden className="size-4 shrink-0 text-destructive" />
              {reason}
            </div>,
            container ?? document.body,
          ),
  };
}
