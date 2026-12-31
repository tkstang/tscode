// Custom (tkstang/snooze-all): a thread's open questions follow its snooze and its wake, on the Mac and
// the phone. See the maintainer page snooze-all.md.
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import * as DateTime from "effect/DateTime";

import type { OpenQuestion, QuestionGroups } from "./openQuestions.logic.ts";

export interface QuestionEdit {
  readonly question: OpenQuestion;
  readonly until: string | null;
  readonly reader: string | null;
}

export interface ThreadQuestionPlatform {
  readonly now: () => number;
  readonly questions: () => Pick<QuestionGroups, "allByThread"> & {
    readonly reader: string | null;
  };
  /** Hears when the list above changes. */
  readonly onQuestions: (listener: () => void) => () => void;
  readonly currentQuestion: (question: OpenQuestion) => OpenQuestion | undefined;
  /** Saves one question under the lock that a single snooze takes, and says what became of it. */
  readonly save: (
    question: OpenQuestion,
    until: string | null,
    reader: string | null,
  ) => Promise<string>;
  readonly isSaving: (id: string) => boolean;
  readonly readThread: (key: string) => Thread | null | undefined;
  /** Shows the thread as it is now, then after each change. */
  readonly watchThread: (
    key: string,
    look: (thread: Thread | null | undefined) => void,
  ) => () => void;
  /** Some questions didn't follow their thread. */
  readonly failed: (key: string, title: string | undefined) => void;
}

export async function eachFew<T>(items: readonly T[], run: (item: T) => Promise<void>) {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: Math.min(items.length, 4) }, async () => {
      for (const item of queue) await run(item);
    }),
  );
}

/** How long a wake he asked for can take to come back from T3. */
const WAKE_KNOWN_MS = 10_000;
type Failed = (question: OpenQuestion) => void;

export type ThreadQuestions = ReturnType<typeof createThreadQuestions>;
export function createThreadQuestions(platform: ThreadQuestionPlatform) {
  /** When each thread was last woken here, or seen to wake. A new snooze forgets it. */
  const woken = new Map<string, number>();

  function questionEdits(key: string, until: string | null, prior?: string | null): QuestionEdit[] {
    const { allByThread, reader } = platform.questions();
    return (allByThread.get(key) ?? []).flatMap((question) => {
      const was = question.snoozedUntil;
      if (
        was === until ||
        (was && prior !== undefined && (!prior || Date.parse(was) !== Date.parse(prior)))
      )
        return [];
      return [{ question, until, reader }];
    });
  }

  async function applyQuestions(edits: readonly QuestionEdit[], failed: Failed) {
    const undo: QuestionEdit[] = [];
    await eachFew(edits, async ({ question, reader, until }) => {
      if (until && Date.parse(until) <= platform.now()) return failed(question);
      const outcome = await platform.save(question, until, reader);
      if (outcome !== (until === null ? "open" : "snoozed")) {
        // Another way to wake or snooze the thread can have got there first.
        if (platform.currentQuestion(question)?.snoozedUntil !== until) failed(question);
        return;
      }
      undo.push({
        question: { ...question, snoozedUntil: until },
        reader,
        until: question.snoozedUntil,
      });
    });
    return undo;
  }

  /** Call it right before the thread's own command, and the result once T3 has taken that. */
  function pairQuestions(
    key: string,
    edits: readonly QuestionEdit[],
    until: string | null,
  ): (failed: Failed) => Promise<QuestionEdit[]> {
    if (until === null) woken.set(key, platform.now());
    else woken.delete(key);
    return async (failed) => {
      const undo: QuestionEdit[] = [];
      // One at a time, since a batch already runs several threads at once.
      for (const edit of edits) undo.push(...(await applyQuestions([edit], failed)));
      // The thread can have been woken while its questions were still being put aside.
      if (until !== null && woken.has(key)) await applyQuestions(undo.splice(0), failed);
      return undo;
    };
  }

  function withThreadQuestions(
    key: string,
    until: string | null,
    prior = platform.readThread(key)?.snoozedUntil ?? null,
  ) {
    const thread = platform.readThread(key);
    const edits = questionEdits(key, until, prior).filter(
      ({ question }) => !platform.isSaving(question.id),
    );
    const pair = pairQuestions(key, edits, until);
    return () => {
      let told = false;
      return pair(() => {
        if (!told) platform.failed(key, thread?.title);
        told = true;
      });
    };
  }

  // T3 also wakes a thread for a fresh request or failure, and for a message, a pin or a new group.
  // Observe the edge once. A refresh of Switchboard alone must never resend a failed write.
  function watchEarlyWakes() {
    const watches = new Map<string, () => void>();
    const sync = () => {
      const { allByThread } = platform.questions();
      const wanted = new Set<string>();
      for (const [key, questions] of allByThread) {
        if (!questions.some((q) => q.snoozedUntil)) continue;
        wanted.add(key);
        if (watches.has(key)) continue;
        let previous: string | null | undefined;
        const stop = platform.watchThread(key, (thread) => {
          if (!thread) return;
          const at = platform.now();
          const now = DateTime.formatIso(DateTime.makeUnsafe(at));
          const before = previous;
          previous = effectiveSnoozed(thread, { now }) ? thread.snoozedUntil : null;
          // Not on the first look, which only means that its questions have just changed.
          if (previous && before === null) woken.delete(key);
          const cleared = thread.snoozedUntil === null || thread.snoozedUntil === before;
          if (previous || !before || before <= now || !cleared) return;
          // A wake he asked for here sends its own questions, also when that fails.
          if (at - (woken.get(key) ?? 0) > WAKE_KNOWN_MS)
            void withThreadQuestions(key, null, before)();
        });
        watches.set(key, stop);
      }
      for (const [key, stop] of watches)
        if (!wanted.has(key)) {
          stop();
          watches.delete(key);
        }
    };
    sync();
    const unsubscribe = platform.onQuestions(sync);
    return () => {
      unsubscribe();
      for (const stop of watches.values()) stop();
    };
  }

  return { questionEdits, applyQuestions, pairQuestions, withThreadQuestions, watchEarlyWakes };
}
