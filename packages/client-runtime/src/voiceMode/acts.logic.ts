// oxlint-disable effecttsgo/global-timers -- voice runs outside Effect; tests pass its clock and fake its timers
// Custom (tkstang/voice): confirmed acts, the undo delay and undo (decision V3). See
// fork/features/voice.md.
import type { DoneWatch } from "./doneWatch.logic.ts";
import { sameAct, type GateSubmitter } from "./gate.logic.ts";
import type { ShownAnswer, VoiceActRequest } from "./intents.logic.ts";

/** Answer, reply, steer and launch wait this long in the page; undo cancels them. */
export const UNDO_DELAY_MS = 2_000;
const HELD: ReadonlySet<VoiceActRequest["kind"]> = new Set(["answer", "reply", "steer", "launch"]);
/** A sent state act is undone with the opposite command; unsnooze has none (the time is gone). */
const OPPOSITE: Partial<Record<VoiceActRequest["kind"], VoiceActRequest["kind"]>> = {
  settle: "unsettle",
  unsettle: "settle",
  snooze: "unsnooze",
  "mark-read": "mark-unread",
  "mark-unread": "mark-read",
};
const KEPT = 3;
/** The same message again this soon after it went is the model repeating itself. */
const SAME_AGAIN_MS = 10_000;
/** With `needsShown`: an act whose card hasn't appeared by now is never sent. */
export const SHOW_WITHIN_MS = 3_000;
/** With `stillShown`: no answer by now means the card can't be seen. */
export const STILL_SHOWN_WITHIN_MS = 500;
/** With `presence`: a timer later than this ran while the app was suspended. */
const LATE_MS = 1_000;

export type SendResult =
  /**
   * A launch names the thread it created (or may have, when unknown); a message, its ID; an answer,
   * its dispatched message ID or the live run that asked.
   */
  | {
      readonly outcome: "sent";
      readonly threadId?: string;
      readonly messageId?: string;
      readonly runOrdinal?: number;
    }
  | { readonly outcome: "refused"; readonly code: string }
  /** It may have reached T3: never send it again. `queued`: this device still holds it. */
  | { readonly outcome: "unknown"; readonly threadId?: string; readonly queued?: true };

export interface ActSender {
  /** Why this environment won't take the act now, if it won't. */
  refusal(request: VoiceActRequest): string | undefined;
  /** `mayGo` is asked again after every wait, just before the request leaves. */
  send(request: VoiceActRequest, mayGo: () => boolean): Promise<SendResult>;
}

export type ActState =
  | "waiting"
  | "sending"
  | "sent"
  | "cancelled"
  | "refused"
  | "unknown"
  | "undone"
  /** Its reversal was sent, but whether T3 received it is unknown. */
  | "undo-unknown";

export interface ActView {
  readonly id: number;
  /** "Answer to Retry webhook deliveries": the act and its thread, for the panel. */
  readonly label: string;
  /** Its machine and project, where the client shows them. */
  readonly where?: string;
  /** What it sends, as written: a message, a free-text answer or a prompt. */
  readonly body?: string;
  /** An answer's questions and what each gets, in the user's or the options' words. */
  readonly answers?: readonly ShownAnswer[];
  readonly state: ActState;
  /** While waiting: when it sends (epoch ms). */
  readonly sendsAt?: number;
  readonly undoable: boolean;
}

export type UndoResult =
  | { readonly undone: string; readonly sent: boolean }
  | {
      readonly error:
        | "nothing-to-undo"
        | "already-sending"
        | "already-sent"
        | "cannot-undo"
        | "undo-refused"
        | "undo-unknown";
    };

interface Act {
  readonly id: number;
  /** The session that confirmed it; voice undo reaches only its own session's acts. */
  readonly owner: object | undefined;
  readonly request: VoiceActRequest;
  readonly label: string;
  readonly where: string | undefined;
  state: ActState;
  /** Waiting on this device for the connection, where undoing it takes it back. */
  queued?: boolean;
  sendsAt?: number;
  timer?: ReturnType<typeof setTimeout>;
  /** `presence` when it was asked for. */
  readonly present: number | undefined;
}

export interface ActsOptions {
  /** A system note to the model, when the session that asked for the act is still live. */
  readonly note: (text: string, owner: object | undefined) => void;
  readonly changed: () => void;
  readonly where?: (request: VoiceActRequest) => string | undefined;
  /** A new thread left the page (sent, or maybe); a skill run's session can watch it finish. */
  readonly launched?: (
    launch: { readonly environmentId: string; readonly threadId: string; readonly skill?: string },
    owner: object | undefined,
  ) => void;
  /** Sent, and Thomas asked to be told when it is done. */
  readonly tellWhenDone?: (watch: DoneWatch, owner: object | undefined) => void;
  readonly now?: () => number;
  readonly delayMs?: number;
  /** The undo delay starts only once the act's card is on screen (`shown`). */
  readonly needsShown?: boolean;
  /** Asked as an act's delay ends: whether its card can be seen at that moment. */
  readonly stillShown?: (id: number) => Promise<boolean>;
  /**
   * A number that changes whenever the app stops being in front of the user, and undefined while it
   * isn't. An act goes only if it is the number it was asked under.
   */
  readonly presence?: () => number | undefined;
}

/**
 * The page's acts. They outlive a session: an act in its undo window still sends after End unless
 * undone, and the panel's Undo works on the kept transcript. Nothing is ever sent twice.
 */
export class VoiceActs implements GateSubmitter<VoiceActRequest> {
  readonly #sender: ActSender;
  readonly #options: ActsOptions;
  readonly #label: (request: VoiceActRequest) => string;
  #acts: Act[] = [];
  #sequence = 0;

  constructor(
    sender: ActSender,
    label: (request: VoiceActRequest) => string,
    options: ActsOptions,
  ) {
    this.#sender = sender;
    this.#label = label;
    this.#options = options;
  }

  /** All of the page's, or one session's. */
  views(owner?: object): readonly ActView[] {
    const last = this.#acts.at(-1);
    const shown =
      owner === undefined ? this.#acts : this.#acts.filter((act) => act.owner === owner);
    return shown.map((act) => ({
      id: act.id,
      label: act.label,
      ...(act.where === undefined ? {} : { where: act.where }),
      ...bodyOf(act.request),
      state: act.state,
      ...(act.sendsAt === undefined || act.state !== "waiting" ? {} : { sendsAt: act.sendsAt }),
      // Every act still in its delay can be cancelled on its own; a sent one only if it's the last.
      undoable: act.state === "waiting" || (act === last && undoable(act)),
    }));
  }

  /** A submitter for one session's gate: its acts are the ones its voice undo can reach. */
  forSession(owner: object): GateSubmitter<VoiceActRequest> {
    return { submitConfirmed: (request) => this.submitConfirmed(request, owner) };
  }

  async submitConfirmed(request: VoiceActRequest, owner?: object) {
    const refusal = this.#sender.refusal(request);
    if (refusal !== undefined) return { ok: false as const, code: refusal };
    if (this.#options.presence !== undefined && this.#options.presence() === undefined)
      return { ok: false as const, code: "app-not-open" };
    // "Yeah" as a message goes agrees with it; it doesn't ask for a second one.
    const same = sameAct(request);
    if (
      HELD.has(request.kind) &&
      this.#acts.some(
        ({ state, sendsAt, request: other }) =>
          (state === "waiting" ||
            state === "sending" ||
            ((state === "sent" || state === "unknown") &&
              this.#now() < (sendsAt ?? 0) + SAME_AGAIN_MS)) &&
          sameAct(other) === same,
      )
    )
      return { ok: false as const, code: "already-done" };
    const act = this.#add(request, owner);
    if (HELD.has(request.kind)) {
      const delay = this.#delay();
      act.state = "waiting";
      if (this.#options.needsShown === true)
        act.timer = setTimeout(
          () => this.#drop([act], "it never appeared on screen"),
          SHOW_WITHIN_MS,
        );
      else this.#startDelay(act);
      this.#options.changed();
      return {
        ok: true as const,
        kind: `${request.kind}, sending in ${delay / 1000} seconds${asksToBeTold(request) ? "; a system note will come when it is done" : ""}`,
      };
    }
    act.state = "sending";
    this.#options.changed();
    const result = await this.#send(act.request, () => this.#present(act));
    act.state = result.outcome === "sent" ? "sent" : result.outcome;
    act.queued = result.outcome === "unknown" && result.queued === true;
    this.#options.changed();
    if (result.outcome === "refused") return { ok: false as const, code: result.code };
    return result.outcome === "sent"
      ? { ok: true as const, kind: `${request.kind}, done` }
      : { ok: "unknown" as const, kind: request.kind };
  }

  /** What an act does; the last one's without an ID. */
  request(id?: number): VoiceActRequest | undefined {
    return (id === undefined ? this.#acts.at(-1) : this.#acts.find((act) => act.id === id))
      ?.request;
  }

  /** The act's card is on screen: its undo delay starts now. */
  shown(id: number): void {
    const act = this.#acts.find((entry) => entry.id === id);
    if (act?.state !== "waiting" || act.sendsAt !== undefined) return;
    clearTimeout(act.timer);
    this.#startDelay(act);
    this.#options.changed();
  }

  /** The act's card can't be seen, though the app is open: it is cancelled if its delay had begun. */
  notShown(id: number): void {
    this.#drop(
      this.#acts.filter((act) => act.id === id && act.sendsAt !== undefined),
      "it was off the screen",
    );
  }

  /** The user can no longer see what would be sent: nothing still in its delay goes. */
  cancelWaiting(why: string): void {
    this.#drop(
      this.#acts.filter((act) => act.state === "waiting"),
      why,
    );
  }

  /** Drops the acts that are over from the list; one still waiting or going stays. */
  forgetFinished(): void {
    this.#acts = this.#acts.filter((act) => act.state === "waiting" || act.state === "sending");
    this.#options.changed();
  }

  #delay(): number {
    return this.#options.delayMs ?? UNDO_DELAY_MS;
  }

  #startDelay(act: Act): void {
    act.sendsAt = this.#now() + this.#delay();
    act.timer = setTimeout(() => void this.#sendHeld(act), this.#delay());
  }

  #drop(acts: readonly Act[], why: string): void {
    const dropped = acts.filter((act) => act.state === "waiting");
    if (dropped.length === 0) return;
    for (const act of dropped) {
      clearTimeout(act.timer);
      act.state = "cancelled";
    }
    this.#options.changed();
    for (const act of dropped)
      this.#options.note(
        `Not sent: the ${act.request.kind} was cancelled because ${why}. Tell Thomas nothing was sent.`,
        act.owner,
      );
  }

  /** Whether the app is still in front of the user, as it was when this act was asked for. */
  #present(act: Act): boolean {
    return this.#options.presence === undefined || this.#options.presence() === act.present;
  }

  /**
   * Voice undo (with an owner): every act of that session still in its delay is cancelled, since
   * nothing of them has gone out; with none waiting, its last act is reversed. The panel's Undo
   * names one act: cancelled if waiting, reversed if it is the last.
   */
  async undo(owner?: object, id?: number): Promise<UndoResult> {
    if (id === undefined) {
      const waiting = this.#acts.filter(
        (entry) => entry.state === "waiting" && (owner === undefined || entry.owner === owner),
      );
      if (waiting.length > 0) {
        for (const entry of waiting) {
          clearTimeout(entry.timer);
          entry.state = "cancelled";
        }
        this.#options.changed();
        return { undone: waiting.map((entry) => entry.request.kind).join(" and "), sent: false };
      }
    }
    const named = id === undefined ? undefined : this.#acts.find((entry) => entry.id === id);
    if (named?.state === "waiting") {
      clearTimeout(named.timer);
      named.state = "cancelled";
      this.#options.changed();
      return { undone: named.request.kind, sent: false };
    }
    const act = this.#acts.at(-1);
    if (
      act === undefined ||
      (owner !== undefined && act.owner !== owner) ||
      (id !== undefined && act.id !== id)
    )
      return { error: "nothing-to-undo" };
    if (act.state === "sending") return { error: "already-sending" };
    const { state } = act;
    if (state !== "sent" && !act.queued) return { error: "nothing-to-undo" };
    if (HELD.has(act.request.kind)) return { error: "already-sent" };
    const opposite = OPPOSITE[act.request.kind];
    if (opposite === undefined || !("target" in act.request)) return { error: "cannot-undo" };
    const reverse = { kind: opposite, target: act.request.target } as VoiceActRequest;
    if (this.#sender.refusal(reverse) !== undefined) return { error: "undo-refused" };
    act.state = "sending";
    this.#options.changed();
    const result = await this.#send(reverse);
    // Only a confirmed reversal marks it undone. An unknown one may have reached T3, so it is
    // never offered again; a refused one leaves the act as it was.
    act.state =
      result.outcome === "sent" ? "undone" : result.outcome === "unknown" ? "undo-unknown" : state;
    if (result.outcome !== "refused") act.queued = false;
    this.#options.changed();
    if (result.outcome === "sent") return { undone: act.request.kind, sent: true };
    return { error: result.outcome === "refused" ? "undo-refused" : "undo-unknown" };
  }

  #add(request: VoiceActRequest, owner: object | undefined): Act {
    this.#sequence += 1;
    const act: Act = {
      id: this.#sequence,
      owner,
      request,
      label: this.#label(request),
      where: this.#options.where?.(request),
      state: "sending",
      present: this.#options.presence?.(),
    };
    // History is capped, but an act still waiting is never dropped: its undo must stay reachable.
    const recent = this.#acts.slice(-(KEPT - 1));
    const waiting = this.#acts.filter(
      (entry) => entry.state === "waiting" && !recent.includes(entry),
    );
    this.#acts = [...waiting, ...recent, act];
    return act;
  }

  async #sendHeld(act: Act): Promise<void> {
    if (act.state !== "waiting") return;
    if (this.#options.presence !== undefined) {
      if (!this.#present(act)) return this.#drop([act], "Thomas left the app");
      if (this.#now() > (act.sendsAt ?? 0) + LATE_MS)
        return this.#drop([act], "the app was suspended");
    }
    if (this.#options.stillShown !== undefined) {
      const seen = await this.#stillShown(act.id, this.#options.stillShown);
      // Undo, End or leaving may have cancelled it meanwhile.
      if (act.state !== "waiting") return;
      if (!seen) return this.#drop([act], "it was off the screen");
      if (!this.#present(act)) return this.#drop([act], "Thomas left the app");
    }
    act.state = "sending";
    this.#options.changed();
    const result = await this.#send(act.request, () => this.#present(act));
    act.state = result.outcome === "sent" ? "sent" : result.outcome;
    this.#options.changed();
    const request = act.request;
    if (
      request.kind === "launch" &&
      result.outcome !== "refused" &&
      result.threadId !== undefined
    ) {
      const { environmentId, skill } = request;
      this.#options.launched?.(
        { environmentId, threadId: result.threadId, ...(skill === undefined ? {} : { skill }) },
        act.owner,
      );
    }
    if (result.outcome === "sent" && asksToBeTold(request)) {
      const watch = doneWatch(request, result);
      if (watch !== undefined) this.#options.tellWhenDone?.(watch, act.owner);
      else if (request.kind === "answer") {
        this.#options.note(
          "The answer was sent, but I cannot watch for completion. Let the user know.",
          act.owner,
        );
      }
    }
    if (result.outcome === "refused") {
      this.#options.note(
        `Not sent: ${act.request.kind} was refused (${result.code}). Tell Thomas nothing was sent.`,
        act.owner,
      );
    } else if (result.outcome === "unknown") {
      this.#options.note(
        `It's unknown whether T3 received the ${act.request.kind}. Tell Thomas to check in T3; it won't be sent again.`,
        act.owner,
      );
    }
  }

  #stillShown(id: number, ask: (id: number) => Promise<boolean>): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), STILL_SHOWN_WITHIN_MS);
      const settle = (seen: boolean) => {
        clearTimeout(timer);
        resolve(seen);
      };
      ask(id).then(settle, () => settle(false));
    });
  }

  async #send(request: VoiceActRequest, mayGo: () => boolean = () => true): Promise<SendResult> {
    try {
      return await this.#sender.send(request, mayGo);
    } catch {
      // A throw after the request may have left the page is not a refusal.
      return { outcome: "unknown" };
    }
  }

  #now(): number {
    return (this.#options.now ?? Date.now)();
  }
}

/** A skill's result is read out anyway. */
function asksToBeTold(request: VoiceActRequest): boolean {
  return (
    "tellWhenDone" in request &&
    request.tellWhenDone === true &&
    !(request.kind === "launch" && request.skill !== undefined)
  );
}

function doneWatch(
  request: VoiceActRequest,
  sent: Extract<SendResult, { outcome: "sent" }>,
): DoneWatch | undefined {
  const message = sent.messageId === undefined ? {} : { messageId: sent.messageId };
  if (request.kind === "launch") {
    const { environmentId } = request;
    const { threadId } = sent;
    return threadId === undefined ? undefined : { environmentId, threadId, ...message };
  }
  if (request.kind === "answer") {
    if (sent.messageId !== undefined)
      return { ...request.target, ...message, answered: request.requestId };
    const { runOrdinal: ordinal } = sent;
    return ordinal === undefined
      ? undefined
      : { ...request.target, ordinal, answered: request.requestId };
  }
  return { ...request.target, ...message };
}

function bodyOf(request: VoiceActRequest): Pick<ActView, "body" | "answers"> {
  if (request.kind === "answer" && request.closes !== undefined)
    // Always words: the phone sends only what it can see on the card.
    return { body: request.closes || "Closes it without an answer." };
  if (request.kind === "answer")
    return request.shown === undefined ? {} : { answers: request.shown };
  if ("text" in request && typeof request.text === "string") return { body: request.text };
  if (request.kind === "launch") return { body: request.prompt };
  return {};
}

function undoable(act: Act): boolean {
  return (
    act.state === "waiting" ||
    ((act.state === "sent" || (act.state === "unknown" && act.queued === true)) &&
      OPPOSITE[act.request.kind] !== undefined)
  );
}
