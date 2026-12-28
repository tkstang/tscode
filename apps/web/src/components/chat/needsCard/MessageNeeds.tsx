// Custom (tkstang/needs-card): whether an agent's message closes with needs, and whether they can
// still be answered.
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import {
  type NeedsCard as Card,
  readNeedsCard,
} from "@tscode/shared/mobile-spaces/needsCard.logic";
import { parseNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import type { LegendListRef } from "@legendapp/list/react";
import { useState } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useThreadStructureValue } from "~/state/entities";
import { environmentThreadDetails } from "~/state/threads";
import type { ChatMessage } from "../../../types";
import type { TimelineRowSharedState } from "../timelineRowContext";
import { NeedsCard } from "./NeedsCard";

type Chat = Pick<
  TimelineRowSharedState,
  "routeThreadKey" | "threadRef" | "canOperateThread" | "needsReply" | "markdownCwd" | "listRef"
>;

/** The agent's messages of the same run before this one, oldest first. */
function earlierMessages(chat: Chat, message: Pick<ChatMessage, "id" | "runId">): string[] {
  const { threadRef } = chat;
  const messages =
    (threadRef && appAtomRegistry.get(environmentThreadDetails.quietThreadAtom(threadRef)))
      ?.projection.messages ?? [];
  const own = messages.filter(({ role, runId }) => role === "assistant" && runId === message.runId);
  const at = own.findIndex(({ id }) => id === message.id);
  return own.slice(0, Math.max(at, 0)).map(({ text }) => text);
}

/** The card for a finished message of an agent, or null. */
export function readMessageNeeds(
  chat: Chat,
  message: Pick<ChatMessage, "id" | "runId" | "streaming">,
  status: string | undefined,
  text: string,
): Card | null {
  // One that was cut off can end in half a line.
  if (message.streaming || (status !== undefined && status !== "completed")) return null;
  if (!/needs you/i.test(text)) return null;
  return readNeedsCard(text, () => earlierMessages(chat, message));
}

/** Whether the user wrote since, or the same run said its needs again. */
function isAnswered(structure: ThreadStructure | null, id: MessageId): boolean {
  // A queued message is no row yet, and an older one can have its row alone.
  const rows = structure?.visibleTurnItems ?? [];
  const row = rows.findIndex(
    ({ item }) => item.type === "assistant_message" && item.messageId === id,
  );
  const wrote =
    row >= 0 &&
    rows
      .slice(row + 1)
      .some(({ item }) => item.type === "user_message" && item.createdBy === "user");
  if (wrote) return true;
  const messages = structure?.messages ?? [];
  const at = messages.findIndex((message) => message.id === id);
  const { runId } = messages[at] ?? {};
  return messages
    .slice(at < 0 ? messages.length : at + 1)
    .some((message) =>
      message.role === "user"
        ? message.createdBy === "user"
        : message.role === "assistant" &&
          message.runId === runId &&
          !message.streaming &&
          parseNeeds(message.text).length > 0,
    );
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

export function MessageNeeds(props: {
  readonly chat: Chat;
  readonly messageId: MessageId;
  readonly card: Card;
}) {
  const { chat, messageId } = props;
  // One function per message, which the selection is cached by.
  const [select] = useState(
    () => (structure: ThreadStructure | null) => isAnswered(structure, messageId),
  );
  const answered = useThreadStructureValue(chat.threadRef, select);
  return (
    <NeedsCard
      // A fork has the message under the same ID, and answers of its own.
      id={`${chat.routeThreadKey}:${messageId}`}
      card={props.card}
      threadRef={chat.threadRef ?? undefined}
      cwd={chat.markdownCwd}
      scrollTo={(element) => scrollInChat(chat.listRef.current, element)}
      reply={
        chat.canOperateThread && !answered && chat.needsReply && chat.threadRef
          ? chat.needsReply(chat.threadRef)
          : null
      }
    />
  );
}
