// Custom (tkstang/thread-nesting): dragging a thread onto another nests it, and dragging a nested
// one out of its nest lists it by itself. See fork/features/thread-nesting.md. The same goes for a
// group's heading and another group (tkstang/group-nesting).
import { useLayoutEffect, useState } from "react";

import type { SidebarSection } from "../../Sidebar.logic";
import { outlineGroupId } from "../SidebarThreadGroup";
import {
  type NestRefusal,
  type NestResult,
  type NestRules,
  resolveNest,
  showRefusedPin,
} from "./nestRefusal";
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

/** Held where it can't go. */
export interface RefusedNest {
  readonly draggedKey: string;
  readonly refused: NestRefusal;
  /** A release does nothing, as the drag meant this. Otherwise it is still a plain drag. */
  readonly holds: boolean;
}

interface NestDropInput extends NestRules {
  /** Whether the drag also reorders, so rows move aside for it. */
  readonly sorts: (key: string) => boolean;
  readonly sectionOf: (key: string) => SidebarSection | undefined;
  /** Whether the heading is the one the thread lists under, of its group or section. */
  readonly isOwnHeading: (key: string, headingKey: string) => boolean;
  /** The outer heading that a dragged one goes inside when held over `overKey`. */
  readonly outerFor: (headingKey: string, overKey: string) => NestResult | null;
  /**
   * The heading of the group that a thread let go over `overKey` joins, where the sorting can't put
   * it: the list has no places inside an inner group.
   */
  readonly joins: (key: string, overKey: string) => string | null;
  readonly groupName: (headingKey: string) => string | undefined;
  /** Custom (tkstang/captain-team): held over a captain, threads join its team instead of nesting. */
  readonly teamFor: (key: string, overKey: string, several: boolean) => NestResult | null;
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

function createNestDrop() {
  let input: NestDropInput | null = null;
  let draggedKey: string | null = null;
  /** Several selected threads are dragged, which never nest. */
  let several = false;
  let overKey: string | null = null;
  let anchor: Point | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held: {
    readonly target: NestDropTarget;
    readonly at: Point;
    readonly redraw: () => void;
  } | null = null;
  /** Held where it can't go. */
  let refusal: { readonly nest: RefusedNest; readonly at: Point } | null = null;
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

  const light = (key: string | null, as: "data-nest-over" | "data-nest-refused") => {
    const element = key === null ? null : rowElement(key);
    if (element === lit && (element === null || element.hasAttribute(as))) return;
    lit?.removeAttribute("data-nest-over");
    lit?.removeAttribute("data-nest-refused");
    element?.setAttribute(as, "");
    lit = element;
  };
  const showRefused = ({ draggedKey: key, refused }: RefusedNest) => {
    light(refused.markKey, "data-nest-refused");
    if (refused.reason === "pinned") showRefusedPin(key);
  };
  const endRefusal = () => {
    if (refusal?.nest.refused.reason === "pinned") showRefusedPin(null);
    refusal = null;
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
        // A waiting parent may also have a usual row that can take a drop.
        const waiting = !!row?.closest('li[data-sidebar-section="needsInput"]');
        return { key, secondRow, waiting };
      }
    }
    return null;
  };
  const resolveParent = (key: string, over: string): NestResult | null => {
    if (input === null) return null;
    if (outlineGroupId(key) !== undefined) return input.outerFor(key, over);
    const team = input.teamFor(key, over, several);
    if (team !== null) return team;
    const found = resolveNest(key, over, input);
    return several && found !== null
      ? { reason: "several", markKey: null, parentKey: found.parentKey }
      : found;
  };
  const refuse = (key: string, refused: NestRefusal): RefusedNest => ({
    draggedKey: key,
    refused,
    // Any other refusal leaves the drag what it was without the hold: a place in the order, or Settle.
    holds: refused.reason === "pinned",
  });
  const underTarget = (point: Point): NestDropTarget | RefusedNest | null => {
    if (draggedKey === null || input === null) return null;
    const hit = rowAt(point);
    if (hit?.waiting || hit?.key === draggedKey) return null;
    const at = hit?.key ?? null;
    if (outlineGroupId(draggedKey) !== undefined) {
      if (hit?.secondRow) return null;
      // A group moves others by its whole height, so the one in sight under its heading counts, and
      // the sorting only over the gap.
      const over = at ?? (input.sorts(draggedKey) ? overKey : null);
      const outer = over === null ? null : resolveParent(draggedKey, over);
      if (outer === null) return null;
      if (outer.reason !== undefined) return refuse(draggedKey, outer);
      return { draggedKey, parentKey: outer.parentKey, highlightKey: outer.parentKey };
    }
    const section = at === null ? undefined : input.sectionOf(at);
    // Rows that move aside leave the pointer over a gap, so there the sorting says which one it is.
    // Needs you, Working and inner groups never sort.
    const sorted =
      !hit?.secondRow &&
      input.sorts(draggedKey) &&
      // custom: the pointer picks a captain inside the block (tkstang/captains-section)
      section !== "captains" &&
      section !== "needsInput" &&
      section !== "working" &&
      (at === null || input.joins(draggedKey, at) === null)
        ? overKey
        : at;
    // Where nothing has moved aside, or at the edge of a section, the row in sight is the one.
    const key =
      sorted !== null &&
      at !== null &&
      (sorted === draggedKey || input.placeOf(sorted) === undefined) &&
      (section === "pinned" || section === "active")
        ? at
        : sorted;
    const found = key === null ? null : resolveParent(draggedKey, key);
    if (found === null) return null;
    if (found.reason !== undefined) return refuse(draggedKey, found);
    const { parentKey } = found;
    const highlightKey =
      hit?.secondRow !== undefined && threadKeyOfRow(hit.secondRow) === parentKey
        ? hit.secondRow
        : parentKey;
    return { draggedKey, parentKey, highlightKey };
  };
  const outTarget = (point: Point): NestDropTarget | null => {
    const parentKey = draggedKey === null ? undefined : input?.parentKeys.get(draggedKey);
    if (draggedKey === null || parentKey === undefined || several) return null;
    const nest = nestBounds(draggedKey);
    if (nest === undefined || contains(nest, point)) return null;
    const key = rowAt(point)?.key ?? null;
    const lights = key !== null && input?.isOwnHeading(draggedKey, key);
    return { draggedKey, parentKey: null, highlightKey: lights ? key : null };
  };
  const joinTarget = (point: Point): NestDropTarget | null => {
    if (draggedKey === null || input === null || several) return null;
    if (outlineGroupId(draggedKey) !== undefined) return null;
    const hit = rowAt(point);
    if (hit === null || hit.waiting || hit.secondRow || hit.key === draggedKey) return null;
    const heading = input.joins(draggedKey, hit.key);
    return heading === null ? null : { draggedKey, parentKey: heading, highlightKey: heading };
  };
  const stillHolds = ({ draggedKey: key, parentKey }: NestDropTarget) => {
    const found = parentKey === null ? null : resolveParent(key, parentKey);
    return found !== null && found.reason === undefined && found.parentKey === parentKey;
  };
  const staysRefused = (point: Point) => {
    if (refusal === null) return false;
    if (distance(refusal.at, point) <= DRIFT_PX) return true;
    const row = refusal.nest.holds ? rowElement(refusal.nest.refused.parentKey) : null;
    return row !== null && contains(row.getBoundingClientRect(), point);
  };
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
      if ("refused" in found) {
        // Where a release does something, that is what the drag says.
        if ((joinTarget(point) ?? outTarget(point)) !== null) return;
        refusal = { nest: found, at: point };
        onHold(point);
        return;
      }
      held = { target: found, at: point, redraw: () => onHold(point) };
      gone = false;
      onHold(point);
    }, HOLD_MS);
  };

  const onScroll = (event: Event) => {
    const list = draggedKey === null ? null : rowElement(draggedKey);
    if (rescan === null || held !== null || refusal?.nest.holds || list === null) return;
    if (!(event.target as Node).contains(list)) return;
    endRefusal();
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
    start(key: string, isSeveral = false) {
      draggedKey = input === null ? null : key;
      several = isSeveral;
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
    move(
      point: Point,
      onHold: (point: Point) => void,
    ): NestDropTarget | RefusedNest | "gone" | null {
      if (draggedKey === null) return null;
      rescan = () => onHold(point);
      if (gone && stays(point)) {
        light(null, "data-nest-over");
        return "gone";
      }
      if (refusal !== null && staysRefused(point)) {
        showRefused(refusal.nest);
        return refusal.nest;
      }
      endRefusal();
      let target = held !== null && stays(point) ? held.target : null;
      if (target === null) {
        held = null;
        if (anchor === null || distance(anchor, point) > STILL_PX) startHold(point, onHold);
        target = joinTarget(point);
        joining = target && { target, at: point, scrollTop: scrollTopOf(draggedKey) };
        target ??= outTarget(point);
      }
      light(target?.highlightKey ?? null, "data-nest-over");
      return target;
    },
    parentOf: (key: string) => input?.parentKeys.get(key) ?? null,
    groupName: (key: string) => input?.groupName(key),
    release(point: Point): NestDropTarget | RefusedNest | "gone" | null {
      if (refusal?.nest.holds && staysRefused(point)) {
        const { nest } = refusal;
        // Its pin stays red after the drag, for as long as the way out is offered.
        refusal = null;
        return nest;
      }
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
      endRefusal();
      light(null, "data-nest-over");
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
