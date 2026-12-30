/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import type { NeedSnoozeEntry } from "@tscode/shared/mobile-spaces/needSnoozes";

import { formatDateTimeTimestamp } from "~/timestampFormat";
import { getClientSettings, useClientSettings } from "~/hooks/useSettings";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { Button } from "../../ui/button";
import { toastManager } from "../../ui/toast";
import { setSpaceSnooze, useNeedSnoozes } from "./needSnoozeStore";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

function deadline(until: number, format: TimestampFormat) {
  const iso = new Date(until).toISOString();
  return isIndefiniteSnooze(iso) ? null : formatDateTimeTimestamp(iso, format);
}

export function spaceSnoozeLabel(until: number, format: TimestampFormat) {
  const time = deadline(until, format);
  return time ? "Snoozed until " + time : "Snoozed indefinitely";
}

export function changeSpaceSnooze(
  id: string,
  until: number | null,
  expected: NeedSnoozeEntry | undefined,
) {
  const find = () =>
    useSidebarSpacesStore.getState().spaces.find((space) => space.id === id && !space.temporary);
  const space = find();
  if (!space) return;
  const entry = setSpaceSnooze(id, until, expected);
  if (!entry) return;
  const toast = toastManager.add({
    type: "success",
    title: space.name + (until ? " snoozed" : " is awake"),
    ...(until ? { description: spaceSnoozeLabel(until, getClientSettings().timestampFormat) } : {}),
    actionProps: {
      children: "Undo",
      onClick: () => {
        if (find())
          setSpaceSnooze(
            id,
            typeof expected?.choice === "number" && expected.choice > Date.now()
              ? expected.choice
              : null,
            entry,
          );
        toastManager.close(toast);
      },
    },
  });
}

export function SpaceSnoozeLine({ id, onClose }: { id: string; onClose?: () => void }) {
  const format = useClientSettings((s) => s.timestampFormat);
  const until = useNeedSnoozes((state) => state.active.get(id));
  const entry = useNeedSnoozes((state) => state.document.entries["space:" + id]);
  const permanent = useSidebarSpacesStore((state) =>
    state.spaces.some((space) => space.id === id && !space.temporary),
  );
  if (!until || !permanent) return null;
  const time = deadline(until, format);
  return (
    <div className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">
        {time ? (
          <>
            Snoozed until <span className="inline-block">{time}</span>
          </>
        ) : (
          "Snoozed indefinitely"
        )}
      </span>
      <Button
        data-space-row=""
        size="micro"
        variant="secondary"
        onClick={() => {
          onClose?.();
          changeSpaceSnooze(id, null, entry);
        }}
      >
        Wake
      </Button>
    </div>
  );
}
