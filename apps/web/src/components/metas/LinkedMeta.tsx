/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import type { ScopedThreadRef } from "@t3tools/contracts";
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
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { Meta } from "./contract";
import { followMeta, type Selection } from "./navigation";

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
      className="flex min-w-0 items-center gap-1"
      onKeyDown={openContextMenuFromKeyboard}
      onContextMenu={async (event) => {
        event.preventDefault();
        event.stopPropagation();
        const action = await readLocalApi()?.contextMenu.show(
          [
            { id: "details", label: "Open details" },
            { id: "thread", label: "Open thread", disabled: !open },
            { id: "copy", label: "Copy thread link", disabled: !href },
          ],
          { x: event.clientX, y: event.clientY },
          contextMenuSourceOf(event),
        );
        if (action === "details") details();
        if (action === "thread") open?.();
        if (action === "copy") copy();
      }}
    >
      <div className="min-w-0 flex-1">
        <ThreadDetailsControl onClick={details}>
          <Arrow />
          <span className="truncate">{meta.name}</span>
          {meta.closed && <span className="text-muted-foreground">Closed</span>}
        </ThreadDetailsControl>
      </div>
      {!href ? (
        <span className="text-xs text-muted-foreground">No thread link</span>
      ) : (
        <>
          <SharedTooltipTrigger
            label={reason ?? "Open its thread"}
            render={
              <ThreadDetailsControl
                part="icon"
                aria-label={reason ?? "Open its thread"}
                aria-disabled={!open}
                onClick={open}
              />
            }
          >
            <ArrowUpRightIcon />
          </SharedTooltipTrigger>
          {!open && (
            <SharedTooltipTrigger
              label="Copy thread link"
              render={
                <ThreadDetailsControl part="icon" aria-label="Copy thread link" onClick={copy} />
              }
            >
              <CopyIcon />
            </SharedTooltipTrigger>
          )}
        </>
      )}
    </div>
  );
}
