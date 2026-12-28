// Custom (tkstang/needs-card): what the card's Send and Edit first do, from the chat it is in.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  resolveComposerDispatchMode,
  type ActiveTurnComposerAction,
} from "@t3tools/client-runtime/state/composer-dispatch";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useState } from "react";

import type { ComposerHandleRef } from "~/composerHandleContext";
import { getClientSettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { startComposerTurn } from "~/state/threads";
import { messageTurn, sendOutcome, type SendOutcome } from "../../home/overviewSend";

export interface NeedsReply {
  /** Sends the text as the user's message, as the message box would. What is typed there stays. */
  readonly send: (text: string) => Promise<SendOutcome>;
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
  const send = useStableCallback(async (ref: ScopedThreadRef, text: string) => {
    if (!isShown(ref)) return "failed" as const;
    const turn = messageTurn(ref, text);
    const activeTurnDefault: ActiveTurnComposerAction = getClientSettings().followUpBehavior;
    const { running, canSteer } = chat;
    const dispatchMode = resolveComposerDispatchMode({
      running,
      alternateModifier: false,
      activeTurnDefault,
      canSteer,
    });
    return sendOutcome(
      await runAtomCommand(appAtomRegistry, startComposerTurn, {
        ...turn,
        input: { ...turn.input, dispatchMode },
      }),
    );
  });
  const edit = useStableCallback(
    (ref: ScopedThreadRef, text: string) =>
      isShown(ref) &&
      !chat.boxTaken &&
      chat.composerRef.current?.insertTextAtEnd(text, { ensureLeadingBoundary: true }) === true,
  );
  const [replyFor] = useState(() => (ref: ScopedThreadRef): NeedsReply => ({
    send: (text) => send(ref, text),
    edit: (text) => edit(ref, text),
  }));
  return replyFor;
}
