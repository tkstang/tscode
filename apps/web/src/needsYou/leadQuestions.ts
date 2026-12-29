// Custom (tkstang/needs-you-panel): what the threads under a lead's need, which its own chat shows too.
import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { wasThreadDeleted } from "@t3tools/client-runtime/state/deleted-threads";
import { threadsUnder } from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { useEffect } from "react";

import { useListedNeeds } from "../components/chat/needsCard/newestNeeds";
import {
  mayHaveLaunchLink,
  requestLaunchLinks,
  useLaunchLinksStore,
} from "../components/sidebar/nesting/launchLinks";
import { useThreadNestingStore } from "../components/sidebar/nesting/threadNestingStore";
import { useQuietThreadShells } from "../state/entities";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { useOpenQuestions } from "./openQuestions";

/**
 * Listed threads come first, even when detached. Other threads under the lead keep their fold.
 */
export function useLeadQuestions(leadKey: string | null) {
  const byThread = useOpenQuestions((state) => state.byThread);
  const listed = useListedNeeds(leadKey)?.listed?.openThreads((key) => byThread.has(key));
  const links = useLaunchLinksStore((state) => state.links);
  const placed = useThreadNestingStore((state) => state.placed);
  const detached = useThreadNestingStore((state) => state.detached);
  const shells = useQuietThreadShells();
  const retries = useLaunchLinksStore((state) => state.retries);
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const others = [...byThread.keys()].filter((key) => key !== leadKey);
  const shellByKey = new Map(
    (others.length === 0 ? [] : shells).map((shell) => [
      scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)),
      shell,
    ]),
  );
  // Threads the server must be asked about: one in the middle can be unknown here too.
  const unread = new Set<string>();
  const parentOf = (key: string) => {
    if (placed[key] !== undefined) return placed[key];
    if (detached.includes(key)) return null;
    if (links[key]) return links[key];
    const shell = shellByKey.get(key);
    if (links[key] === undefined && (!shell || mayHaveLaunchLink(shell))) unread.add(key);
    const from = shell?.delegatedFrom;
    if (from) return scopedThreadKey(scopeThreadRef(from.environmentId, from.threadId));
    // Not a fork: that is a thread of its own.
    const parentId =
      shell?.lineage.relationshipToParent === "subagent" ? shell.lineage.parentThreadId : null;
    return shell && parentId
      ? scopedThreadKey(scopeThreadRef(shell.environmentId, parentId))
      : null;
  };
  const under =
    leadKey === null
      ? []
      : threadsUnder(
          leadKey,
          others.filter((key) => !listed?.has(key)),
          parentOf,
        );
  // Text, so the effect runs when the threads change and not on each list. The retry count asks again
  // once a failed machine's wait ends.
  // A read that must fail would hold up the sidebar's own.
  const readable = [...unread].filter((key) => {
    const ref = parseScopedThreadKey(key);
    return ref !== null && live.has(ref.environmentId) && !wasThreadDeleted(key);
  });
  const asking = readable.length === 0 ? null : JSON.stringify([retries, ...readable]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers who started threads the sidebar doesn't list
  useEffect(() => {
    if (asking === null) return;
    const [, ...keys] = JSON.parse(asking) as [number, ...string[]];
    requestLaunchLinks(keys);
  }, [asking]);
  const group = (key: string) => ({
    key,
    title: shellByKey.get(key)?.title.trim() || listed?.get(key),
    questions: byThread.get(key)!,
  });
  return {
    listed: listed ? [...listed.keys()].map(group) : [],
    under: under.map(group),
  };
}
