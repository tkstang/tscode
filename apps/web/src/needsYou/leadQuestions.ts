// Custom (tkstang/needs-you-panel): what the threads under a lead's need, which its own chat shows too.
import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { wasThreadDeleted } from "@t3tools/client-runtime/state/deleted-threads";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { type OpenQuestion, threadsUnder } from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { useEffect } from "react";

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
 * The threads under this one with open questions: those it started or delegated to, and those the
 * user nested there, at any depth. One the user detached is under none.
 */
export function useLeadQuestions(leadKey: string | null): ReadonlyArray<{
  readonly key: string;
  readonly shell: EnvironmentThreadShell | undefined;
  readonly questions: readonly OpenQuestion[];
}> {
  const byThread = useOpenQuestions((state) => state.byThread);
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
  const under = leadKey === null ? [] : threadsUnder(leadKey, others, parentOf);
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
  return under.map((key) => ({
    key,
    shell: shellByKey.get(key),
    questions: byThread.get(key)!,
  }));
}
