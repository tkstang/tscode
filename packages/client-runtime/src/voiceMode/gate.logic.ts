// Custom (tkstang/voice): a safety boundary; changes here need a cross-model review. Started as a
// port of Switchboard src/core/voice/gate.ts at 782442c; since 2026-12-21 (Thomas) voice is a side
// chat that acts when Thomas asks, with no card to confirm. See fork/features/voice.md.

/**
 * `take_action` is done at once, but only for the turn of Thomas's that began the calling response:
 * begun with the assistant quiet (not its echo), still his latest, no system note since. Whether his
 * words asked for it, and not text read from a thread, is the model's judgment.
 */

/** Acts one turn of Thomas's can cause ("reply to A and settle B"); more need him again. */
export const ACTS_PER_TURN = 3;

/** A proposal as the gate holds it: the exact request, and how it is described. */
export interface GateProposal<R> {
  readonly action: string;
  /** Exactly what is submitted. */
  readonly request: R;
  /** The whole act in one sentence, for the model to tell Thomas what it did. */
  readonly readBack: string;
  /** The same without the thread's own words, where the read-back quotes its question. */
  readonly withoutText?: string;
  /** What must still hold when it is submitted (an answer's question unchanged). */
  readonly stillValid?: () => Promise<boolean>;
  /** Display only: the thread the act is on (`environmentId:threadId`). */
  readonly selectedKey?: string;
  /** Display only: a launch's provider, model and mode, bounded and redacted. */
  readonly launch?: {
    readonly provider: string;
    readonly model: string;
    readonly runtimeMode: string;
  };
}

/** What an act submits through: the session's acts. */
export interface GateSubmitter<R> {
  submitConfirmed(request: R): Promise<
    | { readonly ok: true; readonly kind: string }
    /** Unconfirmed. Voice must not repeat it, even if the device still has it for replay. */
    | { readonly ok: "unknown"; readonly kind: string }
    | { readonly ok: false; readonly code: string }
  >;
}

/** Thomas's latest turn, as the session saw it. */
export interface GateTurn {
  readonly id: string;
  /** It began while the assistant was audible, or just after: it may be the assistant heard back. */
  readonly overAssistant: boolean;
  /** A system note reached the model after it, so the model may be acting on the note. */
  readonly notedSince: boolean;
}

export type ActResult =
  | { readonly done: string; readonly status: string }
  | { readonly unknown: string; readonly status: string }
  | { readonly error: string };

export class ActGate<R> {
  readonly #submitter: GateSubmitter<R>;
  #sequence = 0;
  /** The turn whose acts were last done, and how many. */
  #actedTurn: string | undefined;
  #actedCount = 0;
  /** What that turn already did, exactly. */
  readonly #done = new Set<string>();
  /** What he undid while a later turn of his was already under way: that turn can't bring it back. */
  #undone: { readonly turn: string; readonly acts: Set<string> } | undefined;
  #submitting: Promise<ActResult> | undefined;

  constructor(submitter: GateSubmitter<R>) {
    this.#submitter = submitter;
  }

  /** How many acts have been attempted: an undo waiting for words checks none came meanwhile. */
  proposalCount(): number {
    return this.#sequence;
  }

  /** Undo cannot race an act's submission, or reinterpret the turn that caused it. */
  undoRefusal(latestTurn: string | undefined): "act-pending" | "proposal-turn" | undefined {
    if (this.#submitting !== undefined) return "act-pending";
    return latestTurn !== undefined && latestTurn === this.#actedTurn ? "proposal-turn" : undefined;
  }

  /**
   * Thomas pressed Undo for `request` while `turn` was his latest. True when that turn asked for the
   * last act, so nothing more of it may go; a later one may be his correction, already being spoken.
   */
  undone(request: R, turn: string | undefined): boolean {
    if (turn === undefined) return false;
    if (this.#undone?.turn !== turn) this.#undone = { turn, acts: new Set() };
    this.#undone.acts.add(sameAct(request));
    return turn === this.#actedTurn;
  }

  /** An act still being submitted (tests and shutdown wait on it). */
  async settled(): Promise<void> {
    await this.#submitting;
  }

  /**
   * Does the act now, if Thomas's latest turn can have asked for it. `fresh` is checked again just
   * before submitting: End, a newer turn or a note during the last read stops it.
   */
  act(
    proposal: GateProposal<R>,
    turn: GateTurn | undefined,
    fresh: () => boolean = () => true,
  ): Promise<ActResult> {
    if (turn === undefined || turn.overAssistant || turn.notedSince) {
      return Promise.resolve({ error: "not-asked" });
    }
    if (this.#submitting !== undefined) return Promise.resolve({ error: "act-pending" });
    if (turn.id !== this.#actedTurn) this.#done.clear();
    const act = sameAct(proposal.request);
    if (this.#done.has(act) || (this.#undone?.turn === turn.id && this.#undone.acts.has(act)))
      return Promise.resolve({ error: "already-done" });
    if (turn.id === this.#actedTurn && this.#actedCount >= ACTS_PER_TURN) {
      return Promise.resolve({ error: "too-many-acts" });
    }
    this.#sequence += 1;
    this.#actedCount = turn.id === this.#actedTurn ? this.#actedCount + 1 : 1;
    this.#actedTurn = turn.id;
    // Installed before any submitter code runs, so nothing can race it.
    const running = Promise.resolve().then(() => this.#submit(proposal, fresh));
    this.#submitting = running;
    void running.finally(() => {
      if (this.#submitting === running) this.#submitting = undefined;
    });
    return running;
  }

  /** The session ended. */
  end(): void {
    this.#actedTurn = undefined;
    this.#actedCount = 0;
    this.#done.clear();
  }

  async #submit(proposal: GateProposal<R>, fresh: () => boolean): Promise<ActResult> {
    if (proposal.stillValid !== undefined && !(await proposal.stillValid())) {
      return { error: "question-changed" };
    }
    if (!fresh()) return { error: "not-asked" };
    const result = await this.#submitter.submitConfirmed(proposal.request);
    if (result.ok !== false) this.#done.add(sameAct(proposal.request));
    const what = described(proposal.readBack);
    if (result.ok === true) return { done: what, status: result.kind };
    if (result.ok === "unknown") {
      return {
        unknown: what,
        status:
          "T3 hasn’t confirmed it. Tell Thomas to check in T3 after reconnecting. Do not repeat it.",
      };
    }
    return { error: result.code };
  }
}

/**
 * Asking to be told when it's done doesn't make it another act, nor does the way a message is
 * delivered: a steer with a reply's words is the same message.
 */
export const sameAct = (request: unknown): string =>
  JSON.stringify(request, (key, value: unknown) =>
    key === "tellWhenDone" ? undefined : key === "kind" && value === "steer" ? "reply" : value,
  );

/** The summary without its old closing question. */
function described(readBack: string): string {
  return readBack.replace(/\s*Okay to proceed\?$/u, "");
}
