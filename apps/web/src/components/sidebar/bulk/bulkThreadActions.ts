/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/bulk-send): what the sidebar's thread menus add, one thread or several.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { isUnreadThread, markThreads } from "./bulkRead";
import type { SendSource } from "./bulkSend.logic";
import { openBulkSend } from "./bulkSendStore";

export function sendMessageTo(threads: ReadonlyArray<EnvironmentThreadShell>, source: SendSource) {
  openBulkSend(
    threads.map((thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))),
    source,
  );
}

type BulkThreadMenuId = "send-message" | "mark-read";

export function bulkThreadActions(threads: ReadonlyArray<EnvironmentThreadShell>) {
  const unread = threads.filter(isUnreadThread);
  const several = threads.length > 1;
  const sendItem: ContextMenuItem<BulkThreadMenuId> = {
    id: "send-message",
    label: several ? `Send message (${threads.length})…` : "Send message…",
  };
  const readItems: ReadonlyArray<ContextMenuItem<BulkThreadMenuId>> =
    unread.length === 0 ? [] : [{ id: "mark-read", label: `Mark read (${unread.length})` }];
  return {
    sendItem,
    readItems,
    handle(id: string | null): id is BulkThreadMenuId {
      if (id === "send-message") sendMessageTo(threads, "threads");
      else if (id === "mark-read") {
        void markThreads(unread, "Read");
        clearSidebarSelection();
      } else return false;
      return true;
    },
  };
}
