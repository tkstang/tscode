/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useAtomValue } from "@effect/atom-react";
import { needsReplyRead } from "~/replyAsks/replyAsks.logic";
import { replyAskKey, useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { useSpaceFollow } from "../spaces/spaceFollow";
import { toastManager } from "../../ui/toast";
import { InboxIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../../ui/sidebar";
import { useSidebarViewStore } from "../sidebarViewStore";
import { ALL_SPACE_ID } from "../spaces/sidebarSpaces.logic";
import type { useInbox } from "./useInbox";

export function InboxButton({ count, onToggle }: { count: number; onToggle: () => void }) {
  const open = useSidebarViewStore((s) => s.view === "inbox");
  const label = count
    ? `Sidebar Inbox, ${count} ${count === 1 ? "request" : "requests"} across all Spaces`
    : "Sidebar Inbox";
  return (
    <SidebarMenuItem className="min-w-0 *:max-w-full">
      <SharedTooltipTrigger
        label={label}
        render={
          <SidebarMenuButton
            aria-label={label}
            aria-pressed={open}
            isActive={open}
            onClick={onToggle}
            size="icon"
          >
            <InboxIcon />
            {count > 0 ? (
              <span
                aria-hidden
                className="absolute -top-0.5 right-0 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-3xs font-medium leading-none tabular-nums text-primary-foreground ring-1 ring-sidebar"
              >
                {count > 99 ? "99+" : count}
              </span>
            ) : null}
          </SidebarMenuButton>
        }
      />
    </SidebarMenuItem>
  );
}

export function undoInboxDismissal(undo: () => void) {
  const id = toastManager.add({
    type: "success",
    title: "Removed from Blocked",
    actionProps: {
      children: "Undo",
      onClick: () => {
        undo();
        toastManager.close(id);
      },
    },
  });
}

function InboxStatus({
  inbox,
  threads,
  offline,
}: {
  inbox: ReturnType<typeof useInbox>;
  threads: readonly EnvironmentThreadShell[];
  offline: number;
}) {
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const { records, shown, unavailable } = useReplyAsksStore();
  const sync = useSpaceFollow((s) => s.status);
  const messages: string[] = [];
  if (sync === "waiting" || sync === "loading") messages.push("Syncing Spaces…");
  else if (sync !== "off" && sync !== "current") messages.push("Spaces unavailable");
  if (offline > 0)
    messages.push(offline === 1 ? "1 machine offline" : `${offline} machines offline`);
  if (shown) {
    let checking = false;
    let missing = false;
    for (const thread of threads) {
      if (!inbox.checksReply(thread) || !inbox.includes(thread)) continue;
      const key = replyAskKey(thread);
      if (!needsReplyRead(thread, records[key])) continue;
      if (!live.has(thread.environmentId) || unavailable.has(key + ":" + thread.latestRun?.runId))
        missing = true;
      else checking = true;
      if (checking && missing) break;
    }
    if (checking) messages.push("Checking replies…");
    if (missing) messages.push("Some replies unavailable");
  }
  return messages.length ? (
    <li role="status" className="px-2 py-1 text-xs text-sidebar-muted-foreground">
      {messages.join(" · ")}
    </li>
  ) : null;
}

export function SidebarInbox({
  inbox,
  row,
  threads,
  offline,
}: {
  threads: readonly EnvironmentThreadShell[];
  offline: number;
  inbox: ReturnType<typeof useInbox>;
  row: (thread: EnvironmentThreadShell) => ReactNode;
}) {
  return (
    <>
      <InboxStatus inbox={inbox} threads={threads} offline={offline} />
      {!inbox.sections.length ? (
        <li
          role="status"
          className="flex flex-col items-center gap-1 px-4 py-8 text-center text-xs text-sidebar-muted-foreground"
        >
          <span className="text-sm font-medium text-sidebar-foreground">
            {inbox.id === ALL_SPACE_ID ? "Nothing needs you" : "Nothing needs you in this Space"}
          </span>
          Questions, approvals and blocked threads show up here.
        </li>
      ) : (
        inbox.sections.map((item) =>
          item.type === "thread" ? (
            row(item.thread)
          ) : (
            <li key={item.key} className="px-2 pb-1 pt-4 first:pt-2">
              <h3 className="text-xs font-medium text-sidebar-muted-foreground">
                {item.blocked ? "Blocked" : "Needs you"} · {item.count}
              </h3>
            </li>
          ),
        )
      )}
    </>
  );
}
