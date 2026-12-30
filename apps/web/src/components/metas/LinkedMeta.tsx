/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { bulkSnoozeMenu } from "../sidebar/bulk/BulkSnoozeItems";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseThreadLinkHref, threadLinkCandidates } from "@t3tools/shared/threadLinks";
import { useNavigate } from "@tanstack/react-router";
import { ArrowDownIcon, ArrowUpIcon, ArrowUpRightIcon, CopyIcon } from "lucide-react";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { openLinkedThreadRead, resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { readLocalApi } from "~/localApi";
import { readThreadShell, useQuietThreadShell } from "~/state/entities";
import { useEnvironmentConnected, useEnvironmentSaved } from "~/state/environments";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useLinkedEnvironmentLabel } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { buildThreadRouteParams } from "~/threadRoutes";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
} from "../chat/threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { Meta } from "./contract";
import { followMeta, type Selection } from "./navigation";

const NOTE_CLASS = "shrink-0 text-2xs font-medium text-muted-foreground";

function useLeadThread(ref: ScopedThreadRef, href: string | null) {
  const navigate = useNavigate();
  const owner = useOwnerWindow();
  const link = href ? parseThreadLinkHref(href) : null;
  const candidates = link ? threadLinkCandidates(link, ref.environmentId) : [];
  const target = candidates[0];
  const environment = target?.environmentId ?? null;
  const saved = useEnvironmentSaved(environment);
  const connected = useEnvironmentConnected(environment);
  const linked = useLinkedEnvironmentLabel(
    target && !connected && environment !== ref.environmentId ? ref.environmentId : null,
    environment ?? ref.environmentId,
  );
  const shell = useQuietThreadShell(target ?? null);
  const lookup = useEnvironmentQuery(
    target && saved && connected && !shell
      ? orchestrationEnvironment.threadLinkMetadata({
          environmentId: target.environmentId,
          input: { threadIds: candidates.map((item) => item.threadId) },
        })
      : null,
  );
  if (!target) return { reason: "No thread link" };
  if (linked !== undefined && !connected)
    return {
      open: () =>
        openLinkedThreadRead({
          panelRef: ref,
          target: { viaEnvironmentId: ref.environmentId, ...target, label: linked, title: null },
          intent: "primary",
          navigate,
        }),
    };
  if (!saved || !connected)
    return { reason: saved ? "Environment offline" : "Environment isn’t linked" };
  const found = shell ? target : candidates.find((item) => lookup.data?.[item.threadId]);
  if (!found)
    return {
      reason: lookup.error
        ? "Thread unavailable"
        : lookup.isSuccess && !lookup.isPending
          ? "Thread not found"
          : "Checking thread…",
    };
  return {
    open: () =>
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(
          resolveThreadOpenRoute(found, readThreadShell(found), owner !== window),
        ),
      }),
  };
}

export function LinkedMeta({
  threadRef,
  selection,
  meta,
  parent,
}: {
  threadRef: ScopedThreadRef;
  selection: Selection;
  meta: Meta;
  parent: boolean;
}) {
  const href = meta.sessions.find((item) => item.role === "lead")?.threadLink ?? null;
  const { open, reason } = useLeadThread(threadRef, href);
  const details = () => followMeta(threadRef, selection, meta.id);
  const copy = () => {
    if (href) void writeTextToClipboard(href);
  };
  const Arrow = parent ? ArrowUpIcon : ArrowDownIcon;
  return (
    <div
      className={THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS}
      onKeyDown={openContextMenuFromKeyboard}
      onContextMenu={async (event) => {
        event.preventDefault();
        event.stopPropagation();
        const snoozes = bulkSnoozeMenu([{ kind: "meta", id: meta.id }]);
        const action = await readLocalApi()?.contextMenu.show(
          [
            { id: "details", label: "Open details" },
            { id: "thread", label: "Open thread", disabled: !open },
            ...snoozes.items,
            { id: "copy", label: "Copy thread link", disabled: !href },
          ],
          { x: event.clientX, y: event.clientY },
          contextMenuSourceOf(event),
        );
        if (snoozes.handle(action)) return;
        if (action === "details") details();
        if (action === "thread") open?.();
        if (action === "copy") copy();
      }}
    >
      <ThreadDetailsControl part="primary" onClick={details}>
        <Arrow
          role="img"
          aria-label={parent ? "Parent" : "Child"}
          className={THREAD_DETAILS_PANEL_ICON_CLASS}
        />
        <span dir="auto" className="min-w-0 truncate">
          {meta.name}
        </span>
        {meta.closed && <span className={NOTE_CLASS}>Closed</span>}
      </ThreadDetailsControl>
      {!href ? (
        <span className={NOTE_CLASS + " pe-2.5"}>No thread link</span>
      ) : (
        <div className="flex shrink-0 items-center gap-1 pe-1">
          <SharedTooltipTrigger
            label={reason ?? "Open its thread"}
            render={
              <ThreadDetailsControl
                part="icon"
                tone="primary"
                aria-label={reason ?? "Open its thread"}
                aria-disabled={!open}
                onClick={open}
              />
            }
          >
            <ArrowUpRightIcon className="size-3.5" />
          </SharedTooltipTrigger>
          {!open && (
            <SharedTooltipTrigger
              label="Copy thread link"
              render={
                <ThreadDetailsControl
                  part="icon"
                  tone="primary"
                  aria-label="Copy thread link"
                  onClick={copy}
                />
              }
            >
              <CopyIcon className="size-3.5" />
            </SharedTooltipTrigger>
          )}
        </div>
      )}
    </div>
  );
}
