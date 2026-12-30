/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-recaps): Switchboard's recap on top of the Inbox's preview, and its suggested
// replies above the reply box. The full reply always stays below: a recap can miss something.
import { useState } from "react";

import { cn } from "../../lib/utils";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ThreadInboxRow } from "./homeInbox.logic";
import {
  needFacts,
  needsWithRecap,
  type ReaderRecap,
  type RecapDecision,
} from "./homeRecaps.logic";
import { placeSuggestedReply, useReplyDraft } from "./homeReplyDraft";
import { needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

export interface ShownRecap {
  readonly recap: ReaderRecap;
  /** When Switchboard last answered, once it no longer does. */
  readonly from: string | null;
}

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

export function RecapBox(props: { readonly row: ThreadInboxRow; readonly shown: ShownRecap }) {
  const { row } = props;
  const { recap, from } = props.shown;
  return (
    <section
      aria-label="Recap"
      data-custom="home-recap"
      className={cn(
        "flex flex-col gap-2.5 rounded-lg bg-muted/60 p-3 text-sm select-text",
        from !== null && "opacity-65",
      )}
    >
      <h3 className="text-xs font-medium text-muted-foreground">
        {from === null ? "Recap" : `Recap from ${from}`}
      </h3>
      <p className="wrap-anywhere">{recap.summary}</p>
      <RecapPoints row={row} recap={recap} />
    </section>
  );
}

function RecapPoints({
  row,
  recap,
}: {
  readonly row: ThreadInboxRow;
  readonly recap: ReaderRecap;
}) {
  const { decisions } = recap;
  const list = "flex flex-col gap-2.5 border-t pt-2.5";
  // An approval's content never reaches the recap, so its advice on one rests on too little.
  if (row.reason === "approval") return null;
  if (row.requestId !== null) {
    // The card below has the question.
    const suggested = decisions.filter((decision) => decision.suggestion !== undefined);
    return suggested.length === 0 ? null : (
      <ul className={list}>
        {suggested.map((decision) => (
          <li key={decision.question}>
            {decisions.length > 1 ? (
              <p className="text-xs text-muted-foreground">{decision.question}</p>
            ) : null}
            <Suggestion decision={decision} />
          </li>
        ))}
      </ul>
    );
  }
  if (row.needs?.length)
    return (
      <ul className={list}>
        {needsWithRecap(row.needs, decisions).map(({ need, decision }, index) => (
          // The same need can be stated twice, and the list never reorders while it shows.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={index}>
            <p className="font-medium wrap-anywhere">
              {[need.label, capitalized(need.what) || needName(need)].filter(Boolean).join(". ")}
            </p>
            <p className="text-xs text-muted-foreground">
              {[needName(need), ...needFacts(need)].join(" · ")}
            </p>
            {decision ? <Thoughts decision={decision} /> : null}
          </li>
        ))}
      </ul>
    );
  if (decisions.length === 0) return null;
  return (
    <ul className={list}>
      {decisions.map((decision) => (
        <li key={decision.question}>
          <p className="text-xs text-muted-foreground">
            {row.reason === "finished" || row.reason === null
              ? "Might want an answer"
              : "Seems to ask"}
          </p>
          <p className="font-medium wrap-anywhere">{decision.question}</p>
          <Thoughts decision={decision} />
        </li>
      ))}
    </ul>
  );
}

function Thoughts({ decision }: { readonly decision: RecapDecision }) {
  return (
    <>
      <p className="text-xs text-muted-foreground wrap-anywhere">
        <span className="font-medium text-foreground">
          {decision.clearCut ? "Clear-cut." : "Needs thought."}
        </span>{" "}
        {decision.why}
      </p>
      <Suggestion decision={decision} />
    </>
  );
}

function Suggestion({ decision: { suggestion } }: { readonly decision: RecapDecision }) {
  if (suggestion === undefined) return null;
  const choice = /[.!?]$/.test(suggestion.choice) ? suggestion.choice : `${suggestion.choice}.`;
  return (
    <p className="text-xs text-muted-foreground wrap-anywhere">
      <span className="font-medium text-foreground">Suggested: {choice}</span>{" "}
      {capitalized(suggestion.reason)}
    </p>
  );
}

/** Puts a suggested reply in the box and never sends it. What Thomas typed goes only if he says so. */
export function RecapSteps(props: {
  readonly row: Pick<ThreadInboxRow, "id">;
  readonly steps: ReadonlyArray<string>;
  readonly onPlaced: () => void;
}) {
  const { row, steps } = props;
  const { text, state, suggested } = useReplyDraft(row.id);
  const [asking, setAsking] = useState<string | null>(null);
  if (state === "sending") return null;
  const place = (step: string) => {
    placeSuggestedReply(row.id, step);
    setAsking(null);
    props.onPlaced();
  };
  if (asking !== null && text.trim() !== "")
    return (
      <p
        role="status"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
      >
        <span className="wrap-anywhere">Replace what you typed with “{asking}”?</span>
        <InlineButton onClick={() => place(asking)}>Replace</InlineButton>
        <InlineButton tone="muted" onClick={() => setAsking(null)}>
          Keep mine
        </InlineButton>
      </p>
    );
  return (
    <div role="group" aria-label="Suggested replies" className="flex flex-wrap gap-1.5">
      {steps.map((step) => (
        <SharedTooltipTrigger
          key={step}
          label="Puts this in the reply box. Nothing is sent."
          render={
            <button
              type="button"
              onClick={() => (text.trim() === "" || suggested ? place(step) : setAsking(step))}
              className="min-h-7 cursor-pointer rounded-md border bg-popover px-2 py-1 text-left text-xs wrap-anywhere outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {step}
            </button>
          }
        />
      ))}
    </div>
  );
}
