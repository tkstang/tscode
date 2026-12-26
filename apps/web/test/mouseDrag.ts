import { cdp } from "vite-plus/test/browser";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const mouse = (
  type: "mouseMoved" | "mousePressed" | "mouseReleased",
  at: Point,
  held: boolean,
) =>
  cdp().send("Input.dispatchMouseEvent", {
    type,
    ...at,
    ...(held || type === "mouseReleased" ? { button: "left" } : {}),
    ...(held ? { buttons: 1 } : {}),
    ...(type === "mouseMoved" ? {} : { clickCount: 1 }),
  });

export const centerOf = (element: Element): Point => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/** Presses `from` and drags to `to`, without letting go. */
export async function dragTo(from: Point, to: Point) {
  await mouse("mouseMoved", from, false);
  await mouse("mousePressed", from, true);
  for (let step = 1; step <= 6; step += 1) {
    const part = step / 6;
    const at = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
    await mouse("mouseMoved", at, true);
  }
}
