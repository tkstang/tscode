/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { FunnelIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { setBlockedThreadsShown, useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { SidebarEnvironmentFilter } from "../SidebarEnvironmentFilter";
import { Checkbox } from "../../ui/checkbox";
import { useHideMates } from "../captains/useSidebarTeams";
import type { useInbox } from "./useInbox";

export function InboxFilters({
  inbox,
  machines,
}: {
  inbox: Pick<
    ReturnType<typeof useInbox>,
    "allBlocked" | "setAllBlocked" | "showIdle" | "setShowIdle"
  >;
  machines: Omit<ComponentProps<typeof SidebarEnvironmentFilter>, "label" | "selectedCount">;
}) {
  const shown = useReplyAsksStore((state) => state.shown);
  // custom: (tkstang/captain-team)
  const hideMates = useHideMates();
  const selected = machines.environments.filter(
    (env) => !machines.excludedEnvironmentIds.has(env.environmentId),
  );
  const filtered = selected.length !== machines.environments.length;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label="Inbox filters"
            className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        {filtered ? `${selected.length} of ${machines.environments.length}` : null}
        <FunnelIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverPopup align="end" padding="none" aria-label="Inbox filters">
        <div className="flex w-64 flex-col gap-2 p-3 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={inbox.showIdle}
              onCheckedChange={(value) => inbox.setShowIdle(value === true)}
            />
            Show idle threads
          </label>
          <p className="text-xs text-muted-foreground">
            Threads that are not settled, not working and need nothing from you. They list last.
          </p>
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={shown}
              onCheckedChange={(value) => setBlockedThreadsShown(value === true)}
            />
            Show blocked in Needs you
          </label>
          {hideMates ? (
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={hideMates.hidden}
                onCheckedChange={(value) => hideMates.setHidden(value === true)}
              />
              Hide captains’ mates
            </label>
          ) : null}
          {shown ? (
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={inbox.allBlocked}
                onCheckedChange={(value) => inbox.setAllBlocked(value === true)}
              />
              In All, include guesses
            </label>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {shown && !inbox.allBlocked
              ? "In All, a blocked thread appears when its reply says what it needs, or when it is a captain. The others are guesses from the wording. Pick a Space to see its own."
              : shown
                ? "Blocked threads also list in Needs you, in the regular thread list."
                : "Blocked threads stay out of Needs you too. In the regular thread list, their icons still say what they need."}
          </p>
        </div>
        {machines.environments.length > 1 || filtered ? (
          <SidebarEnvironmentFilter
            {...machines}
            label="Environments"
            selectedCount={selected.length}
          />
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
