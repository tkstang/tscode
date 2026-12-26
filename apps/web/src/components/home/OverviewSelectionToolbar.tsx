/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/overview-send): what a selection in the Overview report can do: answer the
// thread it sits under, cite it to that thread, or ask about it in that thread's side chat.
// See fork/features/overview-send.md.
import {
  ASSISTANT_CITATION_MAX_TEXT_LENGTH,
  type AssistantCitation,
} from "@t3tools/contracts/assistantCitations";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import { MessagesSquareIcon, QuoteIcon, SendIcon } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";

import { formatAssistantCitationForComposer } from "../../composer-logic";
import { captureAssistantTextSelection } from "../../lib/assistantTextSelection";
import { observeSelectionActions } from "../../lib/selectionActions";
import { readThreadShell } from "../../state/entities";
import { useSideChat } from "../chat/useSideChat";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { useHome } from "./HomePage";
import type { OverviewSendRequest } from "./OverviewSendBox";

type Recipients = Pick<OverviewSendRequest, "targets" | "requireChoice">;

interface OverviewSelection extends Recipients {
  readonly citation: AssistantCitation;
  /** The selection's first list item when that item is a choice, for its sent mark. */
  readonly sentKey: string | null;
  readonly top: number;
  readonly left: number;
  readonly boxTop: number;
}

export function OverviewSelectionToolbar(props: {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly targetsAt: (node: Node) => Recipients;
  readonly sentKeyAt: (node: Node) => string | null;
  readonly onOpen: (request: OverviewSendRequest) => void;
}) {
  const home = useHome();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<ReturnType<typeof observeSelectionActions> | null>(null);
  const [selection, setSelection] = useState<OverviewSelection | null>(null);
  const target = selection?.requireChoice ? null : (selection?.targets[0]?.ref ?? null);
  const sideChat = useSideChat({
    threadRef: target,
    readSettings: () => {
      const shell = target ? readThreadShell(target) : null;
      return {
        // A thread this client hasn't loaded gets the narrowest mode, never more access than it had.
        runtimeMode: shell?.runtimeMode ?? "approval-required",
        modelSelection: shell?.modelSelection ?? undefined,
      };
    },
    onError: (message) => toastManager.add({ type: "error", title: message }),
  });
  const { targetsAt, sentKeyAt } = props;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to document selectionchange to follow text selections in the report
  useEffect(() => {
    const root = props.rootRef.current;
    if (!root) return;
    const view = root.ownerDocument.defaultView ?? window;
    const clear = () => setSelection(null);
    const update = () => {
      const captured = captureAssistantTextSelection(root, view.getSelection());
      const source = captured?.source;
      const messageId = source?.dataset.assistantCitationSource;
      const environmentId = source?.dataset.assistantCitationEnvironment;
      const threadId = source?.dataset.assistantCitationThread;
      if (!captured || !messageId || !environmentId || !threadId) {
        clear();
        return;
      }
      const start = captured.range.startContainer;
      const rect = captured.range.getBoundingClientRect();
      const bounds = root.getBoundingClientRect();
      setSelection({
        citation: {
          version: 1,
          environmentId,
          threadId,
          messageId: MessageId.make(messageId),
          ...captured.selector,
        } as AssistantCitation,
        ...targetsAt(start),
        sentKey: sentKeyAt(start),
        top: Math.max(0, rect.top - bounds.top - 40),
        left: Math.max(0, Math.min(rect.left - bounds.left, bounds.width - 360)),
        boxTop: rect.bottom - bounds.top + 6,
      });
    };
    const actions = observeSelectionActions({
      element: root,
      getActionElement: () => toolbarRef.current,
      immediateMultiClick: true,
      onSelection: update,
      onDismiss: clear,
    });
    actionsRef.current = actions;
    root.ownerDocument.addEventListener("selectionchange", actions.selectionChanged);
    return () => {
      root.ownerDocument.removeEventListener("selectionchange", actions.selectionChanged);
      actions.dispose();
      actionsRef.current = null;
    };
  }, [props.rootRef, targetsAt, sentKeyAt]);

  if (!selection) return null;
  const tooLong = selection.citation.text.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH;
  const done = () => {
    props.rootRef.current?.ownerDocument.getSelection()?.removeAllRanges();
    actionsRef.current?.cancel();
    setSelection(null);
  };
  const open = (initialText: string, quote: AssistantCitation | null) => {
    props.onOpen({
      top: selection.boxTop,
      left: selection.left,
      targets: selection.targets,
      requireChoice: selection.requireChoice,
      selection: selection.citation,
      initialText,
      quote,
      sentKey: quote ? null : selection.sentKey,
    });
    done();
  };
  const askInSideChat = () => {
    const ref = target;
    if (!ref || !sideChat.openDraft(formatAssistantCitationForComposer(selection.citation))) return;
    done();
    home.openThread(ref.environmentId, ref.threadId);
  };

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Selection actions"
      className="absolute z-20 flex gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
      style={{ top: selection.top, left: selection.left }}
      onPointerDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape") done();
      }}
    >
      <Button size="sm" variant="ghost" onClick={() => open(selection.citation.text, null)}>
        <SendIcon aria-hidden="true" />
        Send as answer
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={tooLong}
        onClick={() => open("", selection.citation)}
      >
        <QuoteIcon aria-hidden="true" />
        {tooLong ? "Shorten selection" : "Cite"}
      </Button>
      <Button size="sm" variant="ghost" disabled={tooLong || !target} onClick={askInSideChat}>
        <MessagesSquareIcon aria-hidden="true" />
        Ask in side chat
      </Button>
    </div>
  );
}
