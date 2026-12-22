/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/overview-send): ask the Overview thread a follow-up without leaving Home.
// See fork/features/overview-send.md.
import { useState } from "react";

import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { sendToThread } from "./overviewSend";
import { enterMaySend, type SendBoxState, stateAfterEdit } from "./overviewSend.logic";
import type { OverviewSendTarget } from "./OverviewSendBox";

export function OverviewCaptainBox(props: { readonly captain: OverviewSendTarget }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<SendBoxState>("idle");

  const send = async () => {
    if (text.trim() === "" || state === "sending") return;
    setState("sending");
    const outcome = await sendToThread(props.captain.ref, text.trim());
    if (outcome !== "sent") {
      setState(outcome);
      return;
    }
    setText("");
    setState("idle");
  };

  return (
    <div className="mt-4 border-t pt-3" data-custom="overview-captain-box">
      <Textarea
        size="sm"
        value={text}
        readOnly={state === "sending"}
        aria-label={`Message to ${props.captain.title}`}
        placeholder={`Ask ${props.captain.title}…`}
        onChange={(event) => {
          setText(event.target.value);
          setState(stateAfterEdit);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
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
          {state === "failed"
            ? "Couldn’t send. Try again."
            : state === "unknown"
              ? "T3 didn’t confirm it. Check the thread before sending again."
              : "Its next reply replaces this report"}
        </span>
        <Button
          size="compact"
          disabled={state === "sending" || text.trim() === ""}
          onClick={() => void send()}
        >
          {state === "sending" ? "Sending…" : state === "unknown" ? "Send again" : "Send"}
        </Button>
      </div>
    </div>
  );
}
