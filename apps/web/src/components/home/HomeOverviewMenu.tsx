/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox): choosing the thread Overview shows. Any thread's right-click menu
// sets it, and Overview's Change menu lists pinned threads on every Mac, whatever the sidebar's
// Filters hide (Thomas, 2026-12-20, D3).
import { useSuperpins } from "../sidebar/superpin/superpinStore";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { ChevronDownIcon } from "lucide-react";

import { useQuietThreadShell, useQuietThreadShells } from "../../state/entities";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { type OverviewThread, setOverviewThread, useOverviewThread } from "./homePreferences";

const threadKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  `${environmentId}:${threadId}`;

const sameThread = (a: OverviewThread | null, environmentId: EnvironmentId, threadId: ThreadId) =>
  a?.environmentId === environmentId && a.threadId === threadId;

type OverviewMenuId = "show-on-overview" | "remove-from-overview";

/** The sidebar thread menu's item, and a handler that reports whether it took the clicked id. */
export function threadOverviewActions(thread: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const shown = sameThread(
    useOverviewThread.getState().thread,
    thread.environmentId,
    thread.threadId,
  );
  const item: ContextMenuItem<OverviewMenuId> = shown
    ? { id: "remove-from-overview", label: "Remove report from Start" }
    : { id: "show-on-overview", label: "Show report on Start" };
  return {
    item,
    handle(id: string | null): id is OverviewMenuId {
      if (id === "show-on-overview") {
        setOverviewThread({ environmentId: thread.environmentId, threadId: thread.threadId });
        return true;
      }
      if (id === "remove-from-overview") {
        // Another window may have picked a different thread while the menu was open.
        const current = useOverviewThread.getState().thread;
        if (sameThread(current, thread.environmentId, thread.threadId)) setOverviewThread(null);
        return true;
      }
      return false;
    },
  };
}

/** Pinned threads on every connected Mac, plus the current choice when it is not pinned. */
export function useOverviewChoices() {
  const current = useOverviewThread((state) => state.thread);
  const superpins = new Set(useSuperpins((state) => state.keys));
  const pinned = useQuietThreadShells().filter(
    (thread) =>
      thread.pinnedAt != null ||
      (thread.archivedAt === null && superpins.has(threadKey(thread.environmentId, thread.id))),
  );
  const currentShell = useQuietThreadShell(
    current ? scopeThreadRef(current.environmentId, current.threadId) : null,
  );
  const listed = pinned.some((t) => sameThread(current, t.environmentId, t.id));
  const choices = [
    ...(current && !listed
      ? [
          {
            environmentId: current.environmentId,
            threadId: current.threadId,
            title: currentShell?.title ?? "Current thread",
          },
        ]
      : []),
    ...pinned.map((t) => ({ environmentId: t.environmentId, threadId: t.id, title: t.title })),
  ];
  return { current, choices };
}

export function OverviewChangeMenu(props: {
  readonly environmentLabel: (environmentId: EnvironmentId) => string | null;
}) {
  const { current, choices } = useOverviewChoices();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="outline" size="compact">
            {current ? "Change report" : "Pick report"}
            <ChevronDownIcon />
          </Button>
        }
      />
      <MenuPopup align="end">
        <MenuRadioGroup
          value={current ? threadKey(current.environmentId, current.threadId) : "none"}
          onValueChange={(value) => {
            const choice = choices.find((c) => threadKey(c.environmentId, c.threadId) === value);
            setOverviewThread(
              choice ? { environmentId: choice.environmentId, threadId: choice.threadId } : null,
            );
          }}
        >
          {choices.map((choice) => {
            const label = props.environmentLabel(choice.environmentId);
            return (
              <MenuRadioItem
                key={threadKey(choice.environmentId, choice.threadId)}
                value={threadKey(choice.environmentId, choice.threadId)}
                closeOnClick
              >
                <span className="max-w-72 truncate">
                  {choice.title}
                  {label ? <span className="text-muted-foreground"> · {label}</span> : null}
                </span>
              </MenuRadioItem>
            );
          })}
          <MenuRadioItem value="none" closeOnClick>
            None
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
