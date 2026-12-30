// Custom (tkstang/home-pull-requests): the groups the page lists and its tab counts. Home derives
// them once, and keeps the selection and the starts in step with the thread list.
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { quietThreadShellList } from "@t3tools/client-runtime/state/threads";
import { useEffect } from "react";

import { environmentThreadShells } from "../../state/threads";
import type { OpenPullRequestItem } from "./homePage.logic";
import { derivePullRequestRows, groupPullRequestRows } from "./homePullRequests.logic";
import { observePullRequests, useHomePullRequestsStore } from "./homePullRequestsStore";

const quietAllThreads = quietThreadShellList(environmentThreadShells.threadShellsAtom);

export function useHomePullRequestGroups(
  items: ReadonlyArray<OpenPullRequestItem>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
) {
  // Also threads that tags hide: one of them at work still keeps a second agent off its branch.
  const allThreads = useAtomValue(quietAllThreads);
  const launched = useHomePullRequestsStore((state) => state.launched);
  const held = useHomePullRequestsStore((state) => state.held);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the thread list is the server's; what left it or arrived in it has to be remembered after the next push
  useEffect(() => {
    observePullRequests(
      items.map(({ key }) => key),
      allThreads,
    );
  }, [items, allThreads]);
  return groupPullRequestRows(
    derivePullRequestRows({ items, threads, allThreads, launched }),
    held,
  );
}
