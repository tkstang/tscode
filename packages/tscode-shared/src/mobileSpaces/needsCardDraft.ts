// Custom (tkstang/needs-card): a draft lives with the message, beyond a recycled chat row.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { SendOutcome } from "./bulkSendTargets.ts";
import { allCardOptionsPicked } from "./allOptionsPicked.ts";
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

type ReplyOutcome = SendOutcome | "changed" | "unchecked";

type Answers = Readonly<Record<number, NeedAnswer>>;

/** A row already in the panel didn't go into the box, even if it comes back later. */
export const answeredHere = (answers: Answers, needs: readonly CardNeed[]): Answers =>
  Object.fromEntries(Object.entries(answers).filter(([index]) => !needs[Number(index)]?.listed));

/** By what the answers still on the card say, since a row that moves to the panel changes the whole text. */
export const isInMessageBox = (
  { answers, edited }: { readonly answers: Answers; readonly edited: Answers | null },
  needs: readonly CardNeed[],
) =>
  edited !== null &&
  replyFor(needs, answeredHere(answers, needs)) === replyFor(needs, answeredHere(edited, needs));

interface Draft {
  readonly answers: Answers;
  readonly state: "idle" | "sending" | ReplyOutcome;
  readonly edited: string | null;
  readonly text: string;
}

export function createNeedsDraft() {
  let draft: Draft = { answers: {}, state: "idle", edited: null, text: "" };
  let handedOff = false;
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
      if (locked() || draft.state === "unknown" || needs[index]?.listed) return;
      const answers = { ...draft.answers };
      if (value === null) delete answers[index];
      else answers[index] = value;
      const text = replyFor(needs, answers);
      change({ answers, text });
      if (
        value &&
        "reply" in value &&
        draft.state === "idle" &&
        !handedOff &&
        allCardOptionsPicked(needs, answers)
      )
        return text;
    },
    edit(text: string, append: () => boolean) {
      if (ready(text) && append()) {
        // Even after “Send from here instead”, the composer can still contain the edited reply.
        handedOff = true;
        change({ edited: text });
      }
    },
    sendHereInstead(text: string) {
      if (!locked() && text === draft.edited) change({ edited: null });
    },
    async send(text: string, deliver: () => Promise<ReplyOutcome>) {
      if (!ready(text)) return;
      const uncertain = draft.state === "unknown";
      change({ state: "sending" });
      try {
        const outcome = await deliver();
        change({ state: uncertain && outcome !== "sent" ? "unknown" : outcome });
      } catch {
        change({ state: "unknown" });
      }
    },
  };
}
