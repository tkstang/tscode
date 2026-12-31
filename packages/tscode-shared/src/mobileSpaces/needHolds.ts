// Custom (tkstang/snooze-needs, tkstang/snooze-all): which needs a snooze holds back in one view, on
// the Mac and the phone. See the maintainer pages snooze-space.md and snooze-all.md.
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";

import { requestSources } from "../voiceMode/voiceReads.logic.ts";
import {
  activeSpaceSnoozes,
  activeThreadChoices,
  type NeedSnoozes,
  type ThreadChoice,
} from "./needSnoozes.ts";
import { heldNeeds } from "./sidebarSpaces.logic.ts";
import { heldKinds, needIdentities } from "./threadNeeds.ts";

export interface NeedChoices {
  readonly document: NeedSnoozes;
  readonly active: ReadonlyMap<string, number>;
  readonly threads: ReadonlyMap<string, ThreadChoice>;
}

const key = (t: { environmentId: string; id?: string }) => t.environmentId + ":" + t.id;

/** What still counts at this time, and when the first of it ends. */
export function needChoices(document: NeedSnoozes, now: number) {
  const active = activeSpaceSnoozes(document, now);
  const threads = activeThreadChoices(document, now);
  let deadline = Math.min(...active.values());
  for (const choice of threads.values()) {
    deadline = Math.min(deadline, choice.awake?.until ?? Infinity);
    for (const until of Object.values(choice.holds)) deadline = Math.min(deadline, until);
  }
  return { document, active, threads, wakeAt: Number.isFinite(deadline) ? deadline : null };
}

// The parent can keep the same run and status while a side chat replaces its request.
let children: { shells: readonly Thread[]; byParent: Map<string, string[]> } | undefined;
export function rolledNeeds(thread: Thread, readShells: () => readonly Thread[]) {
  if (!thread.pendingSubagentRequest) return;
  const shells = readShells();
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

export function compileHolds(
  spaces: Parameters<typeof heldNeeds>[0],
  groups: Parameters<typeof heldNeeds>[1],
  { active, threads, document }: NeedChoices,
  /** Every loaded thread, to tell the requests of side chats apart. */
  shells: () => readonly Thread[],
  inside?: string,
) {
  const space = heldNeeds(
    spaces,
    groups,
    active,
    inside,
    (t) => threads.get(key(t))?.awake?.through,
    document.entries,
  );
  return !space && !threads.size ? null : { space, threads, document, shells };
}
export type Holds = ReturnType<typeof compileHolds>;

function maskFor(thread: Thread, rule: NonNullable<Holds>) {
  const choice = rule.threads.get(key(thread));
  return choice && heldKinds(thread, choice, rolledNeeds(thread, rule.shells));
}

// One of each, since a thread can be held whole in one view and in part in another.
const whole = new WeakMap<Thread, Thread>();
const partly = new WeakMap<Thread, Thread>();
export function projectNeeds(thread: Thread, rule: Holds): Thread {
  if (!rule) return thread;
  const start = rule.space?.details(thread)?.through;
  const all = start !== undefined;
  const mask = all ? undefined : maskFor(thread, rule);
  if (!all && !mask) return thread;
  const needsHeldAt = start ?? rule.document.entries["thread:" + key(thread)]!.at;
  const held = all ? whole : partly;
  const previous = held.get(thread);
  if (
    previous?.needsHeldAt === needsHeldAt &&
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
