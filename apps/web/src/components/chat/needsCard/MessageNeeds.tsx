/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-card): whether the needs an agent's message closes with show, and whether they
// can still be answered.
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import {
  type NeedsCard as Card,
  readNeedsCard,
  earlierMessages,
  isAnswered,
} from "@tscode/shared/mobile-spaces/needsCard.logic";
import { readListedNeeds } from "@tscode/shared/mobile-spaces/listedNeeds";
import { aroundClosingNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import type { LegendListRef } from "@legendapp/list/react";
import { HandIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { create } from "zustand";

import { threadKeyOf, useAllThreadQuestions, useOpenQuestions } from "~/needsYou/openQuestions";
import { useStableCallback } from "~/hooks/useStableCallback";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useThreadStructureValue } from "~/state/entities";
import { environmentThreadDetails } from "~/state/threads";
import type { ChatMessage } from "../../../types";
import ChatMarkdown from "../../ChatMarkdown";
import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { resolveTimelineIsAtEnd } from "../MessagesTimeline.logic";
import type { TimelineRowSharedState } from "../timelineRowContext";
import { NeedsCard } from "./NeedsCard";
import { isFinished, useListedNeeds } from "./newestNeeds";

type Chat = Pick<
  TimelineRowSharedState,
  | "routeThreadKey"
  | "threadRef"
  | "canOperateThread"
  | "needsReply"
  | "newestNeedsId"
  | "markdownCwd"
  | "listRef"
>;
type Message = Pick<ChatMessage, "id" | "runId" | "streaming" | "text">;

/**
 * Out of date needs that show or not whatever else holds, by message: "held" while the user can see
 * them, the rest by a click. Until the app restarts.
 */
type NeedsView = "held" | "shown" | "hidden";
const useNeedsViews = create<Readonly<Partial<Record<string, NeedsView>>>>(() => ({}));
const setNeedsView = (key: string, view: NeedsView | undefined) =>
  useNeedsViews.setState({ [key]: view });
// A fork has the message under the same ID, and a card of its own.
const keyOf = (chat: Chat, message: Pick<Message, "id">) => `${chat.routeThreadKey}:${message.id}`;

/** A quote can prevent hiding an old question. It must never make the question answerable again. */
function useReplacedNeeds(chat: Chat, message: Message, status: string | undefined) {
  const key =
    chat.threadRef && chat.needsReply && chat.canOperateThread ? threadKeyOf(chat.threadRef) : null;
  // custom: snoozed questions still replace the reply's lines (tkstang/needs-you-snooze)
  const hasQuestions = useAllThreadQuestions(key).length > 0;
  const isNewest = chat.newestNeedsId === message.id;
  const newest = useListedNeeds(isNewest ? key : null);
  // A remembered timeline can appear before its rows load. Its links must already be read-only.
  const listed =
    newest?.messageId === message.id
      ? newest.listed
      : isNewest && key && chat.threadRef
        ? readListedNeeds(message.text, chat.threadRef)
        : null;
  const ready = useOpenQuestions((state) => listed !== null && state.list !== null);
  const replaced =
    isFinished(message.streaming, status) &&
    (hasQuestions ||
      (chat.newestNeedsId != null && chat.newestNeedsId !== message.id) ||
      (ready && listed?.all === true));
  const surrounding = replaced ? aroundClosingNeeds(message.text) : null;
  const around = surrounding === "unclear" ? null : surrounding;
  const mixed = ready && !replaced;
  return { replaced, around, listed, mixed, canToggle: around !== null || mixed };
}

/** Through the list, which would take a scroll of the element's own back. */
function scrollInChat(list: LegendListRef | null, element: HTMLElement) {
  const view = list?.getScrollableNode();
  if (!list || !(view instanceof HTMLElement)) return element.scrollIntoView({ block: "center" });
  const above = element.getBoundingClientRect().top - view.getBoundingClientRect().top;
  void list.scrollToOffset({
    offset: Math.max(0, view.scrollTop + above - Math.min(120, view.clientHeight / 3)),
    animated: false,
  });
}

function MessageCard(props: {
  readonly chat: Chat;
  readonly messageId: MessageId;
  readonly card: Card;
  readonly hideListed: boolean;
  /** Its needs are out of date. While held it keeps its size, with controls that do nothing. */
  readonly replaced: "held" | "shown" | null;
}) {
  const { chat, messageId } = props;
  // One function per message, which the selection is cached by.
  const [select] = useState(
    () => (structure: ThreadStructure | null) => isAnswered(structure, messageId),
  );
  const answered = useThreadStructureValue(chat.threadRef, select) || props.replaced === "shown";
  return (
    <NeedsCard
      id={keyOf(chat, { id: messageId })}
      card={props.card}
      hideListed={props.hideListed}
      threadRef={chat.threadRef ?? undefined}
      cwd={chat.markdownCwd}
      frozen={props.replaced === "held"}
      scrollTo={(element) => scrollInChat(chat.listRef.current, element)}
      reply={
        chat.canOperateThread && !answered && chat.needsReply && chat.threadRef
          ? chat.needsReply(chat.threadRef)
          : null
      }
    />
  );
}

/**
 * How a message of an agent shows the needs it closes with: the newest in the thread as a card, or as
 * written when it has a form the card can't show, and older ones not at all.
 */
export function useMessageNeeds(
  chat: Chat,
  message: Message,
  status: string | undefined,
  /** Its actions are drawn apart, and have the way to see hidden ones. */
  hasActions: boolean,
): { readonly text: string; readonly footer: ReactNode } {
  const { text } = message;
  const { replaced, around, listed, mixed, canToggle } = useReplacedNeeds(chat, message, status);
  const key = keyOf(chat, message);
  const view = useNeedsViews((views) => views[key]);
  // Hold the same rows in sight when a newer reply replaces this one, or the text would jump.
  const hidden = mixed && view !== "shown" ? listed?.details : undefined;
  const [held, setHeld] = useState(around === null ? { hidden } : null);
  if (around === null && (!held || Boolean(held.hidden) !== Boolean(hidden))) setHeld({ hidden });
  const isVisible = view === "shown" || (held !== null && view !== "hidden");
  const hiddenRows = around !== null && view !== "shown" ? held?.hidden : hidden;
  if (around !== null && !isVisible) {
    // An unrecognized need has no card row. Keep its original text when all the rows move out.
    const before =
      listed?.all && listed.others.length
        ? [around.before.trimEnd(), ...listed.others].filter(Boolean).join("\n\n")
        : around.before;
    const isEmpty = before.trim() === "" && around.after.trim() === "";
    return {
      text: before,
      footer: (
        <>
          {around.after.trim() === "" ? null : (
            <ChatMarkdown
              text={around.after}
              cwd={chat.markdownCwd}
              threadRef={chat.threadRef ?? undefined}
            />
          )}
          {isEmpty ? (
            <div data-needs-replaced="" className="text-xs text-muted-foreground">
              {listed
                ? "Needs you, in the listed threads"
                : chat.newestNeedsId === message.id
                  ? "Needs you, above the message box"
                  : "Needs you, replaced below"}
            </div>
          ) : null}
          {hasActions ? null : <LooseShowNeeds chat={chat} message={message} />}
        </>
      ),
    };
  }
  const card = isFinished(message.streaming, status)
    ? readNeedsCard(
        text,
        () =>
          earlierMessages(
            chat.threadRef
              ? (appAtomRegistry.get(environmentThreadDetails.quietThreadAtom(chat.threadRef))
                  ?.projection.messages ?? [])
              : [],
            message,
          ),
        hiddenRows ?? listed?.details,
      )
    : null;
  return {
    text: card?.before ?? text,
    footer: (
      <>
        {card === null ? null : (
          <MessageCard
            chat={chat}
            messageId={message.id}
            card={card}
            hideListed={hiddenRows !== undefined}
            replaced={!replaced ? null : around === null || view === "shown" ? "shown" : "held"}
          />
        )}
        {around !== null && held && view !== "shown" ? (
          <HeldNeeds viewKey={key} listRef={chat.listRef} onRelease={() => setHeld(null)} />
        ) : null}
        {canToggle && !hasActions ? <LooseShowNeeds chat={chat} message={message} /> : null}
      </>
    ),
  };
}

/** Lets go of needs in sight once hiding them moves nothing the user reads. */
function HeldNeeds(props: {
  readonly viewKey: string;
  readonly listRef: Chat["listRef"];
  readonly onRelease: () => void;
}) {
  const { viewKey, listRef } = props;
  const release = useStableCallback(props.onRelease);
  // One function for as long as it is drawn, or each render would start over.
  const [watch] = useState(() => (element: HTMLElement | null) => {
    const root = element?.closest(".chat-markdown");
    const list = listRef.current;
    const scroller = list?.getScrollableNode();
    if (!root) return;
    if (!(scroller instanceof HTMLElement)) return release();
    setNeedsView(viewKey, "held");
    let isInSight = true;
    const check = () => {
      // At its end the list keeps its place there.
      if (!isInSight || resolveTimelineIsAtEnd(list?.getState())) release();
    };
    const observer = new IntersectionObserver(
      (entries) => {
        isInSight = entries.at(-1)?.isIntersecting !== false;
        check();
      },
      { root: scroller },
    );
    observer.observe(root);
    scroller.addEventListener("scroll", check, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", check);
      // Unless a click has said otherwise.
      if (useNeedsViews.getState()[viewKey] === "held") setNeedsView(viewKey, undefined);
    };
  });
  return <span ref={watch} />;
}

/** Among a message's actions: shows needs that a newer reply replaced, or hides them again. */
export function ShowNeedsButton(props: {
  readonly chat: Chat;
  readonly message: Message;
  readonly status: string | undefined;
}) {
  const { chat, message } = props;
  return useReplacedNeeds(chat, message, props.status).canToggle ? (
    <ShowNeeds chat={chat} message={message} />
  ) : null;
}

function ShowNeeds({ chat, message }: { readonly chat: Chat; readonly message: Message }) {
  const key = keyOf(chat, message);
  const isShown = useNeedsViews((views) => views[key] === "held" || views[key] === "shown");
  const label = isShown ? "Hide what it needed from you" : "Show what it needed from you";
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          size="xs"
          variant="ghost-muted"
          aria-label={label}
          aria-pressed={isShown}
          onClick={() => setNeedsView(key, isShown ? "hidden" : "shown")}
        />
      }
    >
      <HandIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}

/** For a message without actions of its own, such as one amid the work. */
function LooseShowNeeds(props: { readonly chat: Chat; readonly message: Message }) {
  return (
    <div className="flex opacity-0 transition-opacity duration-200 group-hover/assistant:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
      <ShowNeeds {...props} />
    </div>
  );
}
