// Custom (tkstang/home-inbox, tkstang/captains-list): one thread's latest finished reply, for
// Home's Overview and the sidebar's Captains. Both read the same request.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type EnvironmentId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../../connection/runtime";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";
import { latestReply } from "./homePage.logic";

type Reply = NonNullable<ReturnType<typeof latestReply>["reply"]>;

export const replyKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  `${environmentId}:${threadId}`;

// Read only a bounded window. The quiet shell says when a run ends; no chat subscription and
// no visit mark, so reading a reply never marks the thread read.
const latestReplyQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "home-overview",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 0,
  idleTtlMs: 0,
  onAnswer: ({ environmentId, input }, projection, registry) =>
    Effect.sync(() => {
      const { reply } = latestReply(projection);
      if (reply) registry.set(recentReply(replyKey(environmentId, input.threadId)), reply);
    }),
  refreshTrigger: ({ environmentId, input }) => {
    const shell = environmentThreadShells.quietThreadShellAtom(
      scopeThreadRef(environmentId, input.threadId),
    );
    // Keeps the last finished run while the next one is going: only an end can bring a new reply.
    return Atom.make((get): string | null => {
      const run = get(shell)?.latestRun;
      return run?.completedAt
        ? JSON.stringify([run.runId, run.status, run.completedAt])
        : Option.getOrNull(get.self<string | null>());
    });
  },
});

// A long run can push the last reply out of the server's bounded window. Keep the parsed reply.
const recentReply = Atom.family((key: string) =>
  Atom.make<Reply | null>(null).pipe(
    Atom.setIdleTTL(15 * 60_000),
    Atom.withLabel(`home-overview-reply:${key}`),
  ),
);

export function useLatestThreadReply({ environmentId, threadId }: ScopedThreadRef) {
  const query = useEnvironmentQuery(
    latestReplyQuery({
      environmentId,
      input: { threadId, fields: ["runs", "messages"], acceptPrunedOffWindowMessages: true },
    }),
  );
  const report = query.data ? latestReply(query.data) : null;
  const saved = useAtomValue(recentReply(replyKey(environmentId, threadId)));
  return { query, reply: report?.reply ?? saved, working: report?.working === true };
}
