/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ContextMenuItem } from "@t3tools/contracts";

import { readThreadShell } from "~/state/entities";
import { toastManager } from "../../ui/toast";
import { useLaunchLinksStore } from "./launchLinks";
import { setThreadDetached, useThreadNestingStore } from "./threadNestingStore";

type NestActionId = "detach-thread" | "nest-thread";

const titleOf = (key: string) => {
  const ref = parseScopedThreadKey(key);
  const title = ref && readThreadShell(ref)?.title.trim();
  if (!title) return null;
  return title.length > 40 ? `${title.slice(0, 39)}…` : title;
};

/** Custom (tkstang/thread-nesting): the thread menu's Detach, and the way back. */
export function threadNestActions(thread: {
  readonly key: string;
  readonly title: string;
  /** The thread it lists under now. */
  readonly parentKey: string | undefined;
}) {
  const { enabled, detached } = useThreadNestingStore.getState();
  const startedBy = useLaunchLinksStore.getState().links[thread.key];
  const parentTitle = titleOf(thread.parentKey ?? startedBy ?? "");
  const items: ReadonlyArray<ContextMenuItem<NestActionId>> =
    parentTitle === null
      ? []
      : thread.parentKey !== undefined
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
      setThreadDetached(thread.key, true);
      const toast = toastManager.add({
        type: "success",
        title: "Detached",
        description: `${thread.title} lists by itself on this device.`,
        actionProps: {
          children: "Undo",
          onClick: () => {
            setThreadDetached(thread.key, false);
            toastManager.close(toast);
          },
        },
      });
      return true;
    },
  };
}
