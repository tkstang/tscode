// Custom (tkstang/inbox): Inbox has its own Space and never widens the ordinary list.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { inboxSections } from "@t3tools/client-runtime/mobile-spaces/inboxSections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useEffect, useRef } from "react";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { sidebarScrollTop } from "../sidebarViewStore";
import { CAPTAIN_TITLE } from "../captains/captains.logic";
import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  resolveSpaceRowMembership,
} from "../spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { useSpaceFollow } from "../spaces/spaceFollow";

const SPACE_KEY = "tkstang:inbox:space";
const threadKey = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function selectInboxSpace(id: string) {
  clearSidebarSelection();
  sidebarScrollTop.inbox = 0;
  writeLocalStorageValue(SPACE_KEY, id, ALL_SPACE_ID, Schema.String);
}

export function useInbox(input: {
  readonly open: boolean;
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly waiting: readonly EnvironmentThreadShell[];
  readonly automationKeys: ReadonlySet<string>;
  readonly filteredKeys: ReadonlySet<string>;
}) {
  const [saved] = useLocalStorage(SPACE_KEY, ALL_SPACE_ID, Schema.String);
  const [allBlocked, setAllBlocked] = useLocalStorage(
    "tkstang:inbox:all-blocked",
    false,
    Schema.Boolean,
  );
  const spaces = useSidebarSpacesStore((s) => s.spaces);
  const automations = useSidebarSpacesStore((s) => s.automationsSpaceEnabled);
  const ready = useSpaceFollow((s) => !s.following || s.status === "current");
  const space = spaces.find((s) => s.id === saved);
  const onlyAutomations = saved === AUTOMATIONS_SPACE_ID && automations;
  const id = space || onlyAutomations ? saved : ALL_SPACE_ID;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- retire a deleted Space only after the followed snapshot has arrived
  useEffect(() => {
    if (input.open && ready && saved !== id) selectInboxSpace(id);
  }, [input.open, ready, saved, id]);

  const projects = new Map(
    (input.open && space ? input.groups : []).map((group) => [
      group.projectKey,
      group.memberProjectRefs,
    ]),
  );
  const member =
    input.open && space
      ? resolveSpaceRowMembership({
          space,
          spaces,
          pickableKeys: [...projects.keys()],
          memberProjectKeys: (key) =>
            projects.get(key)?.map((ref) => ref.environmentId + ":" + ref.projectId) ?? [],
        })
      : null;
  const includes = (thread: EnvironmentThreadShell) =>
    !input.excludedEnvironmentIds.has(thread.environmentId) &&
    (onlyAutomations ? input.automationKeys.has(threadKey(thread)) : !member || member(thread));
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
