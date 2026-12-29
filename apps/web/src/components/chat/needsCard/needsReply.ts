// Custom (tkstang/needs-card): what the card's Send and Edit first do, from the chat it is in.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  resolveComposerDispatchMode,
  type ActiveTurnComposerAction,
} from "@t3tools/client-runtime/state/composer-dispatch";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useState } from "react";

import type { ComposerHandleRef } from "~/composerHandleContext";
import { getClientSettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { messageTurn, sendToThread, sendTurn, type SendOutcome } from "../../home/overviewSend";

export interface NeedsReply {
  /** Sends the text as the user's message, as the message box would. What is typed there stays. */
  readonly send: (text: string, id?: string) => Promise<SendOutcome>;
  /** Adds the text to the message box. False when the box can't take it now. */
  readonly edit: (text: string) => boolean;
}

/**
 * For the card of a thread the chat shows. The chat can already be on its way to another one, whose
 * message box and state then say nothing about this. Keeps one identity, so rows don't draw again.
 */
export function useNeedsReply(chat: {
  readonly threadRef: ScopedThreadRef;
  readonly composerRef: ComposerHandleRef;
  readonly running: boolean;
  readonly canSteer: boolean;
  /** The message box holds an answer to a question, or a queued message, and not a new one. */
  readonly boxTaken: boolean;
}): (threadRef: ScopedThreadRef) => NeedsReply {
  const isShown = (ref: ScopedThreadRef) =>
    scopedThreadKey(ref) === scopedThreadKey(chat.threadRef);
  const send = useStableCallback(async (ref: ScopedThreadRef, text: string, id?: string) => {
    // The panel can finish checking its questions after the user has moved on.
    if (!isShown(ref)) return id === undefined ? ("failed" as const) : sendToThread(ref, text, id);
    const turn = messageTurn(ref, text);
    const activeTurnDefault: ActiveTurnComposerAction = getClientSettings().followUpBehavior;
    const { running, canSteer } = chat;
    const dispatchMode = resolveComposerDispatchMode({
      running,
      alternateModifier: false,
      activeTurnDefault,
      canSteer,
    });
    return sendTurn({ ...turn, input: { ...turn.input, dispatchMode } }, id);
  });
  const edit = useStableCallback(
    (ref: ScopedThreadRef, text: string) =>
      isShown(ref) &&
      !chat.boxTaken &&
      chat.composerRef.current?.insertTextAtEnd(text, { ensureLeadingBoundary: true }) === true,
  );
  const [replyFor] = useState(() => (ref: ScopedThreadRef): NeedsReply => ({
    send: (text, id) => send(ref, text, id),
    edit: (text) => edit(ref, text),
  }));
  return replyFor;
}
