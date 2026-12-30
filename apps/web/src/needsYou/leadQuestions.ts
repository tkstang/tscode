// Custom (tkstang/needs-you-panel): what the threads under a lead's need, which its own chat shows too.
import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { wasThreadDeleted } from "@t3tools/client-runtime/state/deleted-threads";
import { leadQuestions } from "@tscode/shared/mobile-spaces/listedNeeds";
import { useEffect } from "react";

import { useListedNeeds } from "../components/chat/needsCard/newestNeeds";
import {
  mayHaveLaunchLink,
  requestLaunchLinks,
  useLaunchLinksStore,
} from "../components/sidebar/nesting/launchLinks";
import { useRestCandidates } from "../components/sidebar/spaces/useSidebarInboxThreads";
import { useThreadNestingStore } from "../components/sidebar/nesting/threadNestingStore";
import { useQuietThreadShells } from "../state/entities";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { useCaptainTeams } from "./captainTeams";
import { useOpenQuestions } from "./openQuestions";

/**
 * Listed threads come first, even when detached, then a captain's team. Other threads under the lead
 * keep their fold.
 */
export function useLeadQuestions(leadKey: string | null) {
  const byThread = useOpenQuestions((state) => state.byThread);
  const report = useListedNeeds(leadKey)?.listed ?? null;
  const links = useLaunchLinksStore((state) => state.links);
  const placed = useThreadNestingStore((state) => state.placed);
  const detached = useThreadNestingStore((state) => state.detached);
  const shells = useQuietThreadShells();
  const retries = useLaunchLinksStore((state) => state.retries);
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const hasOthers = byThread.size > (leadKey && byThread.has(leadKey) ? 1 : 0);
  const shellByKey = new Map(
    (hasOthers ? shells : []).map((shell) => [
      scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)),
      shell,
    ]),
  );
  // Threads the server must be asked about: one in the middle can be unknown here too.
  const unread = new Set<string>();
  const parentOf = (key: string) => {
    const place = placed[key];
    // As in the lists, a place under an archived thread doesn't count.
    if (place !== undefined && (place === leadKey || shellByKey.get(place)?.archivedAt === null))
      return place;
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
      : unread.has(key)
        ? undefined
        : null;
  };
  // custom: a captain also shows what its team asks (tkstang/captain-team)
  const teams = useCaptainTeams((state) => state.teams);
  const rest = useRestCandidates(
    hasOthers && teams.some((team) => team.captain === leadKey && team.rest),
  );
  const groups = leadQuestions(leadKey, byThread, report, shellByKey, parentOf, teams, rest);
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
  return groups;
}
