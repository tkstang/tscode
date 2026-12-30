/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): an ordinary message to the row's thread, from the Inbox.
import { useRef } from "react";

import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { Button, InlineButton } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Textarea } from "../ui/textarea";
import type { ThreadInboxRow } from "./homeInbox.logic";
import { RecapSteps } from "./HomeRecap";
import type { SendOutcome } from "./overviewSend";
import {
  discardReplyDraft,
  editReplyDraft,
  sendReplyDraft,
  useOtherReplyDrafts,
  useReplyDraft,
} from "./homeReplyDraft";

export function HomeReplyBox(props: {
  readonly row: Pick<ThreadInboxRow, "id" | "environmentId" | "threadId">;
  readonly placeholder: string;
  readonly canReply: boolean;
  /** Read right before sending: false once the thread has moved past what is shown. */
  readonly asDrawn: () => boolean;
  readonly superseded: boolean;
  /** Custom (tkstang/home-recaps): replies a recap suggests. */
  readonly steps: ReadonlyArray<string>;
  readonly onSendEnd: (outcome: SendOutcome, shown: boolean) => void;
}) {
  const { row } = props;
  const { text, state } = useReplyDraft(row.id);
  const formRef = useRef<HTMLFormElement>(null);
  const sending = state === "sending";
  const send = async (via: "enter" | "button") => {
    if (!props.canReply || !props.asDrawn()) return;
    const outcome = await sendReplyDraft(row, via);
    if (outcome !== undefined) props.onSendEnd(outcome, formRef.current?.isConnected === true);
  };
  const problem = !props.canReply
    ? "You can’t reply from here."
    : props.superseded
      ? "This thread has moved on, so nothing can be sent from this row."
      : state === "failed"
        ? "Couldn’t send. Try again."
        : state === "unknown"
          ? "T3 didn’t confirm it. Check the thread before sending again."
          : null;
  // Without a draft to save, a row that can't take a reply needs no box.
  if (props.superseded && text === "") return null;
  return (
    <form
      ref={formRef}
      className="flex flex-col gap-1.5"
      data-custom="inbox-reply"
      onSubmit={(event) => {
        event.preventDefault();
        void send("button");
      }}
    >
      {props.canReply && !props.superseded && props.steps.length > 0 ? (
        <RecapSteps
          // Other suggestions end a question about the ones before.
          key={props.steps.join("\n")}
          row={row}
          steps={props.steps}
          onPlaced={() => formRef.current?.querySelector("textarea")?.focus()}
        />
      ) : null}
      <div className="flex items-end gap-2">
        <Textarea
          size="sm"
          rows={1}
          value={text}
          readOnly={sending || props.superseded}
          disabled={!props.canReply}
          aria-label={props.placeholder}
          placeholder={`${props.placeholder}…`}
          onChange={(event) => editReplyDraft(row.id, event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!event.repeat) void send("enter");
          }}
        />
        <Button
          type="submit"
          size="sm"
          disabled={!props.canReply || props.superseded || sending || text.trim() === ""}
        >
          {sending ? "Sending…" : state === "unknown" ? "Send again" : "Send"}
        </Button>
      </div>
      <p role="alert" className="text-xs text-destructive empty:hidden">
        {problem}
      </p>
    </form>
  );
}

/** What was typed to an earlier run of the thread and never sent, as for unsent answers. */
export function UnsentReplies(props: { readonly row: ThreadInboxRow }) {
  const copy = async (text: string) => {
    const copied = await writeTextToClipboard(text).then(
      () => true,
      () => false,
    );
    toastManager.add(
      stackedThreadToast(
        copied
          ? { type: "success", title: "Copied your reply" }
          : { type: "error", title: "Couldn’t copy it. Select the text instead." },
      ),
    );
  };
  return useOtherReplyDrafts(props.row).map(({ rowId, text, state }) => (
    <section
      key={rowId}
      aria-label="Your unsent reply"
      className="rounded-md border border-warning/40 p-2 text-xs"
    >
      <div className="mb-1 flex items-center gap-3">
        <span className="flex-1 font-medium text-warning">
          {state === "unknown"
            ? "Your earlier reply · it may have arrived"
            : "Your unsent reply · the thread moved on"}
        </span>
        <InlineButton onClick={() => void copy(text)}>Copy</InlineButton>
        <InlineButton tone="muted" onClick={() => discardReplyDraft(rowId)}>
          Discard
        </InlineButton>
      </div>
      <p className="whitespace-pre-wrap wrap-anywhere select-text">{text}</p>
    </section>
  ));
}
