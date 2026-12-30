/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/overview-send): the box Overview opens to answer a thread or ask the captain.
// See fork/features/overview-send.md.
import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { formatAssistantCitationForComposer } from "../../composer-logic";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { markOverviewSent, sendToThread } from "./overviewSend";
import { enterMaySend, type SendBoxState, stateAfterEdit } from "./overviewSend.logic";

export interface OverviewSendTarget {
  readonly ref: ScopedThreadRef;
  readonly title: string;
}

export interface OverviewSendRequest {
  /** Where the box sits, in the report's own coordinates. */
  readonly top: number;
  readonly left: number;
  readonly requireChoice: boolean;
  readonly selection?: Pick<AssistantCitation, "messageId" | "start" | "end">;
  readonly targets: ReadonlyArray<OverviewSendTarget>;
  readonly initialText: string;
  readonly quote: AssistantCitation | null;
  /** Set when the box answers a choice, so the choice shows it was sent. */
  readonly sentKey: string | null;
}

const targetKey = (ref: ScopedThreadRef) => `${ref.environmentId}/${ref.threadId}`;

export function OverviewSendBox(props: {
  readonly request: OverviewSendRequest;
  readonly onClose: () => void;
}) {
  const { request } = props;
  const [text, setText] = useState(request.initialText);
  const [quote, setQuote] = useState(request.quote);
  const [to, setTo] = useState(() =>
    request.requireChoice ? null : targetKey(request.targets[0]!.ref),
  );
  const [state, setState] = useState<SendBoxState>("idle");
  const boxRef = useRef<HTMLDivElement>(null);
  const target = request.targets.find((t) => targetKey(t.ref) === to);

  const send = async () => {
    const body = quote ? formatAssistantCitationForComposer(quote, text.trim()) : text.trim();
    if (!target || body.trim() === "" || state === "sending") return;
    setState("sending");
    const outcome = await sendToThread(target.ref, body.trim());
    if (outcome !== "sent") {
      setState(outcome);
      if (boxRef.current?.isConnected) return;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: `Message to ${target.title}`,
          description:
            outcome === "failed"
              ? "The message wasn’t sent."
              : "T3 didn’t confirm it. Check the thread before sending again.",
        }),
      );
      return;
    }
    if (request.sentKey) {
      markOverviewSent(request.sentKey, { at: new Date().toISOString(), to: target.title });
    }
    props.onClose();
  };

  return (
    <div
      ref={boxRef}
      className="absolute z-20 w-[min(30rem,calc(100%-1rem))] rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-lg"
      style={{ top: request.top, left: request.left }}
      data-custom="overview-send"
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>To</span>
        {request.requireChoice || request.targets.length > 1 ? (
          <Select
            value={to}
            onValueChange={(value) => value !== null && setTo(value)}
            disabled={state === "sending"}
          >
            <SelectTrigger aria-label="Send to" className="w-auto min-w-0" size="sm">
              <SelectValue>{target?.title ?? "Choose a thread"}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {request.targets.map((t) => (
                <SelectItem key={targetKey(t.ref)} value={targetKey(t.ref)} label={t.title}>
                  {t.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : (
          <span className="font-medium text-foreground">{target?.title}</span>
        )}
        <button
          type="button"
          aria-label="Close"
          className="ml-auto cursor-pointer rounded p-0.5 hover:text-foreground"
          onClick={props.onClose}
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      {quote ? (
        <div className="mb-1.5 flex gap-2 border-l-2 border-primary py-0.5 pl-2 text-xs text-muted-foreground">
          <span className="line-clamp-3 min-w-0 flex-1">“{quote.text}”</span>
          <button
            type="button"
            aria-label="Remove the quote"
            disabled={state === "sending"}
            className="cursor-pointer self-start hover:text-foreground"
            onClick={() => setQuote(null)}
          >
            <XIcon className="size-3" />
          </button>
        </div>
      ) : null}
      <Textarea
        autoFocus
        size="sm"
        value={text}
        readOnly={state === "sending"}
        aria-label={target ? `Message to ${target.title}` : "Message"}
        placeholder={quote && target ? `Ask ${target.title}…` : "Write a message…"}
        onFocus={(event) => {
          const end = event.currentTarget.value.length;
          event.currentTarget.setSelectionRange(end, end);
        }}
        onChange={(event) => {
          setText(event.target.value);
          setState(stateAfterEdit);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            props.onClose();
          } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (enterMaySend(state)) void send();
          }
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <span
          role={state === "failed" || state === "unknown" ? "status" : undefined}
          className={`mr-auto text-xs ${state === "failed" || state === "unknown" ? "text-destructive" : "text-muted-foreground"}`}
        >
          {!target
            ? "The linked thread is unavailable. Choose where to send."
            : state === "failed"
              ? "Couldn’t send. Try again."
              : state === "unknown"
                ? "T3 didn’t confirm it. Check the thread before sending again."
                : "⏎ send · ⇧⏎ new line · Esc close"}
        </span>
        <Button
          size="compact"
          disabled={!target || state === "sending"}
          onClick={() => void send()}
        >
          {state === "sending" ? "Sending…" : state === "unknown" ? "Send again" : "Send"}
        </Button>
      </div>
    </div>
  );
}
