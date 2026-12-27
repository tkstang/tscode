// Custom (tkstang/inbox): Inbox shares the thread list's Space and never widens that list.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { inboxSections } from "@tscode/shared/mobile-spaces/inboxSections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useEffect, useRef } from "react";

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
  readonly automationKeys: ReadonlySet<string>;
  readonly filteredKeys: ReadonlySet<string>;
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
  const checksReply = (thread: EnvironmentThreadShell) =>
    allBlocked || id !== ALL_SPACE_ID || CAPTAIN_TITLE.test(thread.title);
  const requests = input.open
    ? input.waiting.filter(
        (thread) => !thread.replyAsks && !input.excludedEnvironmentIds.has(thread.environmentId),
      )
    : [];
  const rows = input.open
    ? input.waiting
        .filter((thread) => includes(thread) && (!thread.replyAsks || checksReply(thread)))
        .map((thread) => ({ type: "thread" as const, key: threadKey(thread), thread }))
    : [];
  const sections = inboxSections(rows, (row) => row.thread);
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
    sections,
    byKey,
    search,
    includes,
    checksReply,
  };
}
