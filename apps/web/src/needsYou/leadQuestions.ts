// Custom (tkstang/needs-you-panel): what the threads under a lead's need, which its own chat shows too.
import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { wasThreadDeleted } from "@t3tools/client-runtime/state/deleted-threads";
import { leadQuestions, relatedQuestionThreads } from "@tscode/shared/mobile-spaces/listedNeeds";
import { questionMetas } from "@tscode/shared/metas-view";
import { useEffect, useLayoutEffect } from "react";

import { useListedNeeds } from "../components/chat/needsCard/newestNeeds";
import { useMetasIndex } from "../components/metas/useMetas";
import {
  mayHaveLaunchLink,
  requestLaunchLinks,
  useLaunchLinksStore,
} from "../components/sidebar/nesting/launchLinks";
import { useThreadNestingStore } from "../components/sidebar/nesting/threadNestingStore";
import { useRestCandidates } from "../components/sidebar/spaces/useSidebarInboxThreads";
import { isCurrentRecord } from "../replyAsks/replyAsks.logic";
import { useReplyAsksStore } from "../replyAsks/replyAsksStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useQuietThreadShells } from "../state/entities";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { useCaptainTeams } from "./captainTeams";
import { useOpenQuestions } from "./openQuestions";
import { useQuestionSources } from "./questionSources";

/** Build the index once per window, independently of Switchboard's question updates. */
export function QuestionSourcesObserver() {
  const { reader, index } = useMetasIndex(false);
  const metasPending = reader.hasToken && !reader.refused && !index.data && !index.failure;
  const metas = index.data ? questionMetas(index.data) : undefined;
  const teams = useCaptainTeams((state) => state.teams);
  const { rest, restWithSnoozed } = useRestCandidates(teams.some((team) => team.rest));
  const links = useLaunchLinksStore((state) => state.links);
  const placed = useThreadNestingStore((state) => state.placed);
  const detached = useThreadNestingStore((state) => state.detached);
  const shells = useQuietThreadShells();
  const shellByKey = new Map(
    shells.map((shell) => [scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)), shell]),
  );
  const parentOf = (key: string, leadKey: string, unread?: Set<string>) => {
    const place = placed[key];
    // As in the lists, a place under an archived thread doesn't count.
    if (place !== undefined && (place === leadKey || shellByKey.get(place)?.archivedAt === null))
      return place;
    if (detached.includes(key)) return null;
    if (links[key]) return links[key];
    const shell = shellByKey.get(key);
    const unknown = links[key] === undefined && (!shell || mayHaveLaunchLink(shell));
    if (unknown) unread?.add(key);
    const from = shell?.delegatedFrom;
    if (from) return scopedThreadKey(scopeThreadRef(from.environmentId, from.threadId));
    // Not a fork: that is a thread of its own.
    const parentId =
      shell?.lineage.relationshipToParent === "subagent" ? shell.lineage.parentThreadId : null;
    return shell && parentId
      ? scopedThreadKey(scopeThreadRef(shell.environmentId, parentId))
      : unknown
        ? undefined
        : null;
  };
  // A settled thread in a saved report can be absent from both the sidebar and the open questions.
  const records = useReplyAsksStore((state) => state.records);
  const unread = new Set<string>();
  for (const [lead, record] of Object.entries(records)) {
    if (!record.listed || record.dismissed) continue;
    const shell = shellByKey.get(lead);
    if (!shell || !isCurrentRecord(shell, record)) continue;
    const keys = record.listed.flat().filter((key) => shellByKey.has(key));
    relatedQuestionThreads(lead, keys, {
      shells: shellByKey,
      parentOf: (key, lead) => parentOf(key, lead, unread),
      teams,
      rest,
      metas,
    });
  }
  useUnreadLaunchLinks(unread);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- voice reads the same snapshot outside React
  useLayoutEffect(() => {
    useQuestionSources.setState({
      shells: shellByKey,
      parentOf,
      teams,
      rest,
      restWithSnoozed,
      metas,
      metasPending,
    });
  }, [shellByKey, parentOf, teams, rest, restWithSnoozed, metas, metasPending]);
  return null;
}

export function useLeadQuestions(leadKey: string | null) {
  const byThread = useOpenQuestions((state) => state.byThread);
  const report = useListedNeeds(leadKey)?.listed ?? null;
  const sources = useQuestionSources();
  const unread = new Set<string>();
  const groups = leadQuestions(leadKey, byThread, report, {
    ...sources,
    parentOf: (key, lead) => sources.parentOf(key, lead, unread),
  });
  useUnreadLaunchLinks(unread);
  return groups;
}

function canReadLink(key: string, live: ReadonlySet<string>) {
  const ref = parseScopedThreadKey(key);
  return ref !== null && live.has(ref.environmentId) && !wasThreadDeleted(key);
}

/** For an action that needs them now, also of threads that no list shows. */
export function readLaunchLinksOf(keys: ReadonlySet<string>) {
  const live = appAtomRegistry.get(liveShellEnvironmentIdsAtom);
  requestLaunchLinks([...keys].filter((key) => canReadLink(key, live)));
}

function useUnreadLaunchLinks(unread: ReadonlySet<string>) {
  const retries = useLaunchLinksStore((state) => state.retries);
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  // Text, so the effect runs when the threads change and not on each list. The retry count asks again
  // once a failed machine's wait ends.
  // A read that must fail would hold up the sidebar's own.
  const readable = [...unread].filter((key) => canReadLink(key, live));
  const asking = readable.length === 0 ? null : JSON.stringify([retries, ...readable]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers who started threads the sidebar doesn't list
  useEffect(() => {
    if (asking === null) return;
    const [, ...keys] = JSON.parse(asking) as [number, ...string[]];
    requestLaunchLinks(keys);
  }, [asking]);
}
