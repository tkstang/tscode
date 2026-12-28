// Custom (tkstang/needs-card)
import { newestWithNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

import type { TimelineEntry } from "~/session-logic";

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
