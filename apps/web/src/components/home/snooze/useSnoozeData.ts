import { useAtomValue } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { quietThreadShellList } from "@t3tools/client-runtime/state/thread-shell";
import {
  buildSnoozeView,
  type SnoozeNode,
  type SnoozeViewInput,
} from "@tscode/shared/mobile-spaces/snoozeView.logic";
import { useSidebarProjectSnapshots } from "~/hooks/useSidebarProjectGroups";
import { useOpenQuestions } from "~/needsYou/openQuestions";
import { useQuestionSources } from "~/needsYou/questionSources";
import { readReplyAsks, useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { useHiddenThreadKeys, useServerConfigEnvironmentIds } from "~/state/entities";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { environmentSessionStatesAtom } from "~/state/session";
import { environmentThreadShells } from "~/state/threads";
import { useSnoozeWakeClock } from "../../Sidebar.logic";
import { previewSnooze, previewSpace } from "../../sidebar/bulk/bulkSnooze";
import { useGroupNestingStore } from "../../sidebar/nesting/groupNestingStore";
import { compileHolds, rolledNeeds } from "../../sidebar/spaces/heldNeeds.logic";
import { useNeedSnoozes } from "../../sidebar/spaces/needSnoozeStore";
import { useSidebarSpacesStore } from "../../sidebar/spaces/sidebarSpacesStore";
import { useSpaceFollow } from "../../sidebar/spaces/spaceFollow";
import { keyOf } from "../../sidebar/viewThreads";
import { useHome } from "../HomePage";
import { snoozedRows, type Action } from "./snoozePage.logic";

// The sidebar's quiet list already excludes hidden tags. A group action still reaches those threads.
const shellsAtom = quietThreadShellList(environmentThreadShells.threadShellsAtom);

// readReplyAsks and the planner read stores imperatively. Pass their snapshots across the
// memoization boundary so a change invalidates the preview even if this row's totals stay put.
function underlying(
  shells: SnoozeViewInput["threads"],
  _records: ReturnType<typeof useReplyAsksStore.getState>["records"],
  _questions: ReturnType<typeof useOpenQuestions.getState>,
  _sources: ReturnType<typeof useQuestionSources.getState>,
) {
  return readReplyAsks(shells, true);
}

export function useSnoozeData() {
  const { filteredKeys } = useHome();
  const shells = useAtomValue(shellsAtom);
  const tags = useHiddenThreadKeys();
  const questions = useOpenQuestions();
  const records = useReplyAsksStore((s) => s.records);
  const sources = useQuestionSources();
  const choices = useNeedSnoozes();
  const spaces = useSidebarSpacesStore((s) => s.spaces);
  const groupLinks = useGroupNestingStore((s) => s.links);
  const groups = useSidebarProjectSnapshots({});
  const { following, takingOver } = useSpaceFollow();
  const clock = useSnoozeWakeClock(shells);
  const configured = useServerConfigEnvironmentIds();
  const sessions = useAtomValue(environmentSessionStatesAtom(environmentIdsKey([...configured])));
  const projectGroups = pickableProjectGroups(groups);
  const { marked, unread, questionsStale } = underlying(shells, records, questions, sources);
  const input: SnoozeViewInput = {
    threads: marked,
    spaces,
    groupLinks,
    projectGroups,
    choices,
    outside: compileHolds(spaces, projectGroups, choices),
    allQuestions: questions.allByThread,
    now: clock,
    rolledNeeds,
    parentOf: (key) => sources.parentOf(key, ""),
    isHidden: (t) =>
      filteredKeys.has(keyOf(t)) ||
      tags.has(threadKey({ environmentId: t.environmentId, threadId: t.id })),
  };
  const nodes = buildSnoozeView(input);
  return {
    nodes,
    ...snoozedRows(nodes, input),
    unchecked: new Set(unread.map(keyOf)),
    questionsStale: questionsStale || questions.list?.truncated === true,
    following: takingOver || (following && !choices.localOnly),
    configured,
    sessions,
  };
}

export function previewFor(
  data: ReturnType<typeof useSnoozeData>,
  node: SnoozeNode,
  action: Action,
  until: string,
) {
  const { scope } = node;
  if (!scope) return null;
  if (scope.kind === "space") {
    if (data.following || (node.needs.by === "own") !== (action === "release")) return null;
    return previewSpace(scope.id, action === "release" ? null : until);
  }
  return previewSnooze(scope, action, until);
}
