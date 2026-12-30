// custom: a bounded read without visiting the thread or starting a chat subscription (tkstang/automation-runs)
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { boundedSnapshotProjection } from "@t3tools/shared/orchestrationV2BoundedSnapshot";
import { restoreHistoryPageBodies } from "@t3tools/shared/orchestrationV2DedupedBodies";
import * as Effect from "effect/Effect";
import {
  executeConnectedEnvironmentHttpRequest,
  withOrchestrationProtocolHeader,
} from "./environmentHttpAuth.ts";

export const readAutomationHistory = Effect.fn("automationHistory.read")(function* (input: {
  threadId: ThreadId;
  cursor: string | null;
  throughEntryId?: string;
}) {
  const params = { threadId: input.threadId };
  const query = { dedupeBodies: "1", compactIds: "1", compactItemBodies: "1" };
  if (input.cursor === null) {
    // The first window supplies the real cursor. Deferring whole turns would also hide their replies.
    const endpoint = {
      params,
      query: { ...query, compactTurnItems: "1", pruneOffWindowMessages: "1", deferWork: "1" },
    };
    const snapshot = yield* executeConnectedEnvironmentHttpRequest({
      group: "orchestration",
      method: "GET",
      timeoutMs: 60_000,
      url: (urls) => urls.threadBoundedSnapshot(endpoint),
      request: ({ client, headers }) =>
        client.threadBoundedSnapshot({
          ...endpoint,
          headers: withOrchestrationProtocolHeader(headers),
        }),
    });
    return {
      detached: false,
      items: boundedSnapshotProjection(snapshot).visibleTurnItems,
      nextCursor: snapshot.hasMoreHistory ? snapshot.historyCursor : null,
    };
  }
  const endpoint = {
    params,
    query: {
      ...query,
      cursor: input.cursor,
      view: "conversation" as const,
      ...(input.throughEntryId ? { throughEntryId: input.throughEntryId, detach: "1" } : {}),
    },
  };
  const page = yield* executeConnectedEnvironmentHttpRequest({
    group: "orchestration",
    method: "GET",
    timeoutMs: 60_000,
    url: (urls) => urls.threadHistoryPage(endpoint),
    request: ({ client, headers }) =>
      client.threadHistoryPage({ ...endpoint, headers: withOrchestrationProtocolHeader(headers) }),
  });
  return {
    detached: page.detached === true,
    items: restoreHistoryPageBodies(page).items,
    nextCursor: page.hasMoreHistory ? page.nextCursor : null,
  };
});
