// Custom (tkstang/inbox): Inbox shares the thread list's Space and never widens that list.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { InboxSort, listInbox } from "@tscode/shared/mobile-spaces/inboxSections";
import { NEED_KINDS, type NeedKind } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useEffect, useRef, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { CAPTAIN_TITLE } from "../captains/captains.logic";
import { ALL_SPACE_ID } from "../spaces/sidebarSpaces.logic";
import { useHeldSpace } from "../spaces/useHeldSpace";

const threadKey = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function useInbox(input: {
  readonly open: boolean;
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly waiting: readonly EnvironmentThreadShell[];
  /** Open threads at rest that need nothing. */
  readonly idle: readonly EnvironmentThreadShell[];
  readonly automationKeys: ReadonlySet<string>;
  readonly filteredKeys: ReadonlySet<string>;
  /** What the filters leave out once nothing counts as waiting. */
  readonly filteredIdleKeys: ReadonlySet<string>;
}) {
  const [allBlocked, setAllBlocked] = useLocalStorage(
    "tkstang:inbox:all-blocked",
    false,
    Schema.Boolean,
  );
  const held = useHeldSpace(input);
  const { id, onlyAutomations } = held;
  const includes = (thread: EnvironmentThreadShell) =>
    !input.excludedEnvironmentIds.has(thread.environmentId) && held.includes(thread);
  const search = (thread: EnvironmentThreadShell) =>
    includes(thread) && (onlyAutomations || !input.filteredKeys.has(threadKey(thread)));
  // In All, a guess from a reply's wording stays out. A captain's doesn't.
  const isListed = (thread: EnvironmentThreadShell) =>
    !thread.replyAsks ||
    allBlocked ||
    id !== ALL_SPACE_ID ||
    thread.replyNeeds !== undefined ||
    CAPTAIN_TITLE.test(thread.title);
  const requests = input.open
    ? input.waiting.filter(
        (thread) =>
          (!thread.replyAsks || thread.openQuestions !== undefined) &&
          !input.excludedEnvironmentIds.has(thread.environmentId),
      )
    : [];
  const rows = input.open
    ? input.waiting
        .filter((thread) => includes(thread) && isListed(thread))
        .map((thread) => ({ type: "thread" as const, key: threadKey(thread), thread }))
    : [];
  // custom: the order and the one kind to show (tkstang/needs-kinds)
  const [sort, setSort] = useLocalStorage("tkstang:inbox:sort", "quickest", InboxSort);
  // custom: threads that need nothing, for a look at everything open (tkstang/list-order)
  const [showIdle, setShowIdle] = useLocalStorage("tkstang:inbox:idle", false, Schema.Boolean);
  const [chosenKind, setKind] = useState<NeedKind | null>(null);
  const hasKind = (thread: EnvironmentThreadShell, kind: NeedKind) =>
    thread.replyNeeds?.some((need) => need.kinds.includes(kind)) === true;
  const kinds = NEED_KINDS.flatMap((kind) => {
    const count = rows.filter(({ thread }) => hasKind(thread, kind)).length;
    return count > 0 ? [{ kind, count }] : [];
  });
  // The last thread of a kind can go while only that kind shows.
  const kind = kinds.some((listed) => listed.kind === chosenKind) ? chosenKind : null;
  const listed = kind === null ? rows : rows.filter(({ thread }) => hasKind(thread, kind));
  // A blocked thread left out above is still open, so it lists here instead of nowhere.
  const idle =
    input.open && showIdle && kind === null
      ? [
          ...input.waiting.filter(
            (thread) =>
              includes(thread) &&
              !isListed(thread) &&
              (onlyAutomations || !input.filteredIdleKeys.has(threadKey(thread))),
          ),
          ...input.idle.filter(search),
        ].map((thread) => ({ type: "thread" as const, key: threadKey(thread), thread }))
      : [];
  const sections = listInbox({ rows: listed, idle, sort, threadOf: (row) => row.thread });
  const idleKeys = new Set(idle.map(({ key }) => key));
  const byKey = new Map(
    sections.flatMap((item) => (item.type === "thread" ? [[item.key, item.thread] as const] : [])),
  );
  const previousRows = useRef(byKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prune resolved requests without touching selections in a separate Space window
  useEffect(() => {
    const previous = previousRows.current;
    previousRows.current = byKey;
    if (!input.open) return;
    const selection = useThreadSelectionStore.getState();
    const gone = [...selection.selectedThreadKeys].filter(
      (key) => previous.has(key) && !byKey.has(key),
    );
    if (gone.length) selection.removeFromSelection(gone);
  }, [input.open, byKey]);
  return {
    id,
    requests,
    allBlocked,
    setAllBlocked,
    sort,
    setSort,
    showIdle,
    setShowIdle,
    idleKeys,
    kinds,
    kind,
    setKind,
    sections,
    byKey,
    search,
    includes,
  };
}
