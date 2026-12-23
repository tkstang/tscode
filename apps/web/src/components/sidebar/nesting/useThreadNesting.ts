import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useState } from "react";

import { mayHaveLaunchLink, requestLaunchLinks, useLaunchLinksStore } from "./launchLinks";
import { isRowShown, nestThreads, type ThreadNesting } from "./threadNesting.logic";
import { setNestUnfolded, useThreadNestingStore } from "./threadNestingStore";

type Thread = EnvironmentThreadShell;

const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const NO_LINKS = {};

/** Custom (tkstang/thread-nesting): Pinned and Active with started threads under their starter. */
export function useThreadNesting(input: {
  /** Project folders list flat rows. */
  readonly enabled: boolean;
  /** Filtered rows that list only while they are open. Rows nested there would go with them. */
  readonly filteredKeys: ReadonlySet<string>;
  readonly pinned: readonly Thread[];
  readonly active: readonly Thread[];
  /** The same Space's rows in Needs input and Working. */
  readonly away: readonly Thread[];
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
}) {
  const nestingOn = useThreadNestingStore((state) => state.enabled);
  const detachedKeys = useThreadNestingStore((state) => state.detached);
  const knownLinks = useLaunchLinksStore((state) => state.links);
  const retries = useLaunchLinksStore((state) => state.retries);
  const enabled = input.enabled && nestingOn;
  const links = enabled ? knownLinks : NO_LINKS;
  const connected = new Set(input.connectedEnvironmentIds);
  const unread = enabled
    ? [...input.pinned, ...input.active, ...input.away]
        .filter((thread) => mayHaveLaunchLink(thread) && connected.has(thread.environmentId))
        .map(keyOf)
        .filter((key) => knownLinks[key] === undefined)
    : [];
  // Text, so the effect runs when the threads to read change and not on each of their updates. The
  // retry count asks again once a failed machine's wait ends.
  const request = unread.length === 0 ? null : JSON.stringify([retries, ...unread]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers which thread started each newly listed one
  useEffect(() => {
    if (request === null) return;
    const [, ...keys] = JSON.parse(request) as [number, ...string[]];
    requestLaunchLinks(keys);
  }, [request]);
  const detached = new Set(detachedKeys);
  return nestThreads<Thread>({
    sections: [input.pinned, input.active],
    away: input.away,
    holdsNoRows: input.filteredKeys,
    keyOf,
    startedBy: (key) =>
      detached.has(key) ? null : ((links as Readonly<Record<string, string | null>>)[key] ?? null),
  });
}

/** Which nested rows show, and the keys of every row drawn in order. */
export function useShownThreads(input: {
  readonly nesting: Pick<ThreadNesting<Thread>, "nests" | "parentKeys">;
  /** Every listed thread in order, whether its row is drawn or not. */
  readonly threadKeys: readonly string[];
  readonly outlines: ReadonlyMap<string, { readonly collapsed: boolean }>;
  readonly openThreadKey: string | null;
}) {
  const { openThreadKey, outlines } = input;
  const { nests, parentKeys } = input.nesting;
  const unfoldedKeys = useThreadNestingStore((state) => state.unfolded);
  // The open thread unfolds its parent, until the user folds it while that thread is open.
  const [foldedFor, setFoldedFor] = useState<string | null>(null);
  const openParentKey = openThreadKey === null ? undefined : parentKeys.get(openThreadKey);
  const unfolded = new Set(unfoldedKeys);
  if (openParentKey !== undefined && foldedFor !== openThreadKey) unfolded.add(openParentKey);
  const shown = new Set(
    input.threadKeys.filter((key) =>
      isRowShown({
        key,
        openThreadKey,
        parentKeys,
        groupCollapsed: outlines.get(key)?.collapsed === true,
        isUnfolded: (parentKey) => unfolded.has(parentKey),
      }),
    ),
  );
  return {
    orderedThreadKeys: input.threadKeys.filter((key) => shown.has(key)),
    shownKeys: shown,
    /** By the key of the thread they list under. */
    shownNested: new Map(
      [...nests].map(([key, { nested }]) => [
        key,
        nested.map(keyOf).filter((nestedKey) => shown.has(nestedKey)),
      ]),
    ),
    unfoldedKeys: unfolded,
    toggleNest: (key: string) => {
      const unfold = !unfolded.has(key);
      setNestUnfolded(key, unfold);
      if (key === openParentKey) setFoldedFor(unfold ? null : openThreadKey);
    },
  };
}
