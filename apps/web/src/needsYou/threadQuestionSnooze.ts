/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OpenQuestion } from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell } from "~/state/entities";
import { environmentThreadShells } from "~/state/threads";
import { useAnswers, whileSnoozing } from "./answers";
import { currentQuestion, setQuestionSnooze, useOpenQuestions } from "./openQuestions";

export interface QuestionEdit {
  readonly question: OpenQuestion;
  readonly until: string | null;
  readonly reader: string | null;
}

export function questionEdits(
  key: string,
  until: string | null,
  prior?: string | null,
): QuestionEdit[] {
  const { allByThread, reader } = useOpenQuestions.getState();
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

export async function eachFew<T>(items: readonly T[], run: (item: T) => Promise<void>) {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: Math.min(items.length, 4) }, async () => {
      for (const item of queue) await run(item);
    }),
  );
}

export async function applyQuestions(
  edits: readonly QuestionEdit[],
  failed: (q: OpenQuestion) => void,
) {
  const undo: QuestionEdit[] = [];
  await eachFew(edits, async ({ question, reader, until }) => {
    if (until && Date.parse(until) <= Date.now()) return failed(question);
    const outcome = await whileSnoozing(question.id, () =>
      setQuestionSnooze(question, until, reader),
    );
    if (outcome !== (until === null ? "open" : "snoozed")) {
      // Another way to wake or snooze the thread can have got there first.
      if (currentQuestion(question)?.snoozedUntil !== until) failed(question);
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

/** When each thread was last woken here, or seen to wake. A new snooze forgets it. */
const woken = new Map<string, number>();
/** How long a wake he asked for can take to come back from T3. */
const WAKE_KNOWN_MS = 10_000;

/** Call it right before the thread's own command, and the result once T3 has taken that. */
export function pairQuestions(
  key: string,
  edits: readonly QuestionEdit[],
  until: string | null,
): (failed: (q: OpenQuestion) => void) => Promise<QuestionEdit[]> {
  if (until === null) woken.set(key, Date.now());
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

export function withThreadQuestions(
  target: ScopedThreadRef,
  until: string | null,
  prior = readThreadShell(target)?.snoozedUntil ?? null,
) {
  const key = scopedThreadKey(target);
  const thread = readThreadShell(target);
  const { snoozing } = useAnswers.getState();
  const edits = questionEdits(key, until, prior).filter((e) => !snoozing.includes(e.question.id));
  const pair = pairQuestions(key, edits, until);
  return () => {
    const failed = () =>
      toastManager.add({
        id: "thread-questions:" + key,
        type: "warning",
        title: "Couldn’t change every question",
        description: thread?.title,
      });
    return pair(failed);
  };
}

// T3 also wakes a thread for a fresh request or failure, and for a message, a pin or a new group.
// Observe the edge once. A refresh of Switchboard alone must never resend a failed write.
export function watchEarlyWakes() {
  const watches = new Map<string, () => void>();
  const sync = () => {
    const { allByThread } = useOpenQuestions.getState();
    const wanted = new Set<string>();
    for (const [key, questions] of allByThread) {
      if (!questions.some((q) => q.snoozedUntil)) continue;
      wanted.add(key);
      if (watches.has(key)) continue;
      const ref = parseScopedThreadKey(key);
      if (!ref) continue;
      const atom = environmentThreadShells.quietThreadShellAtom(ref);
      let previous: string | null | undefined;
      const check = () => {
        const thread = appAtomRegistry.get(atom);
        if (!thread) return;
        const now = new Date().toISOString();
        const before = previous;
        previous = effectiveSnoozed(thread, { now }) ? thread.snoozedUntil : null;
        // Not on the first look, which only means that its questions have just changed.
        if (previous && before === null) woken.delete(key);
        const cleared = thread.snoozedUntil === null || thread.snoozedUntil === before;
        if (previous || !before || before <= now || !cleared) return;
        // A wake he asked for here sends its own questions, also when that fails.
        if (Date.now() - (woken.get(key) ?? 0) > WAKE_KNOWN_MS)
          void withThreadQuestions(ref, null, before)();
      };
      check();
      watches.set(key, appAtomRegistry.subscribe(atom, check));
    }
    for (const [key, stop] of watches)
      if (!wanted.has(key)) {
        stop();
        watches.delete(key);
      }
  };
  sync();
  const unsubscribe = useOpenQuestions.subscribe((state, prev) => {
    if (state.allByThread !== prev.allByThread) sync();
  });
  return () => {
    unsubscribe();
    for (const stop of watches.values()) stop();
  };
}
