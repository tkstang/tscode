/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import { readThreadShell } from "~/state/entities";
import { toastManager } from "../../ui/toast";
import { useLaunchLinksStore } from "./launchLinks";
import { openNestDialog } from "./NestDialogs";
import {
  placeThreadUnder,
  removeNestPlace,
  restoreNestPlace,
  setThreadDetached,
  useThreadNestingStore,
} from "./threadNestingStore";

type NestActionId = "detach-thread" | "nest-thread" | "nest-under";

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

/** How to take a thread's pin away, and put it back. False when that failed, which it reports. */
interface PinChange {
  readonly remove: (ref: ScopedThreadRef) => Promise<boolean>;
  readonly restore: (ref: ScopedThreadRef) => Promise<boolean>;
}

/** Returns what undoes it, or null when it couldn't. */
async function nestOne(
  { key, pin }: { readonly key: string; readonly pin: PinChange | null },
  parentKey: string,
  setGroup: SetThreadGroup,
): Promise<(() => void) | null> {
  const ref = parseScopedThreadKey(key);
  const parentRef = parseScopedThreadKey(parentKey);
  const thread = ref && readThreadShell(ref);
  const parent = parentRef && readThreadShell(parentRef);
  if (!ref || !thread || !parent) return null;
  if (pin && !(await pin.remove(ref))) return null;
  const before = useThreadNestingStore.getState();
  placeThreadUnder(key, parentKey);
  const [from, to] = [thread.group ?? null, parent.group ?? null];
  const moves = from?.id !== to?.id;
  if (moves && !(await setGroup(ref, { from, to }))) {
    // Unless it was detached or put elsewhere while the server answered.
    if (useThreadNestingStore.getState().placed[key] === parentKey) putBack(key, before);
    await pin?.restore(ref);
    return null;
  }
  return () => {
    putBack(key, before);
    void (async () => {
      if (!moves || (await setGroup(ref, { from: to, to: from }))) await pin?.restore(ref);
    })();
  };
}

/**
 * Lists threads under another, in that one's group, with one Undo. A pinned one loses its pin first,
 * so ask before. `setGroup` reports its failures.
 */
export async function nestThreadsUnder(input: {
  readonly threads: ReadonlyArray<{ readonly key: string; readonly pin: PinChange | null }>;
  readonly parentKey: string;
  /** Why it doesn't list there yet, if so. */
  readonly later: string | null;
  readonly setGroup: SetThreadGroup;
}) {
  const { threads, parentKey, setGroup } = input;
  const undos: Array<() => void> = [];
  // One after the other: each place counts on the ones before it.
  for (const thread of threads) {
    const undo = await nestOne(thread, parentKey, setGroup);
    if (undo) undos.push(undo);
  }
  if (undos.length === 0) return;
  const parentTitle = titleOf(parentKey) ?? "the thread";
  const unpinned = threads.some(({ pin }) => pin !== null) ? "Without its pin." : null;
  const description = [unpinned, input.later].filter(Boolean).join(" ");
  const toast = toastManager.add({
    type: "success",
    title:
      threads.length === 1
        ? `Nested under ${parentTitle}`
        : `Nested ${undos.length} threads under ${parentTitle}`,
    ...(description === "" ? {} : { description }),
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        for (const undo of undos.toReversed()) undo();
      },
    },
  });
}

/** Custom (tkstang/group-nesting): moves a thread to a group, without its pin if so asked, with Undo. */
export async function moveThreadToGroup(input: {
  readonly key: string;
  readonly group: ThreadGroup;
  readonly setGroup: SetThreadGroup;
  readonly pin: PinChange | null;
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

export const NEW_SUBGROUP_LABEL = "New subgroup…";
export const nestUnderLabel = ({ pinned }: { readonly pinned: number }) =>
  pinned > 0 ? "Unpin and nest under…" : "Nest under…";

/** Custom (tkstang/thread-nesting): the thread menu's Nest under… and Detach, and the way back. */
export function threadNestActions(thread: {
  readonly key: string;
  readonly title: string;
  /** The thread it lists under now. */
  readonly parentKey: string | undefined;
  /** What Nest under… opens with, or null where it can't nest. */
  readonly nestUnder: Parameters<typeof openNestDialog>[0] | null;
}) {
  const { enabled, detached, placed } = useThreadNestingStore.getState();
  const startedBy = useLaunchLinksStore.getState().links[thread.key];
  // One put under a thread can list elsewhere for now, as while only one of them works.
  // One that is gone has no title, and the thread goes by who started it again.
  const place = enabled ? placed[thread.key] : undefined;
  const nestedUnder =
    thread.parentKey ?? (place !== undefined && titleOf(place) !== null ? place : undefined);
  const parentTitle = titleOf(nestedUnder ?? startedBy ?? "");
  const { nestUnder } = thread;
  const backItems: ReadonlyArray<ContextMenuItem<NestActionId>> =
    parentTitle === null
      ? []
      : nestedUnder !== undefined
        ? [{ id: "detach-thread", label: `Detach from ${parentTitle}` }]
        : enabled && detached.includes(thread.key)
          ? [{ id: "nest-thread", label: `Put back under ${parentTitle}` }]
          : [];
  const underItems: ReadonlyArray<ContextMenuItem<NestActionId>> =
    nestUnder?.kind === "nest"
      ? [
          {
            id: "nest-under",
            label: nestUnderLabel(nestUnder),
          },
        ]
      : [];
  return {
    items: [...underItems, ...backItems],
    handle(id: string | null): id is NestActionId {
      if (id === "nest-under") {
        if (nestUnder) openNestDialog(nestUnder);
        return true;
      }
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
