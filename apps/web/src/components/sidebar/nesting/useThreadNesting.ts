import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useState } from "react";

import { isAwayRow, threadKeyOfRow } from "../superpin/superpinRows.logic";
import { mayHaveLaunchLink, requestLaunchLinks, useLaunchLinksStore } from "./launchLinks";
import {
  isRowShown,
  nestThreads,
  type ThreadNesting,
  withBusyRows,
  withCarriedRows,
} from "./threadNesting.logic";
import { setNestsUnfolded, useThreadNestingStore } from "./threadNestingStore";

type Thread = EnvironmentThreadShell;

const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const NO_LINKS = {};

/** Custom (tkstang/thread-nesting): the list with started threads under their starter. */
export function useThreadNesting(input: {
  /** Every loaded thread. One put under a thread that is gone goes by who started it again. */
  readonly threads: readonly Thread[];
  /** Project folders list flat rows. */
  readonly enabled: boolean;
  /** Filtered rows that list only while they are open. Rows nested there would go with them. */
  readonly filteredKeys: ReadonlySet<string>;
  /** Pinned, the main list and the superpins, with the `away` threads that belong there. */
  readonly pinned: readonly Thread[];
  readonly active: readonly Thread[];
  readonly superpins: { readonly hosts: readonly Thread[]; readonly solo: ReadonlySet<string> };
  /** The same Space's rows in Needs input and Working. */
  readonly away: readonly Thread[];
  /** Those of them whose section is open, by section. */
  readonly hosts: ReadonlyArray<readonly Thread[]>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  /** Custom (tkstang/metas-view): see `nestThreads`. */
  readonly familyOf: ((thread: Thread) => string | undefined) | undefined;
}) {
  const nestingOn = useThreadNestingStore((state) => state.enabled);
  const detachedKeys = useThreadNestingStore((state) => state.detached);
  const knownLinks = useLaunchLinksStore((state) => state.links);
  const retries = useLaunchLinksStore((state) => state.retries);
  const enabled = input.enabled && nestingOn;
  const links = enabled ? knownLinks : NO_LINKS;
  const connected = new Set(input.connectedEnvironmentIds);
  const unread = enabled
    ? [...new Set([...input.pinned, ...input.active, ...input.away, ...input.superpins.hosts])]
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
  const placed = useThreadNestingStore((state) => state.placed);
  const detached = new Set(detachedKeys);
  const places = new Set(enabled ? Object.values(placed) : []);
  const present = new Set(
    places.size === 0
      ? []
      : input.threads.flatMap((thread) =>
          thread.archivedAt === null && places.has(keyOf(thread)) ? [keyOf(thread)] : [],
        ),
  );
  const placeOf = (key: string) => {
    const place = enabled ? placed[key] : undefined;
    return place !== undefined && present.has(place) ? place : undefined;
  };
  const startedBy = (key: string) =>
    placeOf(key) ??
    (detached.has(key) ? null : ((links as Readonly<Record<string, string | null>>)[key] ?? null));
  const awayKeys = new Set(input.away.map(keyOf));
  const nesting = nestThreads<Thread>({
    sections: [input.pinned, input.active, input.superpins.hosts],
    away: input.away,
    hosts: input.hosts,
    holdsNoRows: input.filteredKeys,
    familyOf: input.familyOf,
    keyOf,
    startedBy: (key) =>
      input.superpins.solo.has(key) && !awayKeys.has(key) ? null : startedBy(key),
  });
  return {
    ...nesting,
    enabled,
    startedBy,
    withCarried: (rows: readonly Thread[]) => withCarriedRows(nesting, rows, keyOf),
    withBusy: (rows: readonly Thread[]) => withBusyRows(nesting, rows, keyOf),
  };
}

/** Which nested rows show, and the keys of every row drawn in order. */
export function useShownThreads(input: {
  readonly nesting: Pick<ThreadNesting<Thread>, "nests" | "parentKeys" | "busyKeys">;
  /** Every listed thread in order, whether its row is drawn or not. */
  readonly threadKeys: readonly string[];
  /** Their rows in order. A thread can have a second one. */
  readonly rowIds: readonly string[];
  readonly superpinned: ReadonlyMap<string, Thread>;
  readonly outlines: ReadonlyMap<string, { readonly collapsed: boolean }>;
  readonly openThreadKey: string | null;
}) {
  const { openThreadKey, outlines } = input;
  const { nests, parentKeys, busyKeys } = input.nesting;
  const unfoldedKeys = useThreadNestingStore((state) => state.unfolded);
  // The open thread unfolds its parent, until the user folds it while that thread is open.
  const [foldedFor, setFoldedFor] = useState<string | null>(null);
  // One that waits or works shows anyway, so it unfolds nothing.
  const openParentKey = openThreadKey === null ? undefined : parentKeys.get(openThreadKey);
  const unfoldsParent = openThreadKey !== null && !busyKeys.has(openThreadKey);
  const unfolded = new Set(unfoldedKeys);
  if (openParentKey !== undefined && unfoldsParent && foldedFor !== openThreadKey)
    unfolded.add(openParentKey);
  const shown = new Set(
    input.threadKeys.filter((key) =>
      isRowShown({
        key,
        openThreadKey,
        parentKeys,
        busyKeys,
        // One carried from another section has no outline there, and folds with its parent's.
        groupCollapsed:
          (outlines.get(key) ?? outlines.get(parentKeys.get(key) ?? ""))?.collapsed === true,
        isUnfolded: (parentKey) => unfolded.has(parentKey),
      }),
    ),
  );
  return {
    // A folded group can hide a thread's row, but never the one in Pinned, Needs you or Working.
    orderedThreadKeys: [
      ...new Set(
        input.rowIds
          .filter((id) => isAwayRow(id) || shown.has(id) || input.superpinned.has(id))
          .map(threadKeyOfRow),
      ),
    ],
    shownKeys: shown,
    /** Quiet ones, by the key of the thread they list under. */
    shownNested: new Map(
      [...nests].map(([key, { nested }]) => [
        key,
        nested.map(keyOf).filter((nestedKey) => shown.has(nestedKey)),
      ]),
    ),
    unfoldedKeys: unfolded,
    /** Folds or unfolds these, by the key of the thread they list under. */
    setNestsFolded: (keys: readonly string[], folded: boolean) => {
      setNestsUnfolded(keys, !folded);
      if (openParentKey !== undefined && keys.includes(openParentKey)) {
        setFoldedFor(folded ? openThreadKey : null);
      }
    },
  };
}
