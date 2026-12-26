// Custom (tkstang/thread-nesting): dragging a thread onto another nests it, and dragging a nested
// one out of its nest lists it by itself. See fork/features/thread-nesting.md. The same goes for a
// group's heading and another group (tkstang/group-nesting).
import { useLayoutEffect, useState } from "react";

import type { SidebarSection } from "../../Sidebar.logic";
import { outlineGroupId } from "../SidebarThreadGroup";
import { awayRowId, threadKeyOfRow } from "../superpin/superpinRows.logic";

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface NestDropTarget {
  readonly draggedKey: string;
  /** The thread or group heading it would list under, or null to list by itself. */
  readonly parentKey: string | null;
  /** The row or heading that lights up. */
  readonly highlightKey: string | null;
}

interface NestDropInput {
  readonly enabled: boolean;
  /** Whether the drag also reorders, so rows move aside for it. */
  readonly sorts: (key: string) => boolean;
  readonly sectionOf: (key: string) => SidebarSection | undefined;
  readonly canNest: (key: string) => boolean;
  readonly canHold: (key: string) => boolean;
  /** Of nested threads and of inner headings. */
  readonly parentKeys: ReadonlyMap<string, string>;
  readonly startedBy: (key: string) => string | null;
  /** Whether the heading is the one the thread lists under, of its group or section. */
  readonly isOwnHeading: (key: string, headingKey: string) => boolean;
  /** The outer heading that a dragged one goes inside when held over `overKey`. */
  readonly outerFor: (headingKey: string, overKey: string) => string | null;
  /**
   * The heading of the group that a thread let go over `overKey` joins, where the sorting can't put
   * it: the list has no places inside an inner group.
   */
  readonly joins: (key: string, overKey: string) => string | null;
  readonly groupName: (headingKey: string) => string | undefined;
}

/** Held this still over a thread, a drag means that thread and not a place between two. */
const HOLD_MS = 500;
const STILL_PX = 4;
/** How far a held drag may drift before it is a drag again. */
const DRIFT_PX = 12;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const rowElement = (key: string) =>
  [key, `:superpin:${key}`, awayRowId(key)]
    .map((row) =>
      document.querySelector<HTMLElement>(
        `[data-app-sidebar] [data-sidebar-row="${CSS.escape(row)}"]`,
      ),
    )
    .find((row) => row !== null) ?? null;
const scrollTopOf = (key: string) =>
  rowElement(key)?.closest('[data-slot="scroll-area-viewport"]')?.scrollTop ?? 0;
/** From the first row to the last of the nest a row is in. A group's own threads are list items of their own. */
const nestBounds = (draggedKey: string): DOMRect | undefined => {
  const parentKey = rowElement(draggedKey)?.dataset.sidebarParent;
  if (parentKey === undefined) return undefined;
  const parent = rowElement(parentKey)?.closest("li")?.getBoundingClientRect();
  if (parent === undefined) return undefined;
  const bottoms = [
    ...document.querySelectorAll(
      `[data-app-sidebar] [data-sidebar-parent="${CSS.escape(parentKey)}"]`,
    ),
  ].map((row) => (row.closest("li") ?? row).getBoundingClientRect().bottom);
  return new DOMRect(
    parent.x,
    parent.y,
    parent.width,
    Math.max(parent.bottom, ...bottoms) - parent.y,
  );
};
const contains = (rect: DOMRect, { x, y }: Point) =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

/** The thread a drop on `overKey` nests `draggedKey` under: the one its row lists under, if any. */
export function resolveNestParent(
  draggedKey: string,
  overKey: string,
  input: Pick<NestDropInput, "canNest" | "canHold" | "parentKeys" | "startedBy">,
): string | null {
  const parentKey = input.parentKeys.get(overKey) ?? overKey;
  if (parentKey === draggedKey || parentKey === input.parentKeys.get(draggedKey)) return null;
  if (!input.canNest(draggedKey) || !input.canHold(parentKey)) return null;
  // Under a thread it started itself, each would list under the other.
  const seen = new Set<string>();
  for (let next = input.startedBy(parentKey); next !== null && !seen.has(next);) {
    if (next === draggedKey) return null;
    seen.add(next);
    next = input.startedBy(next);
  }
  return parentKey;
}

function createNestDrop() {
  let input: NestDropInput | null = null;
  let draggedKey: string | null = null;
  let overKey: string | null = null;
  let anchor: Point | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held: {
    readonly target: NestDropTarget;
    readonly at: Point;
    readonly redraw: () => void;
  } | null = null;
  /** The group a release joins without a hold, as last lit. Rows can still move under the pointer. */
  let joining: {
    readonly target: NestDropTarget;
    readonly at: Point;
    readonly scrollTop: number;
  } | null = null;
  /** Shows the target anew when the list scrolls under a still pointer. */
  let rescan: (() => void) | null = null;
  /** The held target can't take the drag any more. Stays so until the pointer moves on. */
  let gone = false;
  let lit: HTMLElement | null = null;

  const light = (key: string | null) => {
    const element = key === null ? null : rowElement(key);
    if (element === lit) return;
    lit?.removeAttribute("data-nest-over");
    element?.setAttribute("data-nest-over", "");
    lit = element;
  };
  /** The row or heading under the pointer, past the dragged one that follows it. */
  const rowAt = (point: Point) => {
    for (const element of document.elementsFromPoint(point.x, point.y)) {
      const row = element.closest<HTMLElement>("[data-sidebar-row]");
      const key = row?.dataset.sidebarRow && threadKeyOfRow(row.dataset.sidebarRow);
      if (key !== undefined && (key !== draggedKey || row?.dataset.superpin !== undefined)) {
        // Superpins, second rows in Needs you or Working, and what is under them never sort.
        const secondRow = row?.closest<HTMLElement>(
          'li[data-thread-item^=":superpin:"], li[data-thread-item^=":away:"]',
        )?.dataset.threadItem;
        return { key, secondRow };
      }
    }
    return null;
  };
  const resolveParent = (key: string, over: string) => {
    if (input === null) return null;
    return outlineGroupId(key) === undefined
      ? resolveNestParent(key, over, input)
      : input.outerFor(key, over);
  };
  const underTarget = (point: Point): NestDropTarget | null => {
    if (draggedKey === null || input === null) return null;
    const hit = rowAt(point);
    if (hit?.key === draggedKey) return null;
    const at = hit?.key ?? null;
    if (outlineGroupId(draggedKey) !== undefined) {
      if (hit?.secondRow) return null;
      // A group moves others by its whole height, so the one in sight under its heading counts, and
      // the sorting only over the gap.
      const over = at ?? (input.sorts(draggedKey) ? overKey : null);
      const outerKey = over === null ? null : resolveParent(draggedKey, over);
      return outerKey === null ? null : { draggedKey, parentKey: outerKey, highlightKey: outerKey };
    }
    const section = at === null ? undefined : input.sectionOf(at);
    // Rows that move aside leave the pointer over a gap, so there the sorting says which one it is.
    // Needs you, Working and inner groups never sort.
    const key =
      !hit?.secondRow &&
      input.sorts(draggedKey) &&
      section !== "needsInput" &&
      section !== "working" &&
      (at === null || input.joins(draggedKey, at) === null)
        ? overKey
        : at;
    const parentKey = key === null ? null : resolveParent(draggedKey, key);
    if (parentKey === null) return null;
    const highlightKey =
      hit?.secondRow !== undefined && threadKeyOfRow(hit.secondRow) === parentKey
        ? hit.secondRow
        : parentKey;
    return { draggedKey, parentKey, highlightKey };
  };
  const outTarget = (point: Point): NestDropTarget | null => {
    const parentKey = draggedKey === null ? undefined : input?.parentKeys.get(draggedKey);
    if (draggedKey === null || parentKey === undefined) return null;
    const nest = nestBounds(draggedKey);
    if (nest === undefined || contains(nest, point)) return null;
    const key = rowAt(point)?.key ?? null;
    const lights = key !== null && input?.isOwnHeading(draggedKey, key);
    return { draggedKey, parentKey: null, highlightKey: lights ? key : null };
  };
  const joinTarget = (point: Point): NestDropTarget | null => {
    if (draggedKey === null || input === null || outlineGroupId(draggedKey) !== undefined)
      return null;
    const hit = rowAt(point);
    if (hit === null || hit.secondRow || hit.key === draggedKey) return null;
    const heading = input.joins(draggedKey, hit.key);
    return heading === null ? null : { draggedKey, parentKey: heading, highlightKey: heading };
  };
  const stillHolds = ({ draggedKey: key, parentKey }: NestDropTarget) =>
    parentKey !== null && resolveParent(key, parentKey) === parentKey;
  const stays = (point: Point) => {
    if (held === null) return false;
    if (distance(held.at, point) <= DRIFT_PX) return true;
    const row = held.target.highlightKey === null ? null : rowElement(held.target.highlightKey);
    return row !== null && contains(row.getBoundingClientRect(), point);
  };
  const stopHold = () => {
    clearTimeout(timer);
    timer = undefined;
    anchor = null;
  };
  const startHold = (point: Point, onHold: (point: Point) => void) => {
    stopHold();
    anchor = point;
    const scrollTop = draggedKey === null ? 0 : scrollTopOf(draggedKey);
    timer = setTimeout(() => {
      // Still at the list's edge, the pointer is scrolling it and means no row yet. What a release
      // does can change as the list passes under it.
      if (draggedKey !== null && scrollTopOf(draggedKey) !== scrollTop) {
        startHold(point, onHold);
        onHold(point);
        return;
      }
      const found = underTarget(point);
      if (found === null) return;
      held = { target: found, at: point, redraw: () => onHold(point) };
      gone = false;
      onHold(point);
    }, HOLD_MS);
  };

  const onScroll = (event: Event) => {
    const list = draggedKey === null ? null : rowElement(draggedKey);
    if (rescan === null || held !== null || list === null) return;
    if (!(event.target as Node).contains(list)) return;
    // Another row is under the pointer, so a hold starts anew.
    anchor = null;
    rescan();
  };

  return {
    /** The list as last drawn. */
    publish(next: NestDropInput) {
      input = next;
      // The thread or group can be settled or moved elsewhere while the drag is held over it.
      if (held === null || gone || stillHolds(held.target)) return;
      gone = true;
      held.redraw();
    },
    start(key: string) {
      draggedKey = input?.enabled ? key : null;
      overKey = null;
      if (draggedKey !== null) document.addEventListener("scroll", onScroll, true);
    },
    /** The row the sorting has the drag over. */
    over(key: string | null) {
      overKey = key;
    },
    /**
     * What a release here does, if it nests: "gone" when it was held over a target that no longer
     * can. `onHold` runs once the pointer has been still.
     */
    move(point: Point, onHold: (point: Point) => void): NestDropTarget | "gone" | null {
      if (draggedKey === null) return null;
      rescan = () => onHold(point);
      if (gone && stays(point)) {
        light(null);
        return "gone";
      }
      let target = held !== null && stays(point) ? held.target : null;
      if (target === null) {
        held = null;
        if (anchor === null || distance(anchor, point) > STILL_PX) startHold(point, onHold);
        target = joinTarget(point);
        joining = target && { target, at: point, scrollTop: scrollTopOf(draggedKey) };
        target ??= outTarget(point);
      }
      light(target?.highlightKey ?? null);
      return target;
    },
    parentOf: (key: string) => input?.parentKeys.get(key) ?? null,
    groupName: (key: string) => input?.groupName(key),
    release(point: Point): NestDropTarget | "gone" | null {
      if (held === null || !stays(point)) {
        if (
          joining === null ||
          distance(joining.at, point) > STILL_PX ||
          joining.scrollTop !== scrollTopOf(joining.target.draggedKey)
        )
          return joinTarget(point) ?? outTarget(point);
        const { target } = joining;
        return input?.joins(target.draggedKey, target.parentKey!) === target.parentKey
          ? target
          : "gone";
      }
      return !gone && stillHolds(held.target) ? held.target : "gone";
    },
    /** Outside the list the drag means something else. */
    leave() {
      stopHold();
      held = null;
      joining = null;
      rescan = null;
      light(null);
    },
    end() {
      document.removeEventListener("scroll", onScroll, true);
      this.leave();
      draggedKey = null;
      overKey = null;
    },
  };
}

/** One controller for the sidebar's life: the drag sensor must not see new callbacks. */
export function useNestDrop(input: NestDropInput) {
  const [drop] = useState(createNestDrop);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes committed list data to a drag that reads it outside render
  useLayoutEffect(() => drop.publish(input));
  return drop;
}
