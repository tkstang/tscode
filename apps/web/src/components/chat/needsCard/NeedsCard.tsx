/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-card): the needs an agent's message closes with, as a card that gathers the
// answers and sends them as one message. See the maintainer page needs-card.md.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { allOptionsPicked } from "@tscode/shared/mobile-spaces/allOptionsPicked";
import {
  type CardNeed,
  type NeedAnswer,
  type NeedsCard as Card,
  replyFor,
} from "@tscode/shared/mobile-spaces/needsCard.logic";
import { CornerUpLeftIcon } from "lucide-react";
import { useRef, useState } from "react";
import { create } from "zustand";

import { canSendOnPick } from "~/needsYou/answers";
import ChatMarkdown from "../../ChatMarkdown";
import type { SendBoxState } from "../../home/overviewSend.logic";
import { Button } from "../../ui/button";
import { toastManager } from "../../ui/toast";
import { NeedRow } from "./NeedRow";
import type { NeedsReply } from "./needsReply";

interface CardState {
  /** By the need's place in the card. Words can still be empty. */
  readonly answers: Readonly<Record<number, NeedAnswer>>;
  readonly state: SendBoxState;
  /** What went out from here. */
  readonly sent: string | null;
  /** What was put in the message box to send from there. */
  readonly edited: string | null;
}
const UNTOUCHED: CardState = { answers: {}, state: "idle", sent: null, edited: null };

/** By message, since scrolling one away unmounts it. Until the app restarts. */
const useCards = create<Readonly<Record<string, CardState>>>(() => ({}));
const readCard = (id: string) => useCards.getState()[id] ?? UNTOUCHED;
const changeCard = (id: string, patch: Partial<CardState>) =>
  useCards.setState({ [id]: { ...readCard(id), ...patch } });

function setAnswer(id: string, index: number, answer: NeedAnswer | null) {
  const { answers, state, sent } = readCard(id);
  if (state === "sending" || sent !== null) return;
  const rest = Object.fromEntries(Object.entries(answers).filter(([at]) => Number(at) !== index));
  const next = answer === null ? rest : { ...rest, [index]: answer };
  changeCard(id, { answers: next });
  return next;
}

async function sendCard(id: string, text: string, reply: NeedsReply) {
  const { state, sent } = readCard(id);
  if (state === "sending" || sent !== null) return;
  changeCard(id, { state: "sending" });
  const outcome = await reply.send(text).catch(() => "unknown" as const);
  changeCard(id, outcome === "sent" ? { state: "idle", sent: text } : { state: outcome });
}

const PROBLEMS: Partial<Record<SendBoxState, string>> = {
  failed: "Couldn’t send it. Try again.",
  unknown: "T3 didn’t confirm it. Check the thread before sending again.",
};

/** The element of the message that starts with a need's label, a heading before anything else. */
function explanationOf(label: string, card: HTMLElement): HTMLElement | null {
  const starts = new RegExp(`^\\s*${label}(?![\\w-])`, "i");
  const found = [
    ...(card
      .closest(".chat-markdown")
      ?.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p,li,td") ?? []),
  ].filter((element) => !card.contains(element) && starts.test(element.textContent));
  return found.find((element) => element.tagName.startsWith("H")) ?? found[0] ?? null;
}

const labelOf = ({ short, name }: CardNeed["choices"][number]) =>
  name === null ? short : `${short} · ${name}`;

export function NeedsCard(props: {
  /** Of the message, in any thread. */
  readonly id: string;
  readonly card: Card;
  readonly hideListed?: boolean;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly cwd: string | undefined;
  /** Null once the user has written after it, or where they can't write. */
  readonly reply: NeedsReply | null;
  /** Replaced while the user can see it: nothing can be answered, and nothing moves. */
  readonly frozen: boolean;
  /** Brings a part of the message into view. */
  readonly scrollTo: (element: HTMLElement) => void;
}) {
  const { id, card, reply, frozen } = props;
  // A hidden approval can share a label with a visible one. Replies need the whole card for context.
  const needs = card.needs;
  const own = needs.filter((need) => !need.listed);
  const shown = props.hideListed ? own : needs;
  const { answers, state, sent, edited } = useCards((cards) => cards[id]) ?? UNTOUCHED;
  const cardRef = useRef<HTMLElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  /** Where the user went to read about a need, to come back from. */
  const [visit, setVisit] = useState<{ readonly label: string; readonly top: number } | null>(null);
  const active = reply !== null && sent === null ? reply : null;
  const text = replyFor(needs, answers);
  const waiting = shown.filter((need) => !need.noRush).length;
  const answerable = own.some((need) => need.choices.length > 0 || need.takesWords);

  const explain = (label: string) => {
    const element = cardRef.current;
    const target = element && explanationOf(label, element);
    if (!element || !target) return;
    // The way back is drawn beside it, from the same corner the card is placed from.
    const frame = element.offsetParent?.getBoundingClientRect().top ?? 0;
    setVisit({ label, top: target.getBoundingClientRect().top - frame });
    props.scrollTo(target);
    target.animate(
      [
        { backgroundColor: "color-mix(in srgb, var(--primary) 20%, transparent)" },
        { backgroundColor: "transparent" },
      ],
      { duration: 1600 },
    );
  };
  const goBack = (label: string) => {
    const row = cardRef.current?.querySelector<HTMLElement>(
      `[data-need-row="${CSS.escape(label)}"]`,
    );
    if (row) props.scrollTo(row);
    row?.querySelector("button")?.focus({ preventScroll: true });
    setVisit(null);
  };

  const row = (need: CardNeed, position: number) => {
    const index = shown === needs ? position : needs.indexOf(need);
    const answer = answers[index];
    const { label } = need;
    return (
      <NeedRow
        key={index}
        need={need}
        label={label}
        words={
          need.words === "" ? null : (
            <>
              {need.onPage ? "Answer on the page: " : null}
              <ChatMarkdown
                inline
                className="inline [&_p]:inline"
                text={need.words}
                cwd={props.cwd}
                threadRef={props.threadRef}
              />
            </>
          )
        }
        wordsHoldLinks={need.words === "" || /\]\(|https?:|<|`/.test(need.words)}
        onExplain={label !== null && need.explained ? () => explain(label) : null}
        choices={need.choices.map((choice) => ({ id: choice.reply, label: labelOf(choice) }))}
        picked={answer && "reply" in answer ? answer.reply : null}
        note={need.note}
        onPick={(picked) => {
          const removed = answer && "reply" in answer && answer.reply === picked;
          const next = setAnswer(id, index, removed ? null : { reply: picked });
          if (!next || removed || !active || frozen || state !== "idle" || !canSendOnPick()) return;
          if (edited !== null || !allOptionsPicked(own, (item) => next[needs.indexOf(item)]))
            return;
          void sendCard(id, replyFor(needs, next), active);
        }}
        typing={
          need.takesWords
            ? {
                value: answer && "words" in answer ? answer.words : null,
                onChange: (words) => setAnswer(id, index, words === null ? null : { words }),
                onDone: () => sendRef.current?.focus(),
              }
            : null
        }
        quiet={active === null || need.listed === true}
        disabled={frozen || state === "sending"}
      />
    );
  };
  const rows = shown.map(row);

  return (
    <>
      <section
        ref={cardRef}
        aria-label="Needs you"
        data-needs-card=""
        // What a copied selection says instead of the buttons.
        data-markdown-copy={`${card.source}\n`}
        className="@container my-3 overflow-hidden rounded-lg border border-border bg-card text-sm text-card-foreground"
      >
        {/* No ul, li, p or h4: the chat's Markdown styles would add bullets and margins. */}
        <div className="flex items-baseline justify-between gap-3 border-b border-border px-3 py-2">
          <span className="font-semibold">
            Needs you{shown.length > 1 ? ` · ${shown.length}` : null}
          </span>
          <span className="text-xs text-muted-foreground">
            {waiting === 0
              ? "No rush"
              : waiting === shown.length
                ? "Work is waiting"
                : `${waiting} ${waiting === 1 ? "holds" : "hold"} up work`}
          </span>
        </div>
        <div role="list" className="py-1">
          {waiting > 0 && waiting < shown.length ? <Caption>Work is waiting</Caption> : null}
          {rows.slice(0, waiting)}
          {waiting > 0 && waiting < shown.length ? <Caption>No rush</Caption> : null}
          {rows.slice(waiting)}
        </div>
        {sent === null ? null : (
          <div
            role="status"
            className="border-t border-border px-3 py-2 text-xs text-muted-foreground"
          >
            <span className="whitespace-pre-line wrap-anywhere">You sent “{sent}”</span>
          </div>
        )}
        {active !== null && answerable ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-3 py-2">
            <div role="status" className="min-w-0 flex-1 basis-40 text-xs text-muted-foreground">
              {text === "" ? (
                "Nothing picked yet"
              ) : (
                <span className="whitespace-pre-line text-foreground wrap-anywhere">“{text}”</span>
              )}
              {PROBLEMS[state] ? <div className="text-destructive">{PROBLEMS[state]}</div> : null}
            </div>
            {text !== "" && text === edited ? (
              // Sent from here too, it would arrive twice.
              <div className="flex items-center gap-2 text-xs">
                It’s in the message box.
                <Button
                  size="xs"
                  variant="outline"
                  disabled={frozen}
                  onClick={() => changeCard(id, { edited: null })}
                >
                  Send from here instead
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={frozen || text === "" || state === "sending"}
                  onClick={() => {
                    if (active.edit(text)) return changeCard(id, { edited: text });
                    toastManager.add({
                      type: "error",
                      title: "Couldn’t put it in the message box",
                      description:
                        "It holds an answer to a question, or is busy. You can send from here.",
                    });
                  }}
                >
                  Edit first
                </Button>
                <Button
                  ref={sendRef}
                  onKeyDown={(event) => {
                    if (event.repeat && event.key === "Enter") event.preventDefault();
                  }}
                  size="xs"
                  disabled={frozen || text === "" || state === "sending"}
                  onClick={() => void sendCard(id, text, active)}
                >
                  {state === "sending" ? "Sending…" : state === "unknown" ? "Send again" : "Send"}
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </section>
      {card.after === "" ? null : (
        <ChatMarkdown text={card.after} cwd={props.cwd} threadRef={props.threadRef} />
      )}
      {visit === null ? null : (
        <div className="absolute end-1 z-10" style={{ top: visit.top }}>
          <Button autoFocus size="xs" variant="secondary" onClick={() => goBack(visit.label)}>
            <CornerUpLeftIcon />
            {`Back to ${visit.label}`}
          </Button>
        </div>
      )}
    </>
  );
}

function Caption({ children }: { readonly children: string }) {
  return (
    <div role="presentation" className="px-3 pt-1.5 pb-0.5 text-xs text-muted-foreground">
      {children}
    </div>
  );
}
