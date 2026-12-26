/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import { readThreadShell } from "~/state/entities";
import { toastManager } from "../../ui/toast";
import { useLaunchLinksStore } from "./launchLinks";
import {
  placeThreadUnder,
  removeNestPlace,
  restoreNestPlace,
  setThreadDetached,
  useThreadNestingStore,
} from "./threadNestingStore";

type NestActionId = "detach-thread" | "nest-thread";

/**
 * Going back under a thread can close a circle, where neither would list under the other. The later
 * wish wins: the newest other place in it ends, or without one, the thread that started from here
 * lists by itself.
 */
function endCircle(key: string) {
  const { links } = useLaunchLinksStore.getState();
  for (;;) {
    const { placed, detached } = useThreadNestingStore.getState();
    const above = (child: string) =>
      placed[child] ?? (detached.includes(child) ? null : (links[child] ?? null));
    const others: string[] = [];
    let next = above(key);
    for (; next !== null && next !== key && !others.includes(next); next = above(next)) {
      others.push(next);
    }
    const last = others.at(-1);
    if (next !== key || last === undefined) return;
    const newest = Object.keys(placed).findLast((child) => others.includes(child));
    if (newest === undefined) setThreadDetached(last, true);
    else removeNestPlace(newest);
  }
}
function putBack(key: string, before: Parameters<typeof restoreNestPlace>[1]) {
  restoreNestPlace(key, before);
  endCircle(key);
}

const titleOf = (key: string) => {
  const ref = parseScopedThreadKey(key);
  const title = ref && readThreadShell(ref)?.title.trim();
  if (!title) return null;
  return title.length > 40 ? `${title.slice(0, 39)}…` : title;
};

/** Lists a nested thread by itself, with Undo. */
export function detachThread(key: string, title: string) {
  const before = useThreadNestingStore.getState();
  setThreadDetached(key, true);
  const toast = toastManager.add({
    type: "success",
    title: "Detached",
    description: `${title} lists by itself on this device.`,
    actionProps: {
      children: "Undo",
      onClick: () => {
        putBack(key, before);
        toastManager.close(toast);
      },
    },
  });
}

type SetThreadGroup = (
  ref: ScopedThreadRef,
  group: { readonly to: ThreadGroup | null; readonly from: ThreadGroup | null },
) => Promise<boolean>;

/** Lists a thread under another, in that one's group, with Undo. `setGroup` reports its failures. */
export async function nestThreadUnder(input: {
  readonly key: string;
  readonly parentKey: string;
  /** Why it doesn't list there yet, if so. */
  readonly later: string | null;
  readonly setGroup: SetThreadGroup;
}) {
  const { key, parentKey, setGroup } = input;
  const ref = parseScopedThreadKey(key);
  const parentRef = parseScopedThreadKey(parentKey);
  const thread = ref && readThreadShell(ref);
  const parent = parentRef && readThreadShell(parentRef);
  if (!ref || !thread || !parent) return;
  const before = useThreadNestingStore.getState();
  placeThreadUnder(key, parentKey);
  const [from, to] = [thread.group ?? null, parent.group ?? null];
  const moves = from?.id !== to?.id;
  if (moves && !(await setGroup(ref, { from, to }))) {
    // Unless it was detached or put elsewhere while the server answered.
    if (useThreadNestingStore.getState().placed[key] === parentKey) putBack(key, before);
    return;
  }
  const toast = toastManager.add({
    type: "success",
    title: `Nested under ${titleOf(parentKey) ?? "the thread"}`,
    ...(input.later === null ? {} : { description: input.later }),
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        putBack(key, before);
        if (moves) void setGroup(ref, { from: to, to: from });
      },
    },
  });
}

/** Custom (tkstang/group-nesting): moves a thread to a group, without its pin if so asked, with Undo. */
export async function moveThreadToGroup(input: {
  readonly key: string;
  readonly group: ThreadGroup;
  readonly setGroup: SetThreadGroup;
  readonly pin: {
    readonly remove: (ref: ScopedThreadRef) => Promise<boolean>;
    readonly restore: (ref: ScopedThreadRef) => Promise<boolean>;
  } | null;
}) {
  const { key, group, pin, setGroup } = input;
  const ref = parseScopedThreadKey(key);
  const thread = ref && readThreadShell(ref);
  if (!ref || !thread) return;
  const from = thread.group ?? null;
  if (pin && !(await pin.remove(ref))) return;
  if (!(await setGroup(ref, { from, to: group }))) {
    await pin?.restore(ref);
    return;
  }
  const title = titleOf(key) ?? "The thread";
  const toast = toastManager.add({
    type: "success",
    title: `Moved to ${group.name}`,
    description: pin ? `${title} is no longer pinned.` : title,
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        void setGroup(ref, { from: group, to: from }).then((back) => back && pin?.restore(ref));
      },
    },
  });
}

/** Custom (tkstang/thread-nesting): the thread menu's Detach, and the way back. */
export function threadNestActions(thread: {
  readonly key: string;
  readonly title: string;
  /** The thread it lists under now. */
  readonly parentKey: string | undefined;
}) {
  const { enabled, detached, placed } = useThreadNestingStore.getState();
  const startedBy = useLaunchLinksStore.getState().links[thread.key];
  // One put under a thread can list elsewhere for now, as while only one of them works.
  // One that is gone has no title, and the thread goes by who started it again.
  const place = enabled ? placed[thread.key] : undefined;
  const nestedUnder =
    thread.parentKey ?? (place !== undefined && titleOf(place) !== null ? place : undefined);
  const parentTitle = titleOf(nestedUnder ?? startedBy ?? "");
  const items: ReadonlyArray<ContextMenuItem<NestActionId>> =
    parentTitle === null
      ? []
      : nestedUnder !== undefined
        ? [{ id: "detach-thread", label: `Detach from ${parentTitle}` }]
        : enabled && detached.includes(thread.key)
          ? [{ id: "nest-thread", label: `Put back under ${parentTitle}` }]
          : [];
  return {
    items,
    handle(id: string | null): id is NestActionId {
      if (id === "nest-thread") {
        setThreadDetached(thread.key, false);
        endCircle(thread.key);
        return true;
      }
      if (id !== "detach-thread") return false;
      detachThread(thread.key, thread.title);
      return true;
    },
  };
}
