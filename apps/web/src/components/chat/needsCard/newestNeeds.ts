// Custom (tkstang/needs-card)
import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { readListedNeeds } from "@tscode/shared/mobile-spaces/listedNeeds";
import { newestWithNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import * as Atom from "effect/reactivity/Atom";

import type { TimelineEntry } from "~/session-logic";
import { environmentThreadDetails } from "~/state/threads";

/** The message whose needs count, of those loaded. Older pages can only add older ones. */
export const newestNeedsMessageId = (entries: ReadonlyArray<TimelineEntry>) => {
  const newest = newestWithNeeds(entries, (entry) =>
    entry.kind === "message" &&
    entry.message.role === "assistant" &&
    isFinished(entry.message.streaming, entry.projectedItem?.item.status)
      ? entry.message
      : null,
  );
  return newest?.kind === "message" ? newest.message.id : null;
};

/** One that was cut off can end in half a line. */
export const isFinished = (streaming: boolean, status: string | undefined) =>
  !streaming && (status === undefined || status === "completed");

// The panel and the reply share one read, even when the timeline has scrolled the reply away.
const listedNeedsAtom = Atom.family((key: string | null) => {
  const ref = key && parseScopedThreadKey(key);
  if (!ref) return Atom.make(null);
  const rows = environmentThreadDetails.isolatedTimelineVisibleTurnItemsAtom(ref);
  const newest = Atom.make(
    (get) =>
      newestWithNeeds(get(rows), ({ item }) =>
        item.type === "assistant_message" && isFinished(item.streaming, item.status) ? item : null,
      )?.item,
  );
  return Atom.make((get) => {
    const item = get(newest);
    if (item?.type !== "assistant_message") return null;
    return { messageId: item.messageId, listed: readListedNeeds(item.text, ref) };
  });
});

export const useListedNeeds = (key: string | null) => useAtomValue(listedNeedsAtom(key));
