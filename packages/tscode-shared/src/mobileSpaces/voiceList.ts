// Custom (tkstang/mobile-voice): the threads everything-level voice may bring up on a phone, by the
// same hide rules as the Mac's Home.
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  describeSidebarFilterRows,
  resolveSpacelessFilteredKeys,
  type SidebarFilterToggles,
} from "./automationThreads.logic.ts";
import { spaceIndex } from "./inbox.ts";
import type { SpaceSnapshot } from "./snapshot.ts";

/**
 * Keys (`environmentId:threadId`) voice may bring up, or undefined while what is hidden isn't
 * known: no synced rules, a copy from before this session, or this phone's filters still loading.
 */
export function voiceListedKeys(input: {
  readonly snapshot: SpaceSnapshot | null;
  /** The snapshot was read after the session began. */
  readonly current: boolean;
  readonly filters: SidebarFilterToggles | undefined;
  readonly projects: readonly EnvironmentProject[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly automationKeys: ReadonlySet<string>;
  /** Superpinned on the Mac, so shown in Chats though automations are hidden. */
  readonly superpinned?: readonly string[];
}): ReadonlySet<string> | undefined {
  const { snapshot, current, filters, threads, automationKeys } = input;
  if (snapshot === null || !current || filters === undefined) return undefined;
  const rows = describeSidebarFilterRows(threads, {
    ...spaceIndex(snapshot, input.projects),
    automationKeys,
    superpins: new Set(input.superpinned),
  });
  const hidden = resolveSpacelessFilteredKeys(rows, filters);
  return new Set(rows.map((row) => row.key).filter((key) => !hidden.has(key)));
}
