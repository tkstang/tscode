// custom: the two sidebar views that follow launch links across Spaces (tkstang/superpin)
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { SpaceRow } from "@t3tools/client-runtime/state/every-space-rows";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect } from "react";

import { mayHaveLaunchLink, requestLaunchLinks, useLaunchLinksStore } from "./nesting/launchLinks";
import { useThreadNestingStore } from "./nesting/threadNestingStore";
import type { SpaceRouteReveal } from "./spaces/useSpaceRouteReveal";

export type ThreadRow = Pick<SpaceRow, "environmentId" | "id">;
/** As scopedThreadKey, for the rows a Space's rule reads too. */
export const keyOf = (thread: ThreadRow) => `${thread.environmentId}:${thread.id}`;

export function useThreadOrigins(threads: readonly EnvironmentThreadShell[]) {
  const links = useLaunchLinksStore((state) => state.links);
  const placed = useThreadNestingStore((state) => state.placed);
  const threadByKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const launchLink = (key: string) => {
    if (links[key] !== undefined) return links[key];
    const thread = threadByKey.get(key);
    return thread && mayHaveLaunchLink(thread) ? undefined : null;
  };
  return { threadByKey, placed, launchLink };
}

export type ThreadOrigins = ReturnType<typeof useThreadOrigins>;

export function useViewLaunchLinks(
  unknown: ReadonlySet<string>,
  threadByKey: ThreadOrigins["threadByKey"],
  connectedEnvironmentIds: readonly EnvironmentId[],
) {
  const retries = useLaunchLinksStore((state) => state.retries);
  const connected = new Set(connectedEnvironmentIds);
  const unread = [...unknown].filter((key) => connected.has(threadByKey.get(key)!.environmentId));
  // Text, so the effect runs when the threads to read change, as in useThreadNesting.
  const request = unread.length === 0 ? null : JSON.stringify([retries, ...unread]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers which thread started each one in the open view
  useEffect(() => {
    if (request === null) return;
    const [, ...keys] = JSON.parse(request) as [number, ...string[]];
    requestLaunchLinks(keys);
  }, [request]);
}

export function waitingCounts(
  needsInputThreads: readonly EnvironmentThreadShell[],
  filteredKeys: ReadonlySet<string>,
  members: { readonly has: (key: string) => boolean },
) {
  const waiting = needsInputThreads.filter((thread) => {
    const key = keyOf(thread);
    return members.has(key) && !filteredKeys.has(key);
  });
  const needApproval = waiting.filter(
    (thread) => resolveThreadListRowStatus(thread) === "approval",
  ).length;
  return { needInput: waiting.length - needApproval, needApproval };
}

/** The held Space's rule, and only what the view includes. */
export function onlyViewThreads(
  reveal: Pick<SpaceRouteReveal, "includes">,
  only: ((thread: ThreadRow) => boolean) | null,
): Pick<SpaceRouteReveal, "includes"> {
  if (only === null) return reveal;
  const { includes } = reveal;
  return { includes: (row) => only(row) && (includes?.(row) ?? true) };
}
