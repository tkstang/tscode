// Custom (tkstang/home-inbox, tkstang/captains-list): one thread's latest finished reply, for
// Home's Overview and the sidebar's Captains. Both read the same request.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../../connection/runtime";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";
import { latestReply } from "./homePage.logic";

type Reply = NonNullable<ReturnType<typeof latestReply>["reply"]>;

// Work after a report can push it out of the window while the run's closing message stays.
const fullerReply = (reply: Reply, saved: Reply | null) =>
  saved?.runId === reply.runId && saved.parts.length > reply.parts.length ? saved : reply;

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
      const recent = recentReply(replyKey(environmentId, input.threadId));
      if (reply) registry.set(recent, fullerReply(reply, registry.get(recent)));
    }),
  refreshTrigger: ({ environmentId, input }) => {
    const shell = environmentThreadShells.quietThreadShellAtom(
      scopeThreadRef(environmentId, input.threadId),
    );
    // Also when a run starts: a queued message's run replaces the finished one here at once, so
    // waiting for an end would miss the reply that just came.
    return Atom.make((get) => {
      const run = get(shell)?.latestRun;
      return run ? JSON.stringify([run.runId, run.completedAt]) : null;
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
      input: {
        threadId,
        fields: ["runs", "messages", "turnItems"],
        acceptPrunedOffWindowMessages: true,
      },
    }),
  );
  const report = query.data ? latestReply(query.data) : null;
  const saved = useAtomValue(recentReply(replyKey(environmentId, threadId)));
  const reply = report?.reply ? fullerReply(report.reply, saved) : saved;
  return { query, reply, working: report?.working === true };
}
