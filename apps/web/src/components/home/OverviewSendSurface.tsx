/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/overview-send): answer the report's choices and ask follow-ups from Overview.
// See fork/features/overview-send.md.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type MouseEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { readThreadShell } from "../../state/entities";
import { choicePrefill, sentKey } from "./overviewSend.logic";
import {
  ancestorItems,
  itemPath,
  leadOf,
  ownText,
  threadRefNear,
  useOverviewSent,
} from "./overviewSend";
import { OverviewSelectionToolbar } from "./OverviewSelectionToolbar";
import {
  OverviewSendBox,
  type OverviewSendRequest,
  type OverviewSendTarget,
} from "./OverviewSendBox";

export interface OverviewSendSource {
  readonly captain: OverviewSendTarget;
  readonly runId: string;
}

const SENT_MARK_CSS = `[data-overview-send-root] li[data-overview-sent]::before {
  content: attr(data-overview-sent);
  float: right;
  margin-left: 0.75rem;
  font-size: 11px;
  color: var(--success, #22c55e);
}`;

const sameRef = (a: ScopedThreadRef, b: ScopedThreadRef) =>
  a.environmentId === b.environmentId && a.threadId === b.threadId;

/** The targets for a spot in the report: the thread linked nearest to it, then the captain. */
export function sendTargets(node: Node, root: HTMLElement, captain: OverviewSendTarget) {
  const { ref, requireChoice } = threadRefNear(node, root);
  const targets =
    !ref || sameRef(ref, captain.ref)
      ? [captain]
      : [{ ref, title: readThreadShell(ref)?.title ?? "That thread" }, captain];
  return { targets, requireChoice };
}

/** The send box's prefill for a list item, or null when it isn't a choice. */
export function choiceOf(item: HTMLLIElement, root: HTMLElement): string | null {
  return choicePrefill(leadOf(item), ancestorItems(item, root).map(ownText));
}

/** Where a box opens under `rect`, in `root`'s coordinates. */
export function boxPosition(rect: DOMRect, root: HTMLElement): { top: number; left: number } {
  const bounds = root.getBoundingClientRect();
  const width = Math.min(480, bounds.width - 16);
  return {
    top: rect.bottom - bounds.top + 6,
    left: Math.max(0, Math.min(rect.left - bounds.left, bounds.width - width)),
  };
}

export function OverviewSendSurface(props: {
  readonly source: OverviewSendSource;
  readonly children: ReactNode;
}) {
  const { source } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState<(OverviewSendRequest & { key: string }) | null>(null);
  const open = (next: OverviewSendRequest) => {
    const key = JSON.stringify([
      source.runId,
      next.sentKey,
      next.initialText,
      next.requireChoice,
      next.quote,
      next.requireChoice &&
        next.selection && [next.selection.messageId, next.selection.start, next.selection.end],
      next.targets.map(({ ref }) => ref),
    ]);
    // Reopening the same answer keeps its draft, pending send and unconfirmed-send warning.
    setRequest((current) => (current?.key === key ? current : { ...next, key }));
  };
  const sent = useOverviewSent((state) => state.sent);
  const reportKey = {
    environmentId: source.captain.ref.environmentId,
    threadId: source.captain.ref.threadId,
    runId: source.runId,
  };

  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    if (!event.metaKey || !root || !(event.target instanceof Element)) return;
    if (event.target.closest("a, button")) return;
    const item = event.target.closest("li");
    if (!item || !root.contains(item)) return;
    const prefill = choiceOf(item, root);
    if (prefill === null) return;
    event.preventDefault();
    event.stopPropagation();
    const line = item.firstElementChild ?? item;
    open({
      ...boxPosition(line.getBoundingClientRect(), root),
      ...sendTargets(item, root, source.captain),
      initialText: prefill,
      quote: null,
      sentKey: sentKey(reportKey, itemPath(item, root), prefill),
    });
  };

  const targetsAt = (node: Node) =>
    rootRef.current
      ? sendTargets(node, rootRef.current, source.captain)
      : { targets: [source.captain], requireChoice: true };
  const sentKeyAt = (node: Node) => {
    const root = rootRef.current;
    const item = (node instanceof Element ? node : node.parentElement)?.closest("li");
    const prefill = root && item && root.contains(item) ? choiceOf(item, root) : null;
    return prefill === null || !root || !item
      ? null
      : sentKey(reportKey, itemPath(item, root), prefill);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks sent choices on list items ChatMarkdown renders; it owns those nodes, so the marks are attributes set after each render
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    for (const [index, item] of root.querySelectorAll("li").entries()) {
      const prefill = choiceOf(item, root);
      const mark = prefill === null ? undefined : sent[sentKey(reportKey, String(index), prefill)];
      if (mark) {
        const time = new Date(mark.at).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        });
        item.dataset.overviewSent = `✓ Sent to ${mark.to} · ${time}`;
      } else {
        delete item.dataset.overviewSent;
      }
    }
  });

  return (
    <div ref={rootRef} className="relative" data-overview-send-root="">
      <style>{SENT_MARK_CSS}</style>
      <div onClickCapture={onClickCapture}>{props.children}</div>
      <OverviewSelectionToolbar
        rootRef={rootRef}
        targetsAt={targetsAt}
        sentKeyAt={sentKeyAt}
        onOpen={open}
      />
      {request ? (
        <OverviewSendBox
          key={request.key}
          request={request}
          onClose={() => setRequest((current) => (current === request ? null : current))}
        />
      ) : null}
    </div>
  );
}
