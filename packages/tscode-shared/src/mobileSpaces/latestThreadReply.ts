// Custom (tkstang/captains-list): shared by Overview and both Captains lists.
import type { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";

// Overview shows the answer of the latest finished run. A reply written mid-run, or a run that
// failed or was interrupted, never replaces the last report. A stop hook can make the agent go on
// after its report; T3 marks what came before as an answer, so both are kept. A message sent
// mid-run starts over, as a new run would. Without turn items only the closing message counts.
export function latestReply(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "turnItems">,
) {
  const runs = [...projection.runs].sort((a, b) => b.ordinal - a.ordinal);
  const newest = runs[0];
  const working = newest !== undefined && newest.completedAt === null && !newest.queueHeld;
  const answers = new Set(
    projection.turnItems.flatMap((item) =>
      item.type === "assistant_message" && item.phase === "final_answer" ? [item.messageId] : [],
    ),
  );
  for (const run of runs) {
    if (run.status !== "completed" || !run.completedAt) continue;
    const messages = projection.messages.filter((m) => m.runId === run.id && !m.streaming);
    const closing = messages.findLast((m) => m.role === "assistant");
    const asked = messages.findLastIndex((m) => m.role === "user");
    const parts = messages
      .filter((m, index) => m === closing || (index > asked && answers.has(m.id)))
      .map((m) => ({ messageId: m.id, text: m.text.trim() }))
      .filter((part) => part.text !== "");
    if (parts.length === 0) continue;
    return {
      working,
      reply: {
        at: DateTime.formatIso(run.completedAt),
        runId: run.id,
        parts,
        text: parts.map((part) => part.text).join("\n\n"),
      },
    };
  }
  return { working, reply: null };
}

type Reply = NonNullable<ReturnType<typeof latestReply>["reply"]>;

// Work after a report can push it out of the window while the run's closing message stays.
export const fullerReply = (reply: Reply, saved: Reply | null) =>
  saved?.runId === reply.runId && saved.parts.length > reply.parts.length ? saved : reply;

export const replyKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  `${environmentId}:${threadId}`;

// Read only a bounded window. The quiet shell says when a run ends; no chat subscription and
// no visit mark, so reading a reply never marks the thread read.
export function createLatestReplyReader<R, E>(
  connectionAtomRuntime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
  quietThreadShellAtom: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadShell | null>,
) {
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
      const shell = quietThreadShellAtom(scopeThreadRef(environmentId, input.threadId));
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

  return {
    recentReply,
    query: ({ environmentId, threadId }: ScopedThreadRef) =>
      latestReplyQuery({
        environmentId,
        input: {
          threadId,
          fields: ["runs", "messages", "turnItems"],
          acceptPrunedOffWindowMessages: true,
        },
      }),
  };
}
