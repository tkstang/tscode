/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createThreadQuestions } from "@tscode/shared/mobile-spaces/threadQuestionSnooze";
import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell } from "~/state/entities";
import { environmentThreadShells } from "~/state/threads";
import { useAnswers, whileSnoozing } from "./answers";
import { currentQuestion, setQuestionSnooze, useOpenQuestions } from "./openQuestions";

export const threadQuestions = createThreadQuestions({
  now: () => Date.now(),
  questions: useOpenQuestions.getState,
  onQuestions: (listener) =>
    useOpenQuestions.subscribe((state, prev) => {
      if (state.allByThread !== prev.allByThread) listener();
    }),
  currentQuestion,
  save: (question, until, reader) =>
    whileSnoozing(question.id, () => setQuestionSnooze(question, until, reader)),
  isSaving: (id) => useAnswers.getState().snoozing.includes(id),
  readThread: (key) => {
    const ref = parseScopedThreadKey(key);
    return ref && readThreadShell(ref);
  },
  watchThread: (key, look) => {
    const ref = parseScopedThreadKey(key);
    if (!ref) return () => {};
    const atom = environmentThreadShells.quietThreadShellAtom(ref);
    const check = () => look(appAtomRegistry.get(atom));
    check();
    return appAtomRegistry.subscribe(atom, check);
  },
  failed: (key, title) =>
    void toastManager.add({
      id: "thread-questions:" + key,
      type: "warning",
      title: "Couldn’t change every question",
      description: title,
    }),
});

export const { watchEarlyWakes } = threadQuestions;
export const withThreadQuestions = (target: ScopedThreadRef, until: string | null) =>
  threadQuestions.withThreadQuestions(scopedThreadKey(target), until);
