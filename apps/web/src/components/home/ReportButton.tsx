/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";

import { useQuietThreadShell } from "../../state/entities";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { useHome } from "./HomePage";
import { Dialog, DialogPopup, DialogTitle, DialogTrigger } from "../ui/dialog";
import { formatAgo } from "./homePage.logic";
import type { OverviewThread } from "./homePreferences";
import { useLatestThreadReply } from "./latestThreadReply";
import { OverviewCaptainBox } from "./OverviewCaptainBox";
import { OverviewSendSurface } from "./OverviewSendSurface";

export function ReportButton({
  thread,
  title,
  picked = false,
}: {
  thread: OverviewThread;
  title: string;
  picked?: boolean;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={<Button size="compact" variant={picked ? "outline" : "ghost"} />}
        aria-label={`Latest reply from ${title}`}
      >
        {picked ? <span className="max-w-48 truncate">{title}</span> : "Latest reply"}
      </DialogTrigger>
      <DialogPopup className="max-w-6xl">
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto scroll-pb-36 p-4">
          <DialogTitle>
            <span className="block truncate pe-10">{title}</span>
          </DialogTitle>
          <ReportReply {...thread} />
        </div>
      </DialogPopup>
    </Dialog>
  );
}

function ReportReply({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const home = useHome();
  const ref = scopeThreadRef(environmentId, threadId);
  const shell = useQuietThreadShell(ref);
  const { query, reply, working } = useLatestThreadReply(ref);
  const waiting = shell?.latestRun?.status === "waiting";
  const updating =
    !waiting &&
    ((shell?.latestRun != null && shell.latestRun.completedAt === null) ||
      (!query.error && working));
  const label = home.environmentLabel(environmentId);
  const title = shell?.title ?? "the picked thread";
  return (
    <>
      <section className="min-w-0" data-custom="home-overview">
        <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2">
          <p className="mr-auto min-w-0 truncate text-xs text-muted-foreground">
            {label ?? "Latest reply"}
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
          <OverviewSendSurface source={{ captain: { ref, title }, runId: reply.runId }}>
            <div className="flex flex-col gap-3">
              {reply.parts.map((part) => (
                // A quote points at one message, so each part is its own citation source.
                <div
                  key={part.messageId}
                  data-assistant-citation-source={part.messageId}
                  data-assistant-citation-environment={environmentId}
                  data-assistant-citation-thread={threadId}
                >
                  <ChatMarkdown
                    text={part.text}
                    cwd={undefined}
                    environmentId={environmentId}
                    threadRef={ref}
                    className="text-sm"
                  />
                </div>
              ))}
            </div>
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
