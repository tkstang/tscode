// Custom (tkstang/snooze-all): Snooze all needs you, Snooze all threads and the ways back, on the Mac
// and the phone. See the maintainer page snooze-all.md.
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { canSnooze, effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

import type { Holds, NeedChoices } from "./needHolds.ts";
import {
  activeThreadChoice,
  type NeedEdit,
  type NeedSnoozeEntry,
  threadChoice,
} from "./needSnoozes.ts";
import type { QuestionGroups } from "./openQuestions.logic.ts";
import { resolveSpaceMemberships } from "./sidebarSpaces.logic.ts";
import type { ScopeThreads, SnoozeScope, SnoozeScopeSources } from "./snoozeScope.ts";
import { needIdentities } from "./threadNeeds.ts";
import { eachFew, type QuestionEdit, type ThreadQuestions } from "./threadQuestionSnooze.ts";

export const bulkLabels = {
  hold: "Snooze all needs you",
  release: "Unsnooze all needs you",
  sleep: "Snooze all threads",
  wake: "Unsnooze all threads",
};
export type BulkAction = keyof typeof bulkLabels;
export const BULK_ACTIONS = Object.keys(bulkLabels) as BulkAction[];

export interface BulkSnoozePlatform {
  readonly now: () => number;
  readonly threadsOf: (scope: SnoozeScope) => ScopeThreads;
  /** Reads who started these, for the next look. The lists don't ask about a thread they lack. */
  readonly readStarters: (keys: ReadonlySet<string>) => void;
  /** Every loaded thread with what it asks, whatever a snooze holds of it. */
  readonly underlying: () => readonly Thread[];
  /** The requests of side chats behind the one that a thread shows. */
  readonly rolledNeeds: (thread: Thread) => readonly string[] | undefined;
  readonly choices: () => NeedChoices;
  /** What the snoozed Spaces hold, seen from outside them. */
  readonly outside: () => Holds;
  readonly spaces: SnoozeScopeSources["spaces"];
  readonly projectGroups: SnoozeScopeSources["projectGroups"];
  readonly allQuestions: () => QuestionGroups["allByThread"];
  readonly questions: ThreadQuestions;
  readonly changeBlock: (
    environmentId: Thread["environmentId"],
  ) => "offline" | "not-allowed" | null;
  readonly replyRead: (thread: Thread) => boolean;
  readonly readThread: (thread: Thread) => Thread | null | undefined;
  /** Null when the shared document takes changes here. Else why not, if there is more to say. */
  readonly refusal: () => string | null;
  /** What was written, or undefined after saying what went wrong. */
  readonly save: (
    edits: readonly NeedEdit[],
  ) =>
    | ReadonlyMap<string, NeedSnoozeEntry>
    | undefined
    | Promise<ReadonlyMap<string, NeedSnoozeEntry> | undefined>;
  readonly send: (thread: Thread, until: string | null) => Promise<"sent" | "queued" | "failed">;
  readonly done: (result: SnoozeResult) => void;
}

/** Why an action leaves a thread alone that it would otherwise change. */
export type SkipReason =
  /** T3 can't put it to sleep: it waits for an approval, a request, a guest, or is only starting. */
  | "approval"
  | "request"
  | "guest"
  | "starting"
  | "offline"
  | "not-allowed"
  | "refused"
  /** It can still be another captain's. */
  | "unsure";

export interface SnoozeResult {
  readonly title: string;
  readonly description: string;
  readonly incomplete: boolean;
  readonly undo: (() => Promise<SnoozeResult | undefined>) | undefined;
}

/** What an action would do now, and that same action. */
export interface SnoozePreview {
  readonly action: BulkAction;
  readonly until: string | null;
  /** Distinct threads that change. */
  readonly threads: number;
  /** Requests and questions that change. */
  readonly requests: number;
  /** Approvals among them, which the text names. */
  readonly approvals: number;
  /** Quiet already. Their end stays. */
  readonly kept: number;
  readonly skipped: ReadonlyArray<{
    readonly key: string;
    readonly title: string;
    readonly reason: SkipReason;
  }>;
  /** Threads whose last reply isn't read here, so a request in it can be missed. */
  readonly unread: number;
  /** For a Space: threads that still show, because another Space of theirs is awake. */
  readonly stillShown: ReadonlyArray<{ readonly key: string; readonly title: string }>;
  /** Why the shared document takes no change here, or null. Empty when there is no more to say. */
  readonly refusal: string | null;
  /** Applies this batch. What changed meanwhile is left alone and named. */
  readonly run: () => Promise<SnoozeResult | undefined>;
}

interface ThreadEdit {
  readonly thread: Thread;
  readonly expected: string | null;
  readonly until: string | null;
  readonly questions: QuestionEdit[];
}
interface Batch {
  entries: NeedEdit[];
  questions: QuestionEdit[];
  threads: ThreadEdit[];
  names: Map<string, string>;
  skipped: Set<string>;
  refusal: string | null;
  /** It would change a thread that can still be another captain's. */
  unsure: boolean;
}
const empty = (names = new Map<string, string>()): Batch => ({
  entries: [],
  questions: [],
  threads: [],
  names,
  skipped: new Set(),
  refusal: null,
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

const keyOf = (thread: Thread) => `${thread.environmentId}:${thread.id}`;
/** Settled threads stay settled, and a subagent has no row of its own to put aside. */
const sleeps = (thread: Thread) =>
  thread.settledOverride !== "settled" && isListedThreadLineage(thread.lineage);

/** The requests themselves, before a thread or Space covers them. */
export function snoozeNeeds(
  thread: Thread,
  rolled: readonly string[] | undefined,
  choices: NeedChoices,
  all: QuestionGroups["allByThread"],
) {
  const key = keyOf(thread);
  const remembered = choices.threads.get(key);
  const ids = Object.values(needIdentities(thread, rolled)).flat();
  const questions = all.get(key) ?? [];
  const fresh = ids.filter((id) => !remembered?.holds[id]);
  const open = questions.filter((q) => !q.snoozedUntil);
  return { ids, questions, fresh, open, remembered };
}

function counts(action: BulkAction) {
  return {
    action,
    threads: 0,
    requests: 0,
    approvals: 0,
    kept: 0,
    unread: 0,
    skipped: new Map<string, SnoozePreview["skipped"][number]>(),
    stillShown: [] as SnoozePreview["stillShown"][number][],
  };
}

function affected(summary: ReturnType<typeof counts>, ids: readonly string[], questions: number) {
  summary.threads++;
  summary.requests += ids.length + questions;
  summary.approvals += ids.filter(
    (id) => id.startsWith("approval:") || (id.startsWith("sub:") && id.includes(":approval:")),
  ).length;
}

function restore(edit: NeedEdit, now: number): NeedEdit {
  if (typeof edit.choice === "number" && edit.choice <= now) return { ...edit, choice: null };
  const prior = threadChoice(edit.choice);
  return prior ? { ...edit, choice: activeThreadChoice(prior, now) } : edit;
}

export function createBulkSnoozes(platform: BulkSnoozePlatform) {
  const { questionEdits, applyQuestions, pairQuestions } = platform.questions;
  const isoNow = (more = 0) => DateTime.formatIso(DateTime.makeUnsafe(platform.now() + more));

  function blocked(thread: Thread, sleep: boolean, now: string): SkipReason | null {
    const block = platform.changeBlock(thread.environmentId);
    if (block || !sleep || canSnooze(thread, { now })) return block;
    const request = thread.source?.pendingRuntimeRequest;
    if (
      thread.hasPendingApprovals ||
      (request && request.kind !== "user_input") ||
      thread.pendingSubagentRequest === "approval"
    )
      return "approval";
    if (thread.pendingSubagentRequest) return "request";
    return thread.pendingGuestMessageCount ? "guest" : "starting";
  }

  const permanent = (id: string) => platform.spaces().find((s) => s.id === id && !s.temporary);

  // Read again at the pick, then keep the exact requests and question revisions for the batch.
  function plan(scope: SnoozeScope, until: string, summary?: ReturnType<typeof counts>) {
    const plans = emptyPlan();
    const now = isoNow();
    const state = platform.choices();
    const outside = platform.outside();
    const all = platform.allQuestions();
    const marked = new Map(platform.underlying().map((t) => [keyOf(t), t]));
    const space =
      scope.kind === "space" && state.active.has(scope.id) ? permanent(scope.id) : undefined;
    if (space) {
      const key = "space:" + space.id;
      plans.release.entries.push({ key, choice: null, expected: state.document.entries[key] });
      plans.release.names.set(key, space.name);
    }

    const refusal = platform.refusal();
    const include = (thread: Thread, batches: typeof plans) => {
      const { hold, release, sleep, wake } = batches;
      const selected = summary && batches === plans ? plans[summary.action] : undefined;
      const key = keyOf(thread);
      const asleep = effectiveSnoozed(thread, { now });
      const { ids, questions, fresh, open, remembered } = snoozeNeeds(
        marked.get(key) ?? thread,
        platform.rolledNeeds(thread),
        state,
        all,
      );
      const hasNeeds = ids.length > 0 || questions.length > 0;
      if (selected && summary && !platform.replyRead(thread)) summary.unread++;
      const held = outside?.space?.details(thread);
      const entryKey = "thread:" + key;
      const expected = state.document.entries[entryKey];
      const addQuestions = (batch: Batch, edits: QuestionEdit[]) => {
        for (const edit of edits) batch.names.set(edit.question.id, thread.title);
        batch.questions.push(...edits);
      };
      const addThread = (batch: Batch, to: string | null, questions: QuestionEdit[]) => {
        const reason = blocked(thread, !!to, now);
        if (reason) {
          batch.skipped.add(thread.title);
          if (selected === batch) summary?.skipped.set(key, { key, title: thread.title, reason });
          return false;
        }
        batch.threads.push({ thread, expected: thread.snoozedUntil, until: to, questions });
        batch.names.set(key, thread.title);
        for (const edit of questions) batch.names.set(edit.question.id, thread.title);
        if (summary && selected === batch && batch !== release) {
          const visible = questions.length + (batch === wake ? open.length : 0);
          affected(summary, held ? [] : fresh, held ? 0 : visible);
        }
        return true;
      };
      if (scope.kind !== "space" && !(scope.kind === "captain" && scope.id === key)) {
        if (asleep) {
          if (summary && selected === sleep) summary.kept++;
          addThread(wake, null, questionEdits(key, null, thread.snoozedUntil));
        } else if (sleeps(thread)) addThread(sleep, until, questionEdits(key, until, null));
      }
      if (!hasNeeds) return;
      // The view looks from outside. A menu inside a quiet Space can still hold a group's needs.
      if (asleep || (summary && held) || (!fresh.length && !open.length)) {
        if (summary && selected === hold) summary.kept++;
      } else {
        addQuestions(hold, questionEdits(key, until, null));
        if (summary && selected === hold && (open.length || refusal === null))
          affected(summary, refusal === null ? fresh : [], open.length);
        if (fresh.length) {
          const holds = { ...remembered?.holds };
          for (const id of fresh) holds[id] = Date.parse(until);
          hold.entries.push({ key: entryKey, expected, choice: { ...remembered, holds } });
          hold.names.set(entryKey, thread.title);
        }
      }
      const waking = questionEdits(key, null);
      addQuestions(release, waking);
      const wakesThread = asleep && addThread(release, null, []);
      const clearsHolds = (held && !space) || ids.some((id) => remembered?.holds[id]);
      if (
        summary &&
        selected === release &&
        (wakesThread || waking.length || (refusal === null && (clearsHolds || held)))
      ) {
        // Count the thread edit even if another hold still hides its requests.
        if ((asleep && !wakesThread) || (held && refusal !== null)) affected(summary, [], 0);
        else if (asleep || held)
          affected(summary, refusal === null ? ids : fresh, questions.length);
        else
          affected(
            summary,
            refusal === null ? ids.filter((id) => remembered?.holds[id]) : [],
            waking.length,
          );
      }
      if (clearsHolds) {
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
    const { threads, unsure, unread } = platform.threadsOf(scope);
    for (const thread of threads)
      if (!summary || isListedThreadLineage(thread.lineage)) include(thread, plans);
    for (const thread of unsure) {
      if (summary && !isListedThreadLineage(thread.lineage)) continue;
      // Named only where the action would have changed it.
      const own = emptyPlan();
      include(thread, own);
      for (const action of BULK_ACTIONS) {
        if (!count(own[action]) && !own[action].skipped.size) continue;
        plans[action].skipped.add(thread.title);
        plans[action].unsure = true;
        if (summary?.action === action)
          summary.skipped.set(keyOf(thread), {
            key: keyOf(thread),
            title: thread.title,
            reason: "unsure",
          });
      }
    }
    if (unread.size) platform.readStarters(unread);
    if (refusal !== null) {
      for (const batch of [plans.hold, plans.release]) {
        if (batch.entries.length) batch.refusal = refusal;
        for (const entry of batch.entries) {
          const title = batch.names.get(entry.key)!;
          batch.skipped.add(title);
          if (summary && batch === plans[summary.action] && entry.key.startsWith("thread:")) {
            const key = entry.key.slice("thread:".length);
            summary.skipped.set(key, { key, title, reason: "refused" });
          }
        }
        batch.entries = [];
      }
    }
    return plans;
  }

  function availableSnoozes(scope: SnoozeScope): Readonly<Record<BulkAction, boolean>> {
    const plans = plan(scope, isoNow(60_000));
    const has = (batch: Batch) => !!count(batch) || batch.unsure;
    return {
      hold: has(plans.hold),
      release: has(plans.release),
      sleep: has(plans.sleep),
      wake: has(plans.wake),
    };
  }

  async function apply(
    batch: Batch,
    action: BulkAction,
    report?: BulkSnoozePlatform["done"],
    undo = false,
  ): Promise<SnoozeResult | undefined> {
    const inverse = empty(batch.names);
    const { skipped, names } = batch;
    const changed = new Set<string>();
    const failed = (q: QuestionEdit["question"]) => void skipped.add(names.get(q.id)!);
    let queued = 0;
    if (batch.entries.length) {
      const now = platform.now();
      const saved = await platform.save(
        undo ? batch.entries.map((edit) => restore(edit, now)) : batch.entries,
      );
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
      const current = platform.readThread(thread);
      const now = isoNow();
      if (
        !current ||
        current.archivedAt ||
        current.deletedAt ||
        current.snoozedUntil !== expected ||
        (!!until && (until <= now || !sleeps(current))) ||
        (!until && !effectiveSnoozed(current, { now })) ||
        blocked(current, !!until, now)
      ) {
        skipped.add(thread.title);
        return;
      }
      const pair = pairQuestions(keyOf(thread), paired, until);
      const outcome = await platform.send(thread, until);
      if (outcome === "failed") {
        skipped.add(thread.title);
        return;
      }
      if (outcome === "queued") queued++;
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
    const result: SnoozeResult = {
      title: undo
        ? "Undid changes to " + changed.size + (changed.size === 1 ? " item" : " items")
        : bulkLabels[action] + " · " + changed.size + " changed",
      description: [
        queued ? queued + " queued on this device" : "",
        skipped.size ? "Skipped or incomplete: " + [...skipped].join(", ") : "",
        batch.refusal,
      ]
        .filter(Boolean)
        .join(". "),
      incomplete: skipped.size > 0,
      undo: !undo && count(inverse) ? () => apply(inverse, action, report, true) : undefined,
    };
    report?.(result);
    return result;
  }

  function runBulkSnooze(scope: SnoozeScope, action: BulkAction, until?: string) {
    if (
      (action === "hold" || action === "sleep") &&
      (!until || Date.parse(until) <= platform.now())
    )
      return;
    return apply(plan(scope, until ?? isoNow())[action], action, platform.done).then(() => {});
  }

  function previewSnooze(
    scope: SnoozeScope,
    action: BulkAction,
    until: string | null = null,
  ): SnoozePreview {
    const summary = counts(action);
    const end = action === "hold" || action === "sleep" ? until : null;
    const batch = plan(scope, end ?? isoNow(), summary)[action];
    return {
      ...summary,
      skipped: [...summary.skipped.values()],
      until: end,
      refusal: batch.refusal,
      run: async () => {
        if ((action === "hold" || action === "sleep") && !(end && Date.parse(end) > platform.now()))
          return;
        return apply(batch, action);
      },
    };
  }

  function planSpace(id: string, until: string | null) {
    const summary = counts(until === null ? "release" : "hold");
    const changingThreads = new Set<string>();
    const settled = new Set<string>();
    const state = platform.choices();
    const spaces = platform.spaces().filter((s) => !s.temporary);
    const index = spaces.findIndex((s) => s.id === id);
    const space = spaces[index];
    const batch = empty();
    const key = "space:" + id;
    const refusal = space ? platform.refusal() : "";
    const changing = state.active.has(id) === (until === null);
    if (space && changing && refusal === null) {
      batch.names.set(key, space.name);
      batch.entries.push({
        key,
        expected: state.document.entries[key],
        choice: until === null ? null : Date.parse(until),
      });
    }
    const members = resolveSpaceMemberships(spaces, platform.projectGroups());
    const includes = members[index];
    const awake = members.filter(
      (_, i) => spaces[i]!.id !== id && !state.active.has(spaces[i]!.id),
    );
    const now = isoNow();
    const outside = platform.outside();
    const all = platform.allQuestions();
    for (const thread of platform.underlying()) {
      if (
        thread.archivedAt ||
        thread.deletedAt ||
        !isListedThreadLineage(thread.lineage) ||
        !includes?.(thread)
      )
        continue;
      if (!platform.replyRead(thread)) summary.unread++;
      const { ids, questions, fresh, open } = snoozeNeeds(
        thread,
        platform.rolledNeeds(thread),
        state,
        all,
      );
      if (!ids.length && !questions.length) continue;
      if (thread.settledOverride === "settled") settled.add(keyOf(thread));
      if (effectiveSnoozed(thread, { now }) || (!fresh.length && !open.length)) {
        summary.kept++;
      } else if (awake.some((other) => other(thread))) {
        summary.stillShown.push({ key: keyOf(thread), title: thread.title });
      } else if (until === null ? outside?.space?.(thread) : changing) {
        if (refusal === null) {
          affected(summary, fresh, open.length);
          changingThreads.add(keyOf(thread));
        }
      } else if (until !== null && outside?.space?.(thread)) summary.kept++;
    }
    return { batch, summary, refusal, changingThreads, settled };
  }

  function previewSpace(id: string, until: string | null): SnoozePreview {
    const { batch, summary, refusal, settled } = planSpace(id, until);
    return {
      ...summary,
      skipped: [...summary.skipped.values()],
      until,
      refusal,
      run: async () => {
        if (
          !count(batch) ||
          !permanent(id) ||
          platform.refusal() !== null ||
          (until !== null && !(Date.parse(until) > platform.now()))
        )
          return;
        if (until !== null && summary.stillShown.length) {
          const current = planSpace(id, until);
          const extra = summary.stillShown.filter(
            ({ key }) =>
              current.changingThreads.has(key) && (!current.settled.has(key) || settled.has(key)),
          );
          if (extra.length)
            return {
              // oxlint-disable-next-line t3code/no-untranslated-copy -- English-only fork
              title: "Space left awake",
              description:
                extra.map((thread) => thread.title).join(", ") +
                " would now go quiet too. Check the preview again.",
              incomplete: true,
              undo: undefined,
            };
        }
        return apply(batch, summary.action);
      },
    };
  }

  return { availableSnoozes, runBulkSnooze, previewSnooze, previewSpace };
}
