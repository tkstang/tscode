// custom: the superpins and what the thread list nests under them (tkstang/superpin)
import { effectiveParent } from "./threadNests.ts";

interface Thread {
  readonly archivedAt: string | null;
  readonly settledOverride: string | null | undefined;
  readonly group?: { readonly id: string } | null | undefined;
  readonly pinnedAt?: string | null | undefined;
  readonly delegatedFrom?:
    | { readonly environmentId: string; readonly threadId: string }
    | null
    | undefined;
}

interface Origins {
  readonly threadByKey: ReadonlyMap<string, Thread>;
  readonly placed?: Readonly<Record<string, string>>;
  readonly detached?: ReadonlySet<string>;
  /** Undefined for a link the server has yet to supply, null for no link. */
  readonly launchLink: (key: string) => string | null | undefined;
}

const open = (thread: Thread | undefined) =>
  thread?.archivedAt === null && thread.settledOverride !== "settled";

/** The thread each one is under, across groups and machines, whether or not a list nests it. */
export function originOf({ threadByKey, placed, detached, launchLink }: Origins) {
  return (key: string) =>
    effectiveParent(
      key,
      placed,
      detached,
      (parent) => threadByKey.get(parent)?.archivedAt === null,
      (key) => {
        const thread = threadByKey.get(key);
        const delegated = thread?.delegatedFrom;
        if (delegated) return `${delegated.environmentId}:${delegated.threadId}`;
        // Known links can cross a settled ancestor. Never ask a server about one.
        const link = launchLink(key);
        return link === undefined && !open(thread) ? null : link;
      },
    );
}

export function superpinThreads(
  input: Origins & {
    readonly superpins: readonly string[];
    /** The closed view only needs to check the threads waiting for the user. */
    readonly candidates?: Iterable<string>;
  },
) {
  const { threadByKey } = input;
  const superpins = new Set(input.superpins);
  const members = new Set(superpins);
  const unknown = new Set<string>();
  if (!superpins.size) return { members, unknown };
  const startedBy = originOf(input);
  for (const key of input.candidates ?? threadByKey.keys()) {
    const thread = threadByKey.get(key);
    // As in the list, a pinned thread nests under none, and any other one only in its own group.
    if (superpins.has(key) || !thread || !open(thread) || thread.pinnedAt != null) continue;
    const seen = new Set([key]);
    let next = startedBy(key);
    let last = key;
    while (next != null && !seen.has(next)) {
      const ancestor = threadByKey.get(next);
      if (ancestor?.archivedAt === null && ancestor.group?.id === thread.group?.id) {
        if (superpins.has(next)) members.add(key);
        if (superpins.has(next) || ancestor.pinnedAt != null) break;
      }
      seen.add(next);
      last = next;
      next = startedBy(next);
    }
    if (next === undefined) unknown.add(last);
  }
  return { members, unknown };
}
