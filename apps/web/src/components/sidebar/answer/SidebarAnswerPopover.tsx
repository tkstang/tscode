/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/sidebar-answer): answers a waiting thread beside its sidebar row, with the cards
// Home's Inbox uses. See fork/features/sidebar-answer.md.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { SquareArrowOutUpRightIcon } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";

import { isEditableFocused } from "~/lib/editableFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { textDirection } from "~/textDirection";
import { useThreadShell } from "~/state/entities";
import { useEnvironmentThread } from "~/state/threads";
import ChatMarkdown from "../../ChatMarkdown";
import {
  ApprovalCard,
  QuestionCard,
  type RequestCardKeys,
  type RequestSendOutcome,
  UnsentDraft,
} from "../../home/RequestCards";
import { useBoundRequest } from "../../home/useBoundRequest";
import { Button } from "../../ui/button";
import { Popover, PopoverPopup } from "../../ui/popover";
import { stackedThreadToast, toastManager } from "../../ui/toast";
import { canAnswerInPlace } from "./sidebarAnswer.logic";
import {
  closeSidebarAnswer,
  type SidebarAnswerTarget,
  useSidebarAnswerStore,
} from "./sidebarAnswerStore";

export function SidebarAnswerPopover(props: {
  readonly onOpenThread: (threadRef: ScopedThreadRef) => unknown;
}) {
  const view = useOwnerWindow();
  const target = useSidebarAnswerStore((state) =>
    state.target?.view === view ? state.target : null,
  );
  const open = useSidebarAnswerStore((state) => state.open);
  const popupRef = useRef<HTMLDivElement>(null);
  const cardKeys = useRef<RequestCardKeys | null>(null);
  if (target === null) return null;

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    // The popover is a React child of the sidebar, whose own keys must not see these.
    event.stopPropagation();
    if (event.nativeEvent.isComposing || isEditableFocused(event.target)) return;
    // A focused control keeps Enter and Space for itself.
    const onControl = event.target instanceof Element && event.target.closest("button, a") !== null;
    if (onControl && (event.key === "Enter" || event.key === " ")) return;
    if (cardKeys.current?.key(event.nativeEvent)) event.preventDefault();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // Focus can leave because the app moved it, which must not take an answer being typed.
        if (details.reason === "focus-out") return details.cancel();
        // A press on the row's own mark is its click's to handle: that closes the popover.
        const pressed = details.event.target;
        if (
          details.reason === "outside-press" &&
          pressed instanceof Element &&
          pressed
            .closest("[data-row-mark]")
            ?.closest("[data-sidebar-row]")
            ?.getAttribute("data-sidebar-row") === target.rowKey
        )
          return details.cancel();
        closeSidebarAnswer();
      }}
      onOpenChangeComplete={(next) => {
        // Another row's mark may have opened it again meanwhile.
        if (!next && !useSidebarAnswerStore.getState().open)
          useSidebarAnswerStore.setState({ target: null });
      }}
    >
      <PopoverPopup
        ref={popupRef}
        // Not the first control: an Enter still held from opening it would press that.
        initialFocus={popupRef}
        // Back to the row it was opened from, wherever that row is now.
        finalFocus={() =>
          view.document.querySelector<HTMLElement>(
            `[data-sidebar-row="${CSS.escape(target.rowKey)}"] button[data-row-mark]`,
          ) ?? true
        }
        aria-label="Answer the thread"
        data-custom="sidebar-answer-popover"
        anchor={{ getBoundingClientRect: () => target.rect }}
        side="right"
        align="start"
        width="lg"
        onKeyDown={handleKeyDown}
      >
        <SidebarAnswerBody
          key={`${target.threadKey}:${target.requestId}`}
          target={target}
          open={open}
          keysRef={cardKeys}
          onOpenThread={() => {
            closeSidebarAnswer();
            props.onOpenThread(target.threadRef);
          }}
        />
      </PopoverPopup>
    </Popover>
  );
}

/** Mounted only while the popover shows, as is its subscription to the whole thread. */
function SidebarAnswerBody(props: {
  readonly target: SidebarAnswerTarget;
  readonly open: boolean;
  readonly keysRef: React.RefObject<RequestCardKeys | null>;
  readonly onOpenThread: () => void;
}) {
  const { target, open } = props;
  const { environmentId, threadId } = target.threadRef;
  const shell = useThreadShell(target.threadRef);
  const [openedTitle] = useState(shell?.title ?? "");
  const title = shell?.title ?? openedTitle;
  const state = useEnvironmentThread(environmentId, threadId);
  const latest = Option.getOrNull(state.data)?.messages.findLast(
    (message) => message.role === "assistant",
  );

  // The one request this popover answers. It moves on to another only when asked to, so an answer
  // can't land on a question that took the first one's place.
  const [requestId, setRequestId] = useState(target.requestId);
  // This popover's own send closes it, so the card also stays for the fade.
  const { card, closed, current, note, requests } = useBoundRequest(
    target.threadRef,
    requestId,
    !open,
  );
  const next = closed && card === null ? (requests[0] ?? null) : null;

  const opensThread = open && current !== null && !canAnswerInPlace(current);
  const { onOpenThread } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the loaded question shows that it has nothing to pick or type, and the thread is then the one place to answer it
  useEffect(() => {
    if (opensThread) onOpenThread();
  }, [opensThread, onOpenThread]);

  const handleSendEnd = (outcome: RequestSendOutcome) => {
    const current = useSidebarAnswerStore.getState();
    const showing =
      current.open &&
      current.target?.threadKey === target.threadKey &&
      current.target.view === target.view;
    if (outcome.ok) {
      if (showing) closeSidebarAnswer();
    } else if (!showing) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: `Couldn’t answer “${title}”`,
          description: outcome.message,
        }),
      );
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <h2 className="line-clamp-2 text-sm font-semibold" dir={textDirection(title)}>
        {title}
      </h2>
      {latest ? (
        <div className="max-h-48 overflow-y-auto border-l-2 pl-3 text-sm text-muted-foreground">
          <ChatMarkdown
            text={latest.text}
            cwd={undefined}
            environmentId={environmentId}
            threadRef={target.threadRef}
            isStreaming={latest.streaming}
          />
        </div>
      ) : null}
      {card?.kind === "input" && canAnswerInPlace(card) ? (
        <QuestionCard
          key={requestId}
          environmentId={environmentId}
          threadId={threadId}
          request={card.request}
          keysRef={props.keysRef}
          onSendEnd={handleSendEnd}
        />
      ) : null}
      {card?.kind === "approval" ? (
        <ApprovalCard
          key={requestId}
          environmentId={environmentId}
          threadId={threadId}
          approval={card.request}
          onSendEnd={handleSendEnd}
        />
      ) : null}
      {card !== null ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          {note}
        </p>
      )}
      {closed ? (
        <UnsentDraft
          threadRef={target.threadRef}
          pendingIds={new Set(requests.map((entry) => entry.request.requestId))}
          requestId={requestId}
        />
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="compact" onClick={onOpenThread}>
          <SquareArrowOutUpRightIcon />
          Open thread
        </Button>
        {next === null ? null : (
          <Button size="compact" onClick={() => setRequestId(next.request.requestId)}>
            Show its next request
          </Button>
        )}
      </div>
    </div>
  );
}
