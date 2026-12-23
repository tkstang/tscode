/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox): Home's first page shows the latest reply of one thread Thomas
// picks, his chief-of-staff captain, as the bird's-eye view (Thomas, 2026-12-19, C1/C2).
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_V2_WS_METHODS, type EnvironmentId, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../../connection/runtime";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { useHome } from "./HomePage";
import { OverviewChangeMenu, useOverviewChoices } from "./HomeOverviewMenu";
import { formatAgo, latestReply } from "./homePage.logic";
import { setOverviewThread, useOverviewThread } from "./homePreferences";
import { OverviewCaptainBox } from "./OverviewCaptainBox";
import { OverviewSendSurface } from "./OverviewSendSurface";

type Reply = NonNullable<ReturnType<typeof latestReply>["reply"]>;

const replyKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  `${environmentId}:${threadId}`;

// Read only a bounded window. The quiet shell says when a run ends; no chat subscription and
// no visit mark, so reading Overview never marks the thread read.
const overviewQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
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
    return Atom.make((get) => {
      const run = get(shell)?.latestRun;
      return run ? JSON.stringify([run.runId, run.status, run.completedAt]) : null;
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

export function HomeOverviewPage() {
  const source = useOverviewThread((state) => state.thread);
  return (
    <div className="min-h-0 flex-1 scroll-pb-36 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-3 p-4">
        {source ? (
          <OverviewReply
            key={replyKey(source.environmentId, source.threadId)}
            environmentId={source.environmentId}
            threadId={source.threadId}
          />
        ) : (
          <OverviewPicker />
        )}
      </div>
    </div>
  );
}

function OverviewReply({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const home = useHome();
  const ref = scopeThreadRef(environmentId, threadId);
  const shell = useQuietThreadShell(ref);
  const query = useEnvironmentQuery(
    overviewQuery({
      environmentId,
      input: { threadId, fields: ["runs", "messages"], acceptPrunedOffWindowMessages: true },
    }),
  );
  const report = query.data ? latestReply(query.data) : null;
  const saved = useAtomValue(recentReply(replyKey(environmentId, threadId)));
  const reply = report?.reply ?? saved;
  const waiting = shell?.latestRun?.status === "waiting";
  const updating =
    !waiting &&
    ((shell?.latestRun != null && shell.latestRun.completedAt === null) ||
      (!query.error && report?.working));
  const label = home.environmentLabel(environmentId);
  const title = shell?.title ?? "the picked thread";
  return (
    <>
      <section className="min-w-0" data-custom="home-overview">
        <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2">
          <p className="mr-auto min-w-0 truncate text-xs text-muted-foreground">
            From <span className="font-medium text-foreground">{title}</span>
            {label ? ` · ${label}` : ""}
            {reply ? (
              <>
                {" · "}
                <time dateTime={reply.at}>
                  {localTime(reply.at, home.nowMs)} ({agoLabel(reply.at, home.nowMs)})
                </time>
              </>
            ) : null}
            {waiting ? " · Waiting for you" : updating ? " · Updating…" : ""}
            {reply ? " · ⌘-click a choice to answer it" : ""}
          </p>
          <OverviewChangeMenu environmentLabel={home.environmentLabel} />
          <Button
            variant="outline"
            size="compact"
            onClick={() => home.openThread(environmentId, threadId)}
          >
            Open thread
          </Button>
        </header>
        {query.error ? (
          <p role="status" className="mb-3 text-xs text-muted-foreground">
            Couldn’t load the latest reply.{" "}
            <button className="cursor-pointer underline" type="button" onClick={query.refresh}>
              Retry
            </button>
          </p>
        ) : null}
        {reply ? (
          <OverviewSendSurface
            source={{ captain: { ref, title }, runId: reply.runId, messageId: reply.messageId }}
          >
            <ChatMarkdown
              text={reply.text}
              cwd={undefined}
              environmentId={environmentId}
              threadRef={ref}
              className="text-sm"
            />
          </OverviewSendSurface>
        ) : query.error ? null : (
          <p role="status" className="text-sm text-muted-foreground">
            {query.isPending
              ? "Loading…"
              : updating
                ? "The first reply is on its way."
                : "No finished reply in recent history. Open the thread to see it."}
          </p>
        )}
      </section>
      {reply ? <OverviewCaptainBox captain={{ ref, title }} report={reply.text} /> : null}
    </>
  );
}

/** Overview's empty state: how to choose a thread, and the pinned threads on every Mac. */
function OverviewPicker() {
  const home = useHome();
  const { choices } = useOverviewChoices();
  return (
    <section className="flex flex-col gap-2 py-6" data-custom="home-overview-empty">
      <h2 className="text-sm font-medium">Pick the thread Overview shows</h2>
      <p className="text-xs text-muted-foreground">
        Overview shows that thread’s latest finished reply. Right-click any thread in the sidebar
        and choose Show on Home Overview{choices.length > 0 ? ", or pick a pinned thread here" : ""}
        .
      </p>
      {choices.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {choices.map((choice) => {
            const label = home.environmentLabel(choice.environmentId);
            return (
              <li key={replyKey(choice.environmentId, choice.threadId)}>
                <Button
                  variant="ghost"
                  size="compact"
                  className="max-w-full justify-start"
                  onClick={() =>
                    setOverviewThread({
                      environmentId: choice.environmentId,
                      threadId: choice.threadId,
                    })
                  }
                >
                  <span className="truncate">
                    {choice.title}
                    {label ? <span className="text-muted-foreground"> · {label}</span> : null}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

function agoLabel(iso: string, nowMs: number) {
  const ago = formatAgo(iso, nowMs);
  return ago === "now" ? "just now" : `${ago} ago`;
}

function localTime(iso: string, nowMs: number) {
  const date = new Date(iso);
  const today = new Date(nowMs).toDateString() === date.toDateString();
  return date.toLocaleString(
    undefined,
    today
      ? { hour: "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  );
}
