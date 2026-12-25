import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useState } from "react";

import { mayHaveLaunchLink, requestLaunchLinks, useLaunchLinksStore } from "./launchLinks";
import {
  isRowShown,
  nestThreads,
  type ThreadNesting,
  withNestedBeside,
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
  readonly pinned: readonly Thread[];
  readonly active: readonly Thread[];
  readonly superpins: { readonly hosts: readonly Thread[]; readonly solo: ReadonlySet<string> };
  /** The same Space's rows in Needs input and Working. */
  readonly away: readonly Thread[];
  /** Those of them whose section is open. A closed one would hide what nests there. */
  readonly hosts: ReadonlyArray<readonly Thread[]>;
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
    ? [...input.pinned, ...input.active, ...input.away, ...input.superpins.hosts]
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
  const nesting = nestThreads<Thread>({
    sections: [input.pinned, input.active, input.superpins.hosts],
    away: input.away,
    hosts: input.hosts,
    holdsNoRows: input.filteredKeys,
    keyOf,
    startedBy: (key) => (input.superpins.solo.has(key) ? null : startedBy(key)),
  });
  return {
    ...nesting,
    enabled,
    startedBy,
    /** `rows` of a section, with what lists under each right after it, also from another section. */
    withCarried: (rows: readonly Thread[]) => withNestedBeside(nesting, rows, keyOf),
  };
}

/** Which nested rows show, and the keys of every row drawn in order. */
export function useShownThreads(input: {
  readonly nesting: Pick<ThreadNesting<Thread>, "nests" | "parentKeys" | "busyKeys">;
  /** Every listed thread in order, whether its row is drawn or not. */
  readonly threadKeys: readonly string[];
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
      [...nests].map(([key, { busy, nested }]) => [
        key,
        [...busy, ...nested].map(keyOf).filter((nestedKey) => shown.has(nestedKey)),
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
