import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";
import { readThreadShells } from "~/state/entities";
import { requestSources } from "@tscode/shared/voice-mode/voiceReads.logic";
import { needIdentities, heldKinds } from "@tscode/shared/mobile-spaces/threadNeeds";
import type { useNeedSnoozes } from "./needSnoozeStore";
import { heldNeeds } from "./sidebarSpaces.logic";

type Choices = ReturnType<typeof useNeedSnoozes.getState>;
const key = (t: { environmentId: string; id?: string }) => t.environmentId + ":" + t.id;

// The parent can keep the same run and status while a side chat replaces its request.
let children: { shells: readonly Thread[]; byParent: Map<string, string[]> } | undefined;
export function rolledNeeds(thread: Thread) {
  if (!thread.pendingSubagentRequest) return;
  const shells = readThreadShells();
  if (children?.shells !== shells) {
    const { ways, askers } = requestSources(shells);
    const byParent = new Map<string, string[]>();
    for (const [parent, keys] of askers) {
      byParent.set(
        parent,
        keys.flatMap((k) => {
          const child = ways.get(k)![0]!;
          const own = needIdentities(child);
          return [...(own.approval ?? []), ...(own.input ?? [])].map((id) => "sub:" + k + ":" + id);
        }),
      );
    }
    children = { shells, byParent };
  }
  return children.byParent.get(key(thread));
}

function maskFor(thread: Thread, rule: NonNullable<Holds>) {
  const choice = rule.threads.get(key(thread));
  return choice && heldKinds(thread, choice, rolledNeeds(thread));
}

export function compileHolds(
  spaces: Parameters<typeof heldNeeds>[0],
  groups: Parameters<typeof heldNeeds>[1],
  state: Choices,
  inside?: string,
) {
  const { active, threads, document } = state;
  const space = heldNeeds(
    spaces,
    groups,
    active,
    inside,
    (t) => threads.get(key(t))?.awake?.through,
    document.entries,
  );
  return !space && !threads.size ? null : { space, threads, document };
}
export type Holds = ReturnType<typeof compileHolds>;

const held = new WeakMap<Thread, Thread>();
export function projectNeeds(thread: Thread, rule: Holds): Thread {
  if (!rule) return thread;
  const start = rule.space?.details(thread)?.through;
  const all = start !== undefined;
  const mask = all ? undefined : maskFor(thread, rule);
  if (!all && !mask) return thread;
  const needsHeldAt = start ?? rule.document.entries["thread:" + key(thread)]!.at;
  const previous = held.get(thread);
  if (
    previous &&
    previous.needsHeldAt === needsHeldAt &&
    !!previous.needsHeld === !!all &&
    JSON.stringify(mask) === JSON.stringify(previous.heldKinds)
  )
    return previous;
  const copy = all
    ? { ...thread, needsHeldAt, needsHeld: true as const }
    : { ...thread, needsHeldAt, heldKinds: mask! };
  held.set(thread, copy);
  return copy;
}

export function silentNeed(thread: Thread, rule: Holds) {
  if (!rule) return false;
  if (rule.space?.(thread)) return true;
  const mask = maskFor(thread, rule);
  if (!mask) return false;
  const visible = { ...thread, heldKinds: mask };
  return (
    !resolveThreadRequest(visible) &&
    (thread.runtime?.status === "failed"
      ? !!visible.heldKinds.failure
      : !!resolveThreadRequest(thread) || !!mask.reply)
  );
}

export function markHeldNeeds(threads: readonly Thread[], rule: Holds) {
  if (!rule) return threads;
  const marked = threads.map((thread) => projectNeeds(thread, rule));
  return marked.some((thread, i) => thread !== threads[i]) ? marked : threads;
}
