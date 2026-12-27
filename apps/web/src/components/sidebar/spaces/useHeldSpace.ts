// Custom (tkstang/inbox, tkstang/metas-view): the Space the sidebar holds, for the lists that share
// it without the thread list's project scope.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useUiStateStore } from "~/uiStateStore";
import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  resolveActiveSpaceId,
  resolveSpaceRowMembership,
} from "./sidebarSpaces.logic";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

export function useHeldSpace(input: {
  readonly open: boolean;
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly automationKeys: ReadonlySet<string>;
}) {
  const spaces = useSidebarSpacesStore((s) => s.spaces);
  const scopeKeys = useUiStateStore((ui) => ui.sidebarProjectScopeKeys);
  // A project filter that is no Space must not hide a row, so every Space then lists.
  const id = useSidebarSpacesStore((s) => resolveActiveSpaceId(s, scopeKeys)) ?? ALL_SPACE_ID;
  const space = spaces.find((s) => s.id === id);
  const onlyAutomations = id === AUTOMATIONS_SPACE_ID;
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
  return {
    id,
    onlyAutomations,
    includes: (thread: EnvironmentThreadShell) =>
      onlyAutomations
        ? input.automationKeys.has(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)))
        : !member || member(thread),
  };
}
