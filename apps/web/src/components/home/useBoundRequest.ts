// Custom (tkstang/sidebar-answer, tkstang/inbox-list): ties an answer card to one request, for the
// sidebar's popover and Home's Inbox. A request that takes its place never shows in its card.
import { useAtomValue } from "@effect/atom-react";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { useState } from "react";

import { environmentThreadDetails, useEnvironmentThread } from "../../state/threads";
import { answerableRequests } from "../sidebar/answer/sidebarAnswer.logic";
import { useRequestSend, useRequestUnconfirmed } from "./RequestCards";

/** `keepSent` leaves the card up once its answer is taken, for a surface that fades out with it. */
export function useBoundRequest(
  threadRef: ScopedThreadRef,
  requestId: RuntimeRequestId,
  keepSent = false,
) {
  const state = useEnvironmentThread(threadRef.environmentId, threadRef.threadId);
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const projection = Option.getOrNull(state.data);
  const requests = answerableRequests(pending);
  const current = requests.find((entry) => entry.request.requestId === requestId) ?? null;
  const [lastSeen, setLastSeen] = useState(current);
  if (current !== null && current !== lastSeen && current.request !== lastSeen?.request)
    setLastSeen(current);
  const send = useRequestSend(threadRef, requestId);
  const unconfirmed = useRequestUnconfirmed(threadRef, requestId);
  const record = projection?.runtimeRequests.find((request) => request.id === requestId);
  const closed = record ? record.status !== "pending" : state.status === "deleted";
  return {
    /** The request while it is pending. */
    current,
    // While its answer is on its way the card stays, though the request may already have closed.
    card: send === "sending" || (send === "sent" && keepSent) ? lastSeen : send ? null : current,
    closed,
    /** Everything the thread asks now. */
    requests,
    /** What to say in place of the card. */
    note:
      send === "sent"
        ? "Answered."
        : closed && unconfirmed
          ? "This request is closed. Your answer may have arrived before the connection was lost."
          : closed
            ? record?.status === "resolved"
              ? "Already answered somewhere else. Nothing was sent from here."
              : "No longer waiting for this answer. Nothing was sent from here."
            : Option.isSome(state.error)
              ? "Couldn’t load this thread."
              : "Loading…",
  };
}
