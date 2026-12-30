/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { canSnooze, effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { needIdentities } from "@tscode/shared/mobile-spaces/threadNeeds";
import { readLaunchLinksOf } from "~/needsYou/leadQuestions";
import { useOpenQuestions } from "~/needsYou/openQuestions";
import {
  applyQuestions,
  eachFew,
  pairQuestions,
  questionEdits,
  type QuestionEdit,
} from "~/needsYou/threadQuestionSnooze";
import { readReplyAsks } from "~/replyAsks/replyAsksStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  readEnvironmentServerConfigLoaded,
  readThreadShell,
  readThreadShells,
} from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { threadTriagePermitted } from "~/state/use-orchestration-command";
import { toastManager } from "../../ui/toast";
import { rolledNeeds } from "../spaces/heldNeeds.logic";
import { readHeldNeeds } from "../spaces/heldNeeds";
import { changeNeedSnoozes, useNeedSnoozes, type NeedEdit } from "../spaces/needSnoozeStore";
import { useSpaceFollow } from "../spaces/spaceFollow";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { keyOf } from "../viewThreads";
import { scopeThreads, type SnoozeScope } from "./snoozeScope";

export const bulkLabels = {
  hold: "Snooze all needs you",
  release: "Unsnooze all needs you",
  sleep: "Snooze all threads",
  wake: "Unsnooze all threads",
};
export type BulkAction = keyof typeof bulkLabels;
const BULK_ACTIONS = Object.keys(bulkLabels) as BulkAction[];
interface ThreadEdit {
  thread: Thread;
  expected: string | null;
  until: string | null;
  questions: QuestionEdit[];
}
interface Batch {
  entries: NeedEdit[];
  questions: QuestionEdit[];
  threads: ThreadEdit[];
  names: Map<string, string>;
  skipped: Set<string>;
  /** It would change a thread that can still be another captain's. */
  unsure: boolean;
}
const empty = (names = new Map<string, string>()): Batch => ({
  entries: [],
  questions: [],
  threads: [],
  names,
  skipped: new Set(),
  unsure: false,
});
const emptyPlan = (): Record<BulkAction, Batch> => ({
  hold: empty(),
  release: empty(),
  sleep: empty(),
  wake: empty(),
});
const count = (batch: Batch) =>
  batch.entries.length + batch.questions.length + batch.threads.length;

/** Settled threads stay settled, and a subagent has no row of its own to put aside. */
const sleeps = (thread: Thread) =>
  thread.settledOverride !== "settled" && isListedThreadLineage(thread.lineage);

function permitted(thread: Thread, sleep: boolean, now: string) {
  return (
    readEnvironmentServerConfigLoaded(thread.environmentId) &&
    threadTriagePermitted(thread.environmentId) &&
    (!sleep || canSnooze(thread, { now }))
  );
}

// Read again at the pick, then keep the exact requests and question revisions for the batch.
function plan(scope: SnoozeScope, until: string) {
  const plans = emptyPlan();
  const now = new Date().toISOString();
  const state = useNeedSnoozes.getState();
  const outside = readHeldNeeds(appAtomRegistry);
  const all = useOpenQuestions.getState().allByThread;
  const marked = new Map(readReplyAsks(readThreadShells(), true).marked.map((t) => [keyOf(t), t]));
  const space =
    scope.kind === "space" &&
    state.active.has(scope.id) &&
    useSidebarSpacesStore.getState().spaces.find((s) => s.id === scope.id && !s.temporary);
  if (space) {
    const key = "space:" + space.id;
    plans.release.entries.push({ key, choice: null, expected: state.document.entries[key] });
    plans.release.names.set(key, space.name);
  }

  const include = (thread: Thread, { hold, release, sleep, wake }: typeof plans) => {
    const key = keyOf(thread);
    const asleep = effectiveSnoozed(thread, { now });
    const remembered = state.threads.get(key);
    const ids = Object.values(
      needIdentities(marked.get(key) ?? thread, rolledNeeds(thread)),
    ).flat();
    const hasNeeds = ids.length > 0 || all.has(key);
    const held = outside?.space?.details(thread);
    const entryKey = "thread:" + key;
    const expected = state.document.entries[entryKey];
    const addQuestions = (batch: Batch, edits: QuestionEdit[]) => {
      for (const edit of edits) batch.names.set(edit.question.id, thread.title);
      batch.questions.push(...edits);
    };
    const addThread = (batch: Batch, to: string | null, questions: QuestionEdit[]) => {
      if (!permitted(thread, !!to, now)) {
        batch.skipped.add(thread.title);
        return;
      }
      batch.threads.push({ thread, expected: thread.snoozedUntil, until: to, questions });
      batch.names.set(key, thread.title);
      for (const edit of questions) batch.names.set(edit.question.id, thread.title);
    };
    if (scope.kind !== "space" && !(scope.kind === "captain" && scope.id === key)) {
      if (asleep) addThread(wake, null, questionEdits(key, null, thread.snoozedUntil));
      else if (sleeps(thread)) addThread(sleep, until, questionEdits(key, until, null));
    }
    if (!hasNeeds) return;
    // Also in a snoozed Space, where he can still see and put aside what one group needs.
    if (!asleep) {
      addQuestions(hold, questionEdits(key, until, null));
      const fresh = ids.filter((id) => !remembered?.holds[id]);
      if (fresh.length) {
        const holds = { ...remembered?.holds };
        for (const id of fresh) holds[id] = Date.parse(until);
        hold.entries.push({ key: entryKey, expected, choice: { ...remembered, holds } });
        hold.names.set(entryKey, thread.title);
      }
    }
    addQuestions(release, questionEdits(key, null));
    if (asleep) addThread(release, null, []);
    if ((held && !space) || ids.some((id) => remembered?.holds[id])) {
      const holds = { ...remembered?.holds };
      for (const id of ids) delete holds[id];
      const awake = held && !space ? held : remembered?.awake;
      release.entries.push({
        key: entryKey,
        expected,
        choice: awake ? { holds, awake } : Object.keys(holds).length ? { holds } : null,
      });
      release.names.set(entryKey, thread.title);
    }
  };
  const { threads, unsure, unread } = scopeThreads(scope);
  for (const thread of threads) include(thread, plans);
  for (const thread of unsure) {
    // Named only where the action would have changed it.
    const own = emptyPlan();
    include(thread, own);
    for (const action of BULK_ACTIONS) {
      if (!count(own[action]) && !own[action].skipped.size) continue;
      plans[action].skipped.add(thread.title);
      plans[action].unsure = true;
    }
  }
  if (unread.size) readLaunchLinksOf(unread);
  const { following, takingOver } = useSpaceFollow.getState();
  if (takingOver || (following && !state.localOnly)) {
    for (const batch of [plans.hold, plans.release]) {
      for (const entry of batch.entries) batch.skipped.add(batch.names.get(entry.key)!);
      batch.entries = [];
    }
  }
  return plans;
}

export function availableSnoozes(scope: SnoozeScope) {
  const plans = plan(scope, new Date(Date.now() + 60000).toISOString());
  const has = (batch: Batch) => !!count(batch) || batch.unsure;
  return {
    hold: has(plans.hold),
    release: has(plans.release),
    sleep: has(plans.sleep),
    wake: has(plans.wake),
  };
}

async function apply(batch: Batch, action: BulkAction, undo = false) {
  const inverse = empty(batch.names);
  const { skipped, names } = batch;
  const changed = new Set<string>();
  const failed = (q: QuestionEdit["question"]) => void skipped.add(names.get(q.id)!);
  let queued = 0;
  if (batch.entries.length) {
    const saved = changeNeedSnoozes(batch.entries);
    if (!saved) return;
    for (const edit of batch.entries) {
      const expected = saved.get(edit.key);
      if (!expected) {
        skipped.add(names.get(edit.key)!);
        continue;
      }
      inverse.entries.push({ key: edit.key, expected, choice: edit.expected?.choice ?? null });
      changed.add(edit.key);
    }
  }
  await eachFew(batch.threads, async ({ thread, expected, until, questions: paired }) => {
    const { environmentId, id: threadId, title } = thread;
    const current = readThreadShell({ environmentId, threadId });
    const now = new Date().toISOString();
    if (
      !current ||
      current.archivedAt ||
      current.deletedAt ||
      current.snoozedUntil !== expected ||
      (!!until && (until <= now || !sleeps(current))) ||
      (!until && !effectiveSnoozed(current, { now })) ||
      !permitted(current, !!until, now)
    ) {
      skipped.add(title);
      return;
    }
    ThreadUndo.invalidate("snooze", keyOf(thread));
    const pair = pairQuestions(keyOf(thread), paired, until);
    const result = until
      ? await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.snooze,
          { environmentId, input: { threadId, snoozedUntil: until } },
          { reportFailure: false },
        )
      : await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.unsnooze,
          { environmentId, input: { threadId, reason: "user" } },
          { reportFailure: false },
        );
    if (result._tag !== "Success") {
      skipped.add(title);
      return;
    }
    if (ThreadUndo.queuedOnDevice(result.value)) queued++;
    inverse.threads.push({
      thread,
      expected: until,
      until: !until && expected && expected > now ? expected : null,
      questions: [],
    });
    changed.add("thread:" + keyOf(thread));
    // Right away: he can wake this thread while the others are still on their way.
    inverse.questions.push(...(await pair(failed)));
  });
  inverse.questions.push(...(await applyQuestions(batch.questions, failed)));
  for (const { question } of inverse.questions)
    changed.add("thread:" + question.environmentId + ":" + question.threadId);
  const title = undo
    ? "Undid changes to " + changed.size + (changed.size === 1 ? " item" : " items")
    : bulkLabels[action] + " · " + changed.size + " changed";
  const description = [
    queued ? queued + " queued on this device" : "",
    skipped.size ? "Skipped or incomplete: " + [...skipped].join(", ") : "",
  ]
    .filter(Boolean)
    .join(". ");
  const toast = toastManager.add({
    type: skipped.size ? "warning" : "success",
    title,
    description,
    ...(!undo && count(inverse)
      ? {
          actionProps: {
            children: "Undo",
            onClick: () => {
              toastManager.close(toast);
              void apply(inverse, action, true);
            },
          },
        }
      : {}),
  });
}

export function runBulkSnooze(scope: SnoozeScope, action: BulkAction, until?: string) {
  if ((action === "hold" || action === "sleep") && (!until || Date.parse(until) <= Date.now()))
    return;
  return apply(plan(scope, until ?? new Date().toISOString())[action], action);
}
