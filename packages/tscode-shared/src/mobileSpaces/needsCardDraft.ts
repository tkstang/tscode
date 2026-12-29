// Custom (tkstang/needs-card): a draft lives with the message, beyond a recycled chat row.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { SendOutcome } from "./bulkSendTargets.ts";
import { replyFor, type CardNeed, type NeedAnswer } from "./needsCard.logic.ts";

/** Either feed can learn of a question or approval before the other. */
export function canDeliverNeedsReply(
  shell: { readonly hasPendingApprovals: boolean; readonly hasPendingUserInput: boolean } | null,
  pending: {
    readonly approvals: readonly unknown[];
    readonly userInputs: readonly unknown[];
  } | null,
) {
  return (
    shell !== null &&
    !shell.hasPendingApprovals &&
    !shell.hasPendingUserInput &&
    pending !== null &&
    pending.approvals.length === 0 &&
    pending.userInputs.length === 0
  );
}

type Settings = Pick<EnvironmentThreadShell, "runtimeMode" | "interactionMode" | "modelSelection">;

/** The composer synchronizes mode changes before dispatch. A quick reply cannot skip that step. */
export function pendingReplySettings(thread: Settings, draft: Partial<Settings>) {
  return (
    (draft.runtimeMode !== undefined && draft.runtimeMode !== thread.runtimeMode) ||
    (draft.interactionMode !== undefined && draft.interactionMode !== thread.interactionMode) ||
    (draft.modelSelection !== undefined &&
      JSON.stringify(draft.modelSelection) !== JSON.stringify(thread.modelSelection))
  );
}

interface Draft {
  readonly answers: Readonly<Record<number, NeedAnswer>>;
  readonly state: "idle" | "sending" | SendOutcome;
  readonly edited: string | null;
  readonly text: string;
}

export function createNeedsDraft() {
  let draft: Draft = { answers: {}, state: "idle", edited: null, text: "" };
  const listeners = new Set<() => void>();
  function change(patch: Partial<Draft>) {
    draft = { ...draft, ...patch };
    for (const notify of listeners) notify();
  }
  const locked = () => draft.state === "sending" || draft.state === "sent";
  // The tap must still mean exactly what the user saw, even before React paints a change.
  const ready = (text: string) =>
    !locked() && text !== "" && text === draft.text && text !== draft.edited;
  return {
    read: () => draft,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    answer(needs: readonly CardNeed[], index: number, value: NeedAnswer | null) {
      if (locked() || draft.state === "unknown") return;
      const answers = { ...draft.answers };
      if (value === null) delete answers[index];
      else answers[index] = value;
      change({
        answers,
        text: replyFor(needs, answers),
        state: draft.state === "failed" ? "idle" : draft.state,
      });
    },
    edit(text: string, append: () => boolean) {
      if (ready(text) && append()) change({ edited: text });
    },
    sendHereInstead(text: string) {
      if (!locked() && text === draft.edited) change({ edited: null });
    },
    async send(text: string, deliver: () => Promise<SendOutcome>) {
      if (!ready(text)) return;
      const uncertain = draft.state === "unknown";
      change({ state: "sending" });
      try {
        const outcome = await deliver();
        change({ state: uncertain && outcome === "failed" ? "unknown" : outcome });
      } catch {
        change({ state: "unknown" });
      }
    },
  };
}
