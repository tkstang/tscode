/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useAtomValue } from "@effect/atom-react";
import { needsReplyRead } from "~/replyAsks/replyAsks.logic";
import { replyAskKey, useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { liveShellEnvironmentIdsAtom } from "~/state/shell";
import { useSpaceFollow } from "../spaces/spaceFollow";
import { toastManager } from "../../ui/toast";
import { NEED_NAMES, needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import { INBOX_SORTS, type InboxSort } from "@tscode/shared/mobile-spaces/inboxSections";
import { THREAD_SORT_LABELS } from "@tscode/shared/mobile-spaces/listOrder";
import { ArrowDownUpIcon, InboxIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../../ui/menu";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../../ui/sidebar";
import { TopStatusIcon } from "../SidebarThreadRow";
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
      if (!inbox.includes(thread)) continue;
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

const INBOX_SORT_LABELS: Readonly<Record<InboxSort, string>> = {
  ...THREAD_SORT_LABELS,
  quickest: "Quickest first",
};

const NEEDS_BUTTON_CLASS =
  "flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-2xs outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Custom (tkstang/needs-kinds): shows one kind of need, and says which order the Inbox has. */
function InboxNeeds({ inbox }: { inbox: ReturnType<typeof useInbox> }) {
  const { kinds, kind, sort } = inbox;
  return (
    <li className="flex list-none flex-wrap items-center gap-1 px-2 pt-1.5">
      {kinds.map((listed) => (
        <button
          key={listed.kind}
          type="button"
          aria-pressed={listed.kind === kind}
          onClick={() => {
            clearSidebarSelection();
            inbox.setKind(listed.kind === kind ? null : listed.kind);
          }}
          className={cn(
            NEEDS_BUTTON_CLASS,
            listed.kind === kind
              ? "border-sidebar-foreground text-sidebar-foreground"
              : "border-sidebar-border text-sidebar-muted-foreground",
          )}
        >
          <span aria-hidden className={NEEDS_INPUT_INDIGO.text}>
            <TopStatusIcon icon={listed.kind} className="size-3" />
          </span>
          {`${NEED_NAMES[listed.kind]} ${listed.count}`}
        </button>
      ))}
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              aria-label={`Sort Inbox by: ${INBOX_SORT_LABELS[sort]}`}
              className={cn(
                NEEDS_BUTTON_CLASS,
                "ms-auto rounded-md border-transparent text-sidebar-muted-foreground",
              )}
            />
          }
        >
          <ArrowDownUpIcon aria-hidden className="size-3" />
          {INBOX_SORT_LABELS[sort]}
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuRadioGroup
            value={sort}
            onValueChange={(value: InboxSort) => {
              clearSidebarSelection();
              inbox.setSort(value);
            }}
          >
            {INBOX_SORTS.map((option) => (
              <MenuRadioItem key={option} value={option} closeOnClick>
                <span className="flex items-center gap-2">
                  {INBOX_SORT_LABELS[option]}
                  <MenuRadioItemIndicator className="ml-auto" />
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
    </li>
  );
}

/** Custom (tkstang/needs-kinds): under a row, its most urgent need in words, and what else it needs. */
export function InboxNeedLine(props: {
  readonly needs: EnvironmentThreadShell["replyNeeds"];
  /** Without headings that say it. */
  readonly showTime: boolean;
  /** The row's title starts after its project icon. */
  readonly oneLine: boolean;
  /** As a press on the row, so selecting and its menu work here too. */
  readonly onClick: (event: MouseEvent) => void;
  readonly onContextMenu: (event: MouseEvent) => void;
}) {
  const [need, ...others] = props.needs ?? [];
  if (need === undefined) return null;
  const facts = [
    needName(need),
    props.showTime ? need.time : null,
    need.noRush ? "no rush" : null,
    need.what.charAt(0).toUpperCase() + need.what.slice(1),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    // The row above is the button for this thread. This only widens where a pointer can press.
    <div
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
      className={cn(
        "-mt-1 mb-1 cursor-pointer pe-2.5 text-xs text-sidebar-muted-foreground",
        props.oneLine ? "ps-9" : "ps-2.5",
      )}
    >
      <p dir="auto" className="line-clamp-2">
        {facts}
      </p>
      {others.length > 0 ? <p>{`Also: ${others.map(needName).join(", ")}`}</p> : null}
    </div>
  );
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
  row: (thread: EnvironmentThreadShell, idle: boolean) => ReactNode;
}) {
  return (
    <>
      <InboxStatus inbox={inbox} threads={threads} offline={offline} />
      {inbox.sections.length > 0 ? <InboxNeeds inbox={inbox} /> : null}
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
            row(item.thread, inbox.idleKeys.has(item.key))
          ) : (
            <li key={item.key} className="px-2 pb-1 pt-4 first:pt-2">
              <h3 className="text-xs font-medium text-sidebar-muted-foreground">
                {item.title ?? (item.blocked ? "Blocked" : "Needs you")} · {item.count}
              </h3>
            </li>
          ),
        )
      )}
    </>
  );
}
