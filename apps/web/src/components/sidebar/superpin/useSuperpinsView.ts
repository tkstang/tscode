// custom: narrow the ordinary list and mark the footer icon across Spaces (tkstang/superpin)
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { superpinThreads } from "@tscode/shared/mobile-spaces/superpinView";

import { useThreadNestingStore } from "../nesting/threadNestingStore";
import {
  keyOf,
  type ThreadOrigins,
  type ThreadRow,
  useViewLaunchLinks,
  waitingCounts,
} from "../viewThreads";
import { useSuperpins } from "./superpinStore";

export function useSuperpinsView(input: {
  readonly open: boolean;
  readonly origins: ThreadOrigins;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
}) {
  const superpins = useSuperpins((state) => state.keys);
  const detached = useThreadNestingStore((state) => state.detached);
  const family = { ...input.origins, superpins, detached: new Set(detached) };
  const view = input.open ? superpinThreads(family) : null;
  useViewLaunchLinks(
    view?.unknown ?? new Set(),
    input.origins.threadByKey,
    input.connectedEnvironmentIds,
  );
  return {
    available: superpins.length > 0 || input.open,
    includes: view ? (row: ThreadRow) => view.members.has(keyOf(row)) : null,
    waiting: (threads: readonly EnvironmentThreadShell[], filteredKeys: ReadonlySet<string>) => {
      const { members } = view ?? superpinThreads({ ...family, candidates: threads.map(keyOf) });
      return waitingCounts(threads, filteredKeys, members);
    },
  };
}
