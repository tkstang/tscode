// custom: membership is independent of where, or whether, a row can nest (tkstang/superpin)
import { effectiveParent } from "./threadNests.ts";
import { threadRoots } from "../threadRoots.ts";

interface Thread {
  readonly archivedAt: string | null;
  readonly settledOverride: string | null | undefined;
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
  const members = new Set(input.superpins);
  const unknown = new Set<string>();
  if (!members.size) return { members, unknown };
  const candidates = input.candidates ?? threadByKey.keys();
  const children = Array.from(candidates).filter(
    (key) => !members.has(key) && open(threadByKey.get(key)),
  );
  const result = threadRoots(
    children,
    (key) => (members.has(key) ? key : undefined),
    originOf(input),
  );
  for (const key of result.roots.keys()) members.add(key);
  return { members, unknown: result.unknown };
}
