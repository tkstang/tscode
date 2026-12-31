import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import * as scopes from "@tscode/shared/mobile-spaces/snoozeScope";
import { useQuestionSources } from "~/needsYou/questionSources";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShells } from "~/state/entities";
import { useReader } from "../../metas/reader";
import { useGroupNestingStore } from "../nesting/groupNestingStore";
import { readSpaceGroups } from "../spaces/heldNeeds";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";

export type { SnoozeScope } from "@tscode/shared/mobile-spaces/snoozeScope";

const metas = () => useReader.getState().index.store.getState().data;

export const threadScopes = (thread: Thread) =>
  scopes.threadScopes(thread, { teams: useQuestionSources.getState().teams, metas: metas() });

export const scopeThreads = (scope: scopes.SnoozeScope) =>
  scopes.scopeThreads(scope, {
    threads: readThreadShells,
    projectGroups: () => readSpaceGroups(appAtomRegistry),
    spaces: () => useSidebarSpacesStore.getState().spaces,
    relations: () => {
      const sources = useQuestionSources.getState();
      return scope.kind === "captain" ? { ...sources, rest: sources.restWithSnoozed() } : sources;
    },
    groupLinks: () => useGroupNestingStore.getState().links,
    metas,
  });
