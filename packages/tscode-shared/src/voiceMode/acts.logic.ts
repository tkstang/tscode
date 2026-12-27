// Custom (tkstang/voice): sends what Thomas asks for by voice, at once and once. See
// fork/features/voice.md.
import type { DoneWatch } from "./doneWatch.logic.ts";
import { field } from "./fields.logic.ts";
import { sameAct, type GateSubmitter } from "./gate.logic.ts";
import type { ShownAnswer, VoiceActRequest } from "./intents.logic.ts";

/** Sent without waiting for T3's word, so a slow machine can't silence voice; a failure is noted. */
const MESSAGES: ReadonlySet<VoiceActRequest["kind"]> = new Set([
  "answer",
  "reply",
  "steer",
  "launch",
]);
const KEPT = 3;
/** The same message again this soon after it went is the model repeating itself. */
const SAME_AGAIN_MS = 10_000;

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
  /** It may have reached T3: never send it again. */
  | { readonly outcome: "unknown"; readonly threadId?: string };

export interface ActSender {
  /** Why this environment won't take the act now, if it won't. */
  refusal(request: VoiceActRequest): string | undefined;
  /** `mayGo` is asked again after every wait, just before the request leaves. */
  send(request: VoiceActRequest, mayGo: () => boolean): Promise<SendResult>;
}

export type ActState = "sending" | "sent" | "refused" | "unknown";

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
}

interface Act {
  readonly id: number;
  /** The session that asked for it. */
  readonly owner: object | undefined;
  readonly request: VoiceActRequest;
  readonly label: string;
  readonly where: string | undefined;
  /** When it was asked for, then when it went. */
  at: number;
  /** `presence` when it was asked for. */
  readonly present: number | undefined;
  state: ActState;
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
  /**
   * A number that changes whenever the app stops being in front of the user, and undefined while it
   * isn't. An act goes only if it is the number it was asked under.
   */
  readonly presence?: () => number | undefined;
}

/**
 * The page's acts. They outlive a session: one on its way when it ends still goes. Nothing is ever
 * sent twice.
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

  /** The page's last few, or one session's. */
  views(owner?: object): readonly ActView[] {
    const shown =
      owner === undefined ? this.#acts : this.#acts.filter((act) => act.owner === owner);
    return shown.slice(-KEPT).map((act) => ({
      id: act.id,
      label: act.label,
      ...(act.where === undefined ? {} : { where: act.where }),
      ...bodyOf(act.request),
      state: act.state,
    }));
  }

  /** A submitter for one session's gate. */
  forSession(owner: object): GateSubmitter<VoiceActRequest> {
    return { submitConfirmed: (request) => this.submitConfirmed(request, owner) };
  }

  async submitConfirmed(request: VoiceActRequest, owner?: object) {
    const refusal = this.#sender.refusal(request);
    if (refusal !== undefined) return { ok: false as const, code: refusal };
    const present = this.#options.presence?.();
    if (this.#options.presence !== undefined && present === undefined)
      return { ok: false as const, code: "app-not-open" };
    // "Yeah" as a message goes agrees with it; it doesn't ask for a second one.
    const same = sameAct(request);
    if (
      MESSAGES.has(request.kind) &&
      this.#acts.some(
        (act) => act.state !== "refused" && this.#recent(act) && sameAct(act.request) === same,
      )
    )
      return { ok: false as const, code: "already-done" };
    const act = this.#add(request, owner, present);
    const sending = this.#send(act);
    if (MESSAGES.has(request.kind)) {
      void sending.then((result) => this.#report(act, result));
      return {
        ok: true as const,
        kind: `${request.kind}, sending now${asksToBeTold(request) ? "; a system note will come when it is done" : ""}`,
      };
    }
    const result = await sending;
    if (result.outcome === "refused") return { ok: false as const, code: result.code };
    return result.outcome === "sent"
      ? { ok: true as const, kind: `${request.kind}, done` }
      : { ok: "unknown" as const, kind: request.kind };
  }

  /** Drops the acts that are over from the list; one still going stays. */
  forgetFinished(): void {
    this.#acts = this.#acts.filter((act) => act.state === "sending");
    this.#options.changed();
  }

  #recent(act: Act): boolean {
    return act.state === "sending" || this.#now() < act.at + SAME_AGAIN_MS;
  }

  #add(request: VoiceActRequest, owner: object | undefined, present: number | undefined): Act {
    this.#sequence += 1;
    const act: Act = {
      id: this.#sequence,
      owner,
      request,
      label: this.#label(request),
      where: this.#options.where?.(request),
      at: this.#now(),
      present,
      state: "sending",
    };
    // The list is capped, but never forgets one that could still be sent twice.
    const last = this.#acts.slice(-(KEPT - 1));
    this.#acts = [
      ...this.#acts.filter((entry) => last.includes(entry) || this.#recent(entry)),
      act,
    ];
    return act;
  }

  /** What became of a message, for whoever waits to hear. */
  #report(act: Act, result: SendResult): void {
    const request = act.request;
    const named = field("title", act.where ? `${act.label} (${act.where})` : act.label);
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
        `Not sent: ${named} was refused (${result.code}). Tell Thomas nothing was sent.`,
        act.owner,
      );
    } else if (result.outcome === "unknown") {
      this.#options.note(
        `It's unknown whether T3 received this: ${named}. Tell Thomas to check in T3; it won't be sent again.`,
        act.owner,
      );
    }
  }

  async #send(act: Act): Promise<SendResult> {
    this.#options.changed();
    const { presence } = this.#options;
    let result: SendResult;
    try {
      result = await this.#sender.send(
        act.request,
        () => presence === undefined || presence() === act.present,
      );
    } catch {
      // A throw after the request may have left the page is not a refusal.
      result = { outcome: "unknown" };
    }
    act.state = result.outcome;
    act.at = this.#now();
    this.#options.changed();
    return result;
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
    return { body: request.closes || "Closes it without an answer." };
  if (request.kind === "answer")
    return request.shown === undefined ? {} : { answers: request.shown };
  if ("text" in request && typeof request.text === "string") return { body: request.text };
  if (request.kind === "launch") return { body: request.prompt };
  return {};
}
