/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ContextMenuItem, ScopedThreadRef, ThreadGroup } from "@t3tools/contracts";

import { readThreadShell } from "~/state/entities";
import { toastManager } from "../../ui/toast";
import { useLaunchLinksStore } from "./launchLinks";
import {
  placeThreadUnder,
  restoreNestPlace,
  setThreadDetached,
  useThreadNestingStore,
} from "./threadNestingStore";

type NestActionId = "detach-thread" | "nest-thread";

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
        restoreNestPlace(key, before);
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
    restoreNestPlace(key, before);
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
        restoreNestPlace(key, before);
        if (moves) void setGroup(ref, { from: to, to: from });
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
  const nestedUnder = thread.parentKey ?? (enabled ? placed[thread.key] : undefined);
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
        return true;
      }
      if (id !== "detach-thread") return false;
      detachThread(thread.key, thread.title);
      return true;
    },
  };
}
