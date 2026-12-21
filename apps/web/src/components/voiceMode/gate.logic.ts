// Custom (tkstang/voice): a safety boundary; changes here need a cross-model review. Started as a
// port of Switchboard src/core/voice/gate.ts at 782442c; since 2026-12-21 (Thomas) it confirms an
// on-screen card instead of a spoken read-back. See fork/features/voice.md.
import { isCancel, isSend } from "./readback.logic";
import { SERVER_VAD } from "./realtime.logic";

/**
 * The confirmation gate: a proposal opens a card on screen showing exactly what would be sent, and
 * it is queued only when Thomas presses that card's Send (or Enter), or a turn of his that began
 * while the card was showing, with the assistant quiet, is as a whole a send phrase ("yeah, send
 * it"). The model has no confirm tool; fork/features/voice.md has the rules.
 */

/** A turn must begin this long after the card appeared to answer it. */
export const CONFIRM_GUARD_MS = 300;
/** How long a card stays up unanswered. */
export const CONFIRM_TIMEOUT_MS = 60_000;

export type GateRefusal = "expired" | "cancelled" | "said-no";

/** What the card shows: display only, written by the page from the resolved request. */
export interface GateCard {
  /** "Reply to TS Code". */
  readonly title: string;
  /** "on studio". */
  readonly where?: string;
  /** Exactly what would be sent: a reply's text, an answer, a prompt. */
  readonly body?: string;
}

/** A proposal as the gate holds it: the exact request, and how it is shown. */
export interface GateProposal<R> {
  readonly action: string;
  /** Exactly what is submitted on confirmation. */
  readonly request: R;
  /** The whole proposal in one sentence, for the model to say if Thomas asks. */
  readonly readBack: string;
  readonly card: GateCard;
  /** What must still hold when Thomas confirms (an answer's question unchanged). */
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

/** What confirmation submits through: the session's acts. */
export interface GateSubmitter<R> {
  submitConfirmed(request: R): Promise<
    | { readonly ok: true; readonly kind: string }
    /** Sent, but whether T3 received it is unknown: it is never sent again. */
    | { readonly ok: "unknown"; readonly kind: string }
    | { readonly ok: false; readonly code: string }
  >;
}

export interface GateListener {
  /** A note for the model (sent as a system message, then a response). */
  note(text: string): void;
  /** The gate's phase changed (the session re-derives its state). */
  changed(): void;
}

interface Open<R> {
  readonly id: string;
  readonly proposal: GateProposal<R>;
  readonly openedAt: number;
  /** The turn that may answer the card: begun while it showed, not yet transcribed. */
  turn?: string | undefined;
  /** That turn began while the assistant was audible (or just after): it may be its echo. */
  turnOverAssistant?: boolean | undefined;
  timer?: ReturnType<typeof setTimeout>;
}

export interface GateOptions {
  readonly now?: () => number;
  /** Server VAD reports speech this much before it began (its prefix padding). */
  readonly onsetPaddingMs?: number;
  readonly guardMs?: number;
  readonly timeoutMs?: number;
}

export class ConfirmGate<R> {
  readonly #submitter: GateSubmitter<R>;
  readonly #now: () => number;
  readonly #guardMs: number;
  readonly #timeoutMs: number;
  readonly #onsetPaddingMs: number;
  #listener: GateListener | undefined;
  #open: Open<R> | undefined;
  #sequence = 0;
  #inputTurn: string | undefined;
  /** The turn that confirmed or refused a card: it can't also authorize an undo. */
  #handledTurn: string | undefined;
  /** The confirmed submit still under way. */
  #submitting: Promise<void> | undefined;

  constructor(submitter: GateSubmitter<R>, options: GateOptions = {}) {
    this.#submitter = submitter;
    this.#now = options.now ?? Date.now;
    this.#guardMs = options.guardMs ?? CONFIRM_GUARD_MS;
    this.#timeoutMs = options.timeoutMs ?? CONFIRM_TIMEOUT_MS;
    this.#onsetPaddingMs = options.onsetPaddingMs ?? SERVER_VAD.prefix_padding_ms;
  }

  attach(listener: GateListener): void {
    this.#listener = listener;
  }

  /** A card is up. */
  open(): boolean {
    return this.#open !== undefined;
  }

  /** Waiting for Thomas to send or cancel (the session's `confirming` state). */
  confirming(): boolean {
    return this.#open !== undefined;
  }

  /** Undo cannot reinterpret a card's own input or race its async submission. */
  undoRefusal(): "card-open" | "confirmation-pending" | "proposal-turn" | undefined {
    if (this.#open !== undefined) return "card-open";
    if (this.#submitting !== undefined) return "confirmation-pending";
    return this.#inputTurn !== undefined && this.#inputTurn === this.#handledTurn
      ? "proposal-turn"
      : undefined;
  }

  /** How many proposals have opened: an undo waiting for words checks none opened meanwhile. */
  proposalCount(): number {
    return this.#sequence;
  }

  /** Display only: the card and its expiry. */
  presentation():
    | {
        /** The proposal's ID: screen confirmation names it, so a replaced card can't be sent. */
        readonly id: string;
        readonly text: string;
        readonly card: GateCard;
        readonly action: string;
        readonly expiresAt: string;
        readonly selectedKey?: string;
        readonly launch?: {
          readonly provider: string;
          readonly model: string;
          readonly runtimeMode: string;
        };
      }
    | undefined {
    const open = this.#open;
    return open === undefined
      ? undefined
      : {
          id: open.id,
          text: open.proposal.readBack,
          card: open.proposal.card,
          action: open.proposal.action,
          expiresAt: new Date(open.openedAt + this.#timeoutMs).toISOString(),
          ...(open.proposal.launch === undefined ? {} : { launch: open.proposal.launch }),
          ...(open.proposal.selectedKey === undefined
            ? {}
            : { selectedKey: open.proposal.selectedKey }),
        };
  }

  /** A confirmed submit still in progress (tests and shutdown wait on it). */
  settled(): Promise<void> {
    return this.#submitting ?? Promise.resolve();
  }

  /**
   * `propose_action` answered: the card opens at once. A new proposal replaces an open card (and
   * any turn bound to it, which can't carry over); none opens while a confirmation is submitting.
   */
  propose(
    proposal: GateProposal<R>,
  ):
    | { readonly proposal: string; readonly onScreen: string }
    | { readonly error: "confirmation-pending" } {
    if (this.#submitting !== undefined) {
      return { error: "confirmation-pending" };
    }
    this.#close();
    this.#sequence += 1;
    const open: Open<R> = { id: `p${this.#sequence}`, proposal, openedAt: this.#now() };
    open.timer = setTimeout(() => {
      if (this.#open === open) this.#refuse("expired");
    }, this.#timeoutMs);
    this.#open = open;
    this.#listener?.changed();
    return { proposal: open.id, onScreen: proposal.readBack };
  }

  /**
   * Thomas started speaking (server VAD). `startedAt` can only read early (the guard uses it);
   * `latestStartedAt` can only read late (the deadline uses it, when the page has one).
   * `overAssistant`: the assistant was audible when it began, or had only just stopped, so it may
   * be the assistant heard back: such a turn can decline the card but never send it.
   */
  speechStarted(
    itemId: string,
    startedAt?: number,
    latestStartedAt?: number,
    overAssistant = true,
  ): void {
    this.#inputTurn = itemId;
    const open = this.#open;
    if (open === undefined) return;
    // A new turn before the bound one was transcribed: Thomas may be taking it back, so the
    // earlier one can no longer send.
    if (open.turn !== undefined && open.turn !== itemId) {
      open.turn = undefined;
      open.turnOverAssistant = undefined;
    }
    // An unknown onset, or one before the card had shown, can't be an answer to it.
    if (startedAt === undefined || !Number.isFinite(startedAt)) return;
    if (startedAt < open.openedAt + this.#guardMs) return;
    // The deadline holds by the onset too, not only the timer, which a busy page can delay. A late
    // onset from the page is already taken past VAD's prefix padding; a lone onset isn't.
    if ((latestStartedAt ?? startedAt + this.#onsetPaddingMs) > open.openedAt + this.#timeoutMs) {
      this.#refuse("expired");
      return;
    }
    open.turn = itemId;
    open.turnOverAssistant = overAssistant;
  }

  /** An input turn's completed transcription. */
  transcription(itemId: string, text: string): void {
    const open = this.#open;
    if (open === undefined || open.turn !== itemId) return;
    const overAssistant = open.turnOverAssistant !== false;
    open.turn = undefined;
    open.turnOverAssistant = undefined;
    if (isSend(text)) {
      // Possibly the assistant heard back: the card stays up for Thomas to say it again.
      if (overAssistant) return;
      if (this.#expired(open)) return;
      this.#accept(open, itemId);
      return;
    }
    if (isCancel(text)) {
      this.#refuse("said-no", itemId);
    }
    // Anything else is conversation: the card stays up.
  }

  /** The bound turn's transcription failed: it can't send. */
  transcriptionFailed(itemId: string): void {
    if (this.#open?.turn === itemId) {
      this.#open.turn = undefined;
      this.#open.turnOverAssistant = undefined;
    }
  }

  /**
   * The card's Send button, or Enter, naming the card shown: Thomas confirms on screen. A card
   * replaced since, or shown for less than the guard, isn't sent.
   */
  confirm(id: string): boolean {
    const open = this.#open;
    if (open === undefined || open.id !== id) return false;
    if (this.#now() < open.openedAt + this.#guardMs) return false;
    if (this.#expired(open)) return false;
    this.#accept(open, undefined);
    return true;
  }

  /** Past the deadline even if the timer hasn't run (a busy page delays it): refused. */
  #expired(open: Open<R>): boolean {
    if (this.#now() <= open.openedAt + this.#timeoutMs) return false;
    this.#refuse("expired");
    return true;
  }

  /** Esc, or the card's Cancel: the open proposal is refused. */
  cancel(): boolean {
    if (this.#open === undefined) {
      return false;
    }
    this.#refuse("cancelled");
    return true;
  }

  /** The session ended: drop everything, say nothing. */
  end(): void {
    this.#close();
    this.#inputTurn = undefined;
    this.#handledTurn = undefined;
  }

  #accept(open: Open<R>, itemId: string | undefined): void {
    this.#close();
    // The latest turn is spent either way: a "cancel it" said just before a click can't undo it.
    this.#handledTurn = itemId ?? this.#inputTurn ?? this.#handledTurn;
    // Install the guard before stillValid, submitter or listener code runs.
    this.#submitting = Promise.resolve()
      .then(() => this.#confirm(open))
      .finally(() => {
        this.#submitting = undefined;
      });
    this.#listener?.changed();
  }

  async #confirm(open: Open<R>): Promise<void> {
    const { proposal } = open;
    if (proposal.stillValid !== undefined && !(await proposal.stillValid())) {
      this.#note(
        "Thomas confirmed, but the question changed in T3 before it was sent, so nothing was sent. Tell him in plain words.",
      );
      return;
    }
    const result = await this.#submitter.submitConfirmed(proposal.request);
    this.#note(
      result.ok === true
        ? `Thomas confirmed it (${result.kind}). Tell him briefly that it's done.`
        : result.ok === "unknown"
          ? `Thomas confirmed it (${result.kind}), but it's unknown whether T3 received it. Tell him to check in T3; it won't be sent again.`
          : `Thomas confirmed it, but T3 refused it (${result.code}, for you only), so nothing was sent. Tell him in plain words, without the code.`,
    );
  }

  #refuse(reason: GateRefusal, itemId?: string): void {
    this.#handledTurn = itemId ?? this.#open?.turn ?? this.#handledTurn;
    this.#close();
    this.#note(REFUSALS[reason]);
    this.#listener?.changed();
  }

  #close(): void {
    clearTimeout(this.#open?.timer);
    this.#open = undefined;
  }

  #note(text: string): void {
    this.#listener?.note(text);
  }
}

const REFUSALS: Readonly<Record<GateRefusal, string>> = {
  expired: "The card timed out before Thomas sent it, so nothing was sent. Tell him briefly.",
  cancelled: "Thomas cancelled the card; nothing was sent. Acknowledge briefly.",
  "said-no": "Thomas said not to send it, so the card is closed and nothing was sent.",
};
