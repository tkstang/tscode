/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox, tkstang/inbox-list): the Inbox's reader. It subscribes only the
// selected thread, answers the one request its row stands for, and takes a reply where one helps.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadErrorText } from "@t3tools/client-runtime/state/threads";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { useMessages } from "gt-react";
import * as Option from "effect/Option";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef } from "react";

import { cn } from "../../lib/utils";
import { environmentThreadDetails, useEnvironmentThread } from "../../state/threads";
import { textDirection } from "../../textDirection";
import ChatMarkdown from "../ChatMarkdown";
import { answerableRequests, canAnswerInPlace } from "../sidebar/answer/sidebarAnswer.logic";
import { Button } from "../ui/button";
import { MenuShortcut } from "../ui/menu";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { NeedsYouPanel } from "../../needsYou/NeedsYouPanel";
import {
  type InboxReason,
  type InboxRow,
  replyOfRun,
  replyUpToRun,
  stopReason,
  type ThreadInboxRow,
} from "./homeInbox.logic";
import type { RowActions } from "./HomeInboxActions";
import { useInboxMeta } from "./HomeInboxList";
import { admitInboxArrivals, finishInboxRow, stepInbox } from "./homeInboxPass";
import type { PassRow } from "./homeInboxPass.logic";
import { RecapBox, type ShownRecap } from "./HomeRecap";
import { InboxMark, useInboxStatus } from "./homeInboxStatus";
import { useHome } from "./HomePage";
import { useReplyDraft } from "./homeReplyDraft";
import { HomeReplyBox, UnsentReplies } from "./HomeReplyBox";
import { sendToThread } from "./overviewSend";
import { QUESTION_CARD, STOPPED_CARD } from "./homeStatusColors";
import {
  ApprovalCard,
  QuestionCard,
  type RequestCardKeys,
  type RequestSendOutcome,
  UnsentDraft,
} from "./RequestCards";
import { useBoundRequest } from "./useBoundRequest";

const MESSAGE_SENT = "Message sent";

const isShown = (rowId: string) =>
  document.querySelector(`[data-inbox-preview="${CSS.escape(rowId)}"]`) !== null;

/** Says a send went wrong when its row is no longer in the reader to say it. */
function reportUnseen(row: ThreadInboxRow, description: string) {
  if (isShown(row.id)) return;
  toastManager.add(
    stackedThreadToast({ type: "error", title: `Response to “${row.title}”`, description }),
  );
}

/** The frame every row's preview shares: its title, where it is from, its actions and its body. */
function InboxPreviewFrame(props: {
  readonly entry: PassRow;
  readonly actions: ReactNode;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}) {
  const { row, outcome } = props.entry;
  const status = useInboxStatus(row, outcome);
  const metaOf = useInboxMeta();
  const ref = useRef<HTMLElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a finished row takes its focused control with it; without this, focus and the reading place fall back to the top of the page
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <article
      ref={ref}
      tabIndex={-1}
      aria-label={row.title}
      data-inbox-preview={row.id}
      data-custom="home-inbox-preview"
      className="flex min-h-0 flex-1 flex-col outline-none"
      onKeyDown={(event) => {
        // Esc leaves a text field, so the Inbox's keys work again. Its draft stays.
        if (event.key !== "Escape" || !(event.target instanceof HTMLElement)) return;
        // The questions keep the Inbox's keys out as a text field does.
        if (
          !(event.target instanceof HTMLTextAreaElement) &&
          event.target.closest("[data-needs-you-panel]") === null
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        ref.current?.focus({ preventScroll: true });
      }}
    >
      <header className="flex shrink-0 flex-col gap-3 p-4 pb-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold" dir={textDirection(row.title)}>
              {row.title}
            </h2>
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="truncate">{metaOf(row)}</span>
              <InboxMark status={status} />
              <span className={cn("shrink-0", status.className)}>{status.label}</span>
            </p>
          </div>
          <Button variant="ghost" size="compact" onClick={() => stepInbox(-1)}>
            <ChevronLeftIcon />
            <span className="sr-only">Previous</span>
            <MenuShortcut>K</MenuShortcut>
          </Button>
          <Button variant="ghost" size="compact" onClick={() => stepInbox(1)}>
            Skip
            <ChevronRightIcon />
            <MenuShortcut>J</MenuShortcut>
          </Button>
        </div>
        {props.actions}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-4 md:overflow-y-auto">
        {props.children}
      </div>
      {props.footer ? (
        <div className="flex shrink-0 flex-col gap-3 border-t p-4 empty:hidden">{props.footer}</div>
      ) : null}
    </article>
  );
}

export function HomeInboxPreview(props: {
  readonly entry: PassRow & { readonly row: ThreadInboxRow };
  readonly rowActions: RowActions | null;
  /** Work of the thread that the list doesn't show yet. */
  readonly newer: InboxRow | null;
  /** Custom (tkstang/home-recaps): the recap of what this row stands for, while there is one. */
  readonly recap: ShownRecap | null;
  readonly actions: ReactNode;
  readonly keysRef: Ref<RequestCardKeys | null>;
}) {
  const { rowActions, recap } = props;
  const { row, outcome } = props.entry;
  const messages = useMessages();
  const home = useHome();
  const ref = scopeThreadRef(row.environmentId, row.threadId);
  const state = useEnvironmentThread(row.environmentId, row.threadId);
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const projection = Option.getOrNull(state.data);
  const pendingIds = new Set<string>(
    answerableRequests(pending).map(({ request }) => request.requestId),
  );
  const { reason } = row;
  const asksNewer = props.newer?.kind === "thread" && props.newer.questions !== undefined;
  // A result shows its own run's reply. An older one could read as if it were new.
  const ofRun = reason === "finished" || reason === "blocked" || row.group === "kept";
  const latest =
    projection &&
    (reason === null
      ? projection.messages.findLast((message) => message.role === "assistant")
      : (replyUpToRun(projection, row.runId) ?? { text: "", streaming: false }));
  const reply =
    projection === null
      ? null
      : ofRun
        ? {
            text:
              replyOfRun(projection, row.runId, row.reportAt)?.text ??
              // A question can be open while its thread works on, before there is a reply.
              (row.questions === undefined ? "" : (latest?.text ?? "")),
            streaming: false,
          }
        : latest
          ? { text: latest.text, streaming: latest.streaming }
          : null;
  const stopped = stopReason(row, rowActions?.superseded ?? true);

  const { text: draft } = useReplyDraft(row.id);
  // An open question lists the row again after a message, so a second one can be half written.
  const replyBox = (placeholder: string) =>
    outcome === MESSAGE_SENT && draft === "" ? null : (
      <HomeReplyBox
        steps={recap?.recap.nextSteps ?? []}
        row={row}
        placeholder={placeholder}
        canReply={rowActions?.canReply ?? false}
        asDrawn={rowActions?.asDrawn ?? (() => false)}
        superseded={rowActions?.superseded ?? true}
        onSendEnd={(sent) => {
          if (sent === "sent")
            finishInboxRow(row.id, {
              label: MESSAGE_SENT,
              // A message closes no question, so the row lists on until its agent does.
              holds: row.questions === undefined,
              sent: true,
            });
          else
            reportUnseen(
              row,
              sent === "failed"
                ? "The message wasn’t sent. Its text is still there."
                : "T3 didn’t confirm it. Check the thread before sending again.",
            );
        }}
      />
    );
  const onAnswered = (sent: RequestSendOutcome) => {
    if (!sent.ok) {
      reportUnseen(row, sent.message);
      return;
    }
    const label =
      sent.decision === undefined
        ? "Answered"
        : sent.decision === "decline"
          ? "Declined"
          : sent.decision === "cancel"
            ? "Cancelled"
            : "Approved";
    finishInboxRow(row.id, { label, holds: true, sent: true });
  };

  return (
    <InboxPreviewFrame
      entry={props.entry}
      actions={props.actions}
      // One place for both: a result can turn out to be Blocked while a reply is being typed.
      footer={
        <>
          {/* custom: what its agent asked with needs_you, as in the thread (tkstang/home-needs-you) */}
          <NeedsYouPanel
            detached
            threadRef={ref}
            // What it asked since belongs to its newer row, or an answer would finish this one.
            reply={
              rowActions?.canReply === true && !asksNewer
                ? { send: (text, id) => sendToThread(ref, text, id), edit: () => false }
                : null
            }
            onOpenThread={(threadId, environmentId) =>
              home.openThread(environmentId ?? row.environmentId, threadId)
            }
            onAllAnswered={() => {
              // A result can show questions of the threads under it, and is still unread itself.
              if (row.questions !== undefined)
                finishInboxRow(row.id, { label: "Answered", holds: true, sent: true });
            }}
          />
          {reason === "finished"
            ? replyBox("Reply to this result")
            : reason === "blocked"
              ? replyBox("Reply")
              : null}
        </>
      }
    >
      {props.newer !== null ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          This thread has newer work.
          <Button
            variant="outline"
            size="compact"
            onClick={() => admitInboxArrivals(new Set([row.key]))}
          >
            Show it here
          </Button>
        </p>
      ) : null}
      {/* Only once the thread has loaded, so a reconnect never shows a draft as dropped. */}
      {projection === null ? null : <UnsentDraft threadRef={ref} pendingIds={pendingIds} />}
      <UnsentReplies row={row} />
      {recap === null ? null : <RecapBox row={row} shown={recap} />}
      {row.requestId !== null ? (
        <RequestPane
          row={row}
          requestId={row.requestId}
          keysRef={props.keysRef}
          onAnswered={onAnswered}
        />
      ) : outcome === null && reason !== null && THREAD_ONLY[reason] ? (
        <Box color={QUESTION_CARD} label={THREAD_ONLY[reason].label}>
          <p className="text-sm">{THREAD_ONLY[reason].text}</p>
        </Box>
      ) : null}
      {stopped ? (
        <Box color={STOPPED_CARD} label={stopped.label}>
          <p className="max-h-60 overflow-y-auto text-sm font-medium whitespace-pre-wrap wrap-anywhere select-text">
            {stopped.text}
          </p>
          {replyBox("Send new instructions")}
        </Box>
      ) : null}
      {reply === null ? (
        <p className="text-xs text-muted-foreground">
          {projection !== null
            ? "No reply yet."
            : Option.match(state.error, {
                onNone: () => "Loading…",
                onSome: (error) => threadErrorText(error, messages),
              })}
        </p>
      ) : (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{replyHeading(row)}</h3>
          {reply.text === "" ? (
            <p className="text-sm text-muted-foreground">
              {row.reportAt
                ? "The earlier report isn’t in this preview. Open the thread to find it."
                : "No reply to show for this run. Open the thread to see it."}
            </p>
          ) : (
            <div className="text-sm">
              <ChatMarkdown
                text={reply.text}
                cwd={undefined}
                environmentId={row.environmentId}
                threadRef={ref}
                isStreaming={reply.streaming}
              />
            </div>
          )}
        </section>
      )}
    </InboxPreviewFrame>
  );
}

/** Waits the Inbox has no card for. */
const THREAD_ONLY: Partial<Record<InboxReason, { readonly label: string; readonly text: string }>> =
  {
    approval: { label: "Approval", text: "Open the thread to decide this." },
    input: { label: "Question", text: "Open the thread to answer this." },
    manual: {
      label: "Manual step",
      text: "The agent waits for something only you can do. It goes on by itself once that is done.",
    },
    request: { label: "Guest request", text: "Open the thread to send or dismiss it." },
  };

function replyHeading(row: ThreadInboxRow): string {
  if (row.requestId !== null) return "Before the request";
  if (row.group === "stopped") return "Last reply before the stop";
  // With questions of its own below, nothing is guessed.
  if (row.reason === "blocked" && row.questions === undefined)
    return "Latest reply · seems to ask you something";
  return "Latest reply";
}

function Box(props: {
  readonly color: { readonly border: string; readonly label: string };
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-2 rounded-md border p-3", props.color.border)}>
      <p className={cn("text-xs font-semibold", props.color.label)}>{props.label}</p>
      {props.children}
    </section>
  );
}

/** The one request the row stands for. When it closes, nothing takes its place here. */
function RequestPane(props: {
  readonly row: ThreadInboxRow;
  readonly requestId: RuntimeRequestId;
  readonly keysRef: Ref<RequestCardKeys | null>;
  readonly onAnswered: (outcome: RequestSendOutcome) => void;
}) {
  const { row, requestId } = props;
  const { card, note } = useBoundRequest(
    scopeThreadRef(row.environmentId, row.threadId),
    requestId,
  );
  if (card === null)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {note}
      </p>
    );
  if (card.kind === "approval")
    return (
      <ApprovalCard
        environmentId={row.environmentId}
        threadId={row.threadId}
        approval={card.request}
        onSendEnd={props.onAnswered}
      />
    );
  return canAnswerInPlace(card) ? (
    <QuestionCard
      environmentId={row.environmentId}
      threadId={row.threadId}
      request={card.request}
      keysRef={props.keysRef}
      onSendEnd={props.onAnswered}
    />
  ) : (
    <Box color={QUESTION_CARD} label="Question">
      <p className="text-sm">Open the thread to answer this.</p>
    </Box>
  );
}
