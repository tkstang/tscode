// Custom (tkstang/needs-card)
import { useAtomValue } from "@effect/atom-react";
import { createListedNeedsAtom, isFinishedReply } from "@tscode/shared/mobile-spaces/listedNeeds";
import { newestWithNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

import type { TimelineEntry } from "~/session-logic";
import { environmentThreadDetails } from "~/state/threads";

/** The message whose needs count, of those loaded. Older pages can only add older ones. */
export const newestNeedsMessageId = (entries: ReadonlyArray<TimelineEntry>) => {
  const newest = newestWithNeeds(entries, (entry) =>
    entry.kind === "message" &&
    entry.message.role === "assistant" &&
    isFinishedReply(entry.message.streaming, entry.projectedItem?.item.status)
      ? entry.message
      : null,
  );
  return newest?.kind === "message" ? newest.message.id : null;
};

const listedNeedsAtom = createListedNeedsAtom((ref) =>
  environmentThreadDetails.isolatedTimelineVisibleTurnItemsAtom(ref),
);
export const useListedNeeds = (key: string | null) => useAtomValue(listedNeedsAtom(key));
