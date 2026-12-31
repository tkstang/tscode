// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers -- voice runs outside Effect; tests pass its clock and fake its timers
// Custom (tkstang/voice): ported from Switchboard src/core/voice/session.ts at 782442c. See fork/features/voice.md.
import { HandleTable } from "./handles.logic.ts";
import type { VoiceKeyFailure } from "./keyEndpoint.logic.ts";
import type { VoiceMeasureEvent } from "./measure.logic.ts";
import { toolPresentation, toolStep } from "./presentation.logic.ts";
import {
  AUDIO_BYTES_PER_MS,
  decodeServerEvent,
  DEFAULT_REALTIME_MODEL,
  SERVER_VAD,
  sessionUpdate,
  type ClientEvent,
  type ConnectRealtime,
  type RealtimeTool,
  type RealtimeTransport,
  type ServerEvent,
} from "./realtime.logic.ts";
import {
  onlyFillers,
  onlyPlainAnswer,
  plainAnswerInEcho,
  soundsLikeEcho,
  wordsOverVoice,
} from "./echo.logic.ts";
import { normalizeSpoken } from "./readback.logic.ts";
import { redact } from "./redact.logic.ts";
import { SpendMeter } from "./spend.logic.ts";
import { threadItemKey, type VoiceOpenThread } from "./voiceReads.logic.ts";

/**
 * The voice session: a state machine over one Realtime socket. Every microphone frame goes to the
 * server in every live state unless muted, so speech over a tool call or a read-back still reaches
 * turn detection. Each start fetches a 60-second key and drops it after connecting.
 */

/** One microphone frame, at most (§3). */
export const MAX_AUDIO_FRAME_BYTES = 16 * 1024;
/** One `voice.output` push, at most; longer deltas are split. */
export const MAX_OUTPUT_FRAME_BYTES = 16 * 1024;
export const IDLE_END_MS = 2 * 60_000;
export const SESSION_LIMIT_MS = 30 * 60_000;
/** Switchboard-defined: opening the socket and configuring the session. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** A capped session bounds each response so the estimate holds (§1 Spend). */
export const CAPPED_MAX_OUTPUT_TOKENS = 1_024;
/** A turn starting this soon after the assistant's audio ended may be its echo. */
const ASSISTANT_ECHO_GUARD_MS = 300;
/**
 * Sound beginning this soon after the assistant's audio ended still counts as over it: the room and
 * the latency estimates give it a tail. People rarely answer sooner.
 */
const VOICE_TAIL_MS = 150;
/** After a barge-in flush, the assistant counts as audible this much longer. */
const FLUSH_MARGIN_MS = 500;
/** A system note waits until nobody has been talking, and nothing is under way, for this long. */
const NOTE_QUIET_MS = 1_500;
/** Speech reported later than this after it began may be over, and another thread on screen. */
const SCREEN_NOTE_MS = 1_000;
/**
 * Sound this long over voice is Thomas talking, and cuts it before his words arrive. Turn detection
 * reports a stop only after its own silence, which is added to this.
 */
export const CUT_SOUND_MS = 800;
/** A transcript this late after a turn's end counts as failed, so the turn isn't left waiting. */
export const TRANSCRIPT_WAIT_MS = 1_500;
/** A refused request is made again after this, if no response has ended meanwhile. */
const REFUSED_RETRY_MS = 1_000;
/** The tool that ends a response with nothing said. */
export const STAY_SILENT = "stay_silent";
/** Voice speaks first, so Thomas hears that it is connected (2026-12-27). */
const greeting = (about: string | undefined) =>
  [
    'You are the voice of T3 Code, and Thomas has just connected. Greet him in one short spoken English sentence, such as "Hi Thomas, I\'m here."',
    ...(about === undefined
      ? []
      : [`This conversation is about his thread titled "${about}"; you may name it.`]),
    "Say nothing else: no news, no offers and no list of what you can do.",
  ].join(" ");
/** A drained report this close to what was received counts as all played. */
const PLAYED_TOLERANCE_MS = 50;

export type VoiceStateName =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "unavailable";

/** Why a session can't run (§1); the key endpoint's codes come from `keyEndpoint.logic.ts`. */
export type VoiceUnavailableCode =
  | VoiceKeyFailure
  | "voice-socket-failed"
  | "microphone-denied"
  | "voice-only-busy"
  | "voice-only-missing"
  | "voice-only-unavailable"
  | "voice-audio-failed";

/** Why a session ended. */
export type VoiceEndReason =
  | "button"
  | "escape"
  | "window-closed"
  /** A phone: the app was left, or the phone locked. */
  | "left-app"
  /** A phone: a call, or headphones came or went. */
  | "audio-changed"
  | "idle"
  | "time-limit"
  | "spend-cap";

/** What the page renders. */
export interface VoiceStateView {
  readonly state: VoiceStateName;
  readonly muted: boolean;
  /** What a running tool is doing, in plain words ("Reading Release notes…"); gone when it's done. */
  readonly tool?: string;
  readonly selectedKey?: string;
  /** A fresh thread-targeting tool result, including repeated keys. */
  readonly selectionVersion?: number;
  readonly coverage?: { readonly title: string; readonly sentence: string };
  readonly code?: VoiceUnavailableCode;
  /** On `idle` after a session: why it ended. */
  readonly ended?: VoiceEndReason;
  /** When the session reached `listening` (ISO). */
  readonly startedAt?: string;
  /** USD counted from usage so far (K7). */
  readonly spentUsd?: number;
}

export interface VoiceCaption {
  /** A per-session caption ID (`c1`, …); a later push replaces its text. */
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly final: boolean;
}

export interface VoiceOutput {
  /** A per-session audio ID (`a1`, …), one per response audio item. */
  readonly id: string;
  /** PCM16 LE mono 24 kHz. */
  readonly audio: Uint8Array;
}

export interface VoicePlayed {
  readonly id: string;
  /** How much of the item has played, in ms. */
  readonly ms: number;
  /** The page's queue ran out after this item. */
  readonly drained: boolean;
}

/** Where the session's pushes go (main sends them to the inbox page). */
export interface VoiceSink {
  state(view: VoiceStateView): void;
  caption(caption: VoiceCaption): void;
  output(output: VoiceOutput): void;
  /** Drop queued playback: a barge-in, or the session ended. */
  flush(reason: "barge-in" | "end"): void;
}

/** The act gate's surface the session drives; `gate.logic.ts` implements it. */
export interface VoiceGate {
  end(): void;
}

/** The tools a session offers (`VoiceToolHost`). */
export interface VoiceTools {
  definitions(): readonly RealtimeTool[];
  /** `turn`: Thomas's latest turn when the calling response began. */
  call(
    name: string,
    argumentsJson: string,
    context?: { readonly turn?: string | undefined },
  ): Promise<unknown>;
  running(): boolean;
  cancel(): boolean;
  /** The session instructions, written by the page, never by the model. */
  instructions(): string;
  /** What a call is doing, in plain words, while it runs. */
  step?(name: string, argumentsJson: string): string | undefined;
  /** Whether a result carries thread text after which only a new turn may act. */
  carriesThreadText?(name: string, result: unknown): boolean;
  /** The title of the one thread the session is about. */
  readonly about?: string;
  /** The act gate, when the session may act. */
  readonly gate?: VoiceGate;
}

/** What a start gets from the key endpoint. */
export type VoiceKeyResult =
  | {
      readonly ok: true;
      readonly key: string;
      readonly model: string;
      readonly voice: string;
    }
  | { readonly ok: false; readonly code: VoiceKeyFailure };

export interface VoiceSessionOptions {
  readonly connect: ConnectRealtime;
  /** Asked at each start, for a fresh short-lived key. */
  readonly key: () => Promise<VoiceKeyResult>;
  /** One tool host per session, over that session's handles. */
  readonly tools: (handles: HandleTable) => VoiceTools;
  readonly sink: VoiceSink;
  /** Microphone access, asked before connecting; false is a denial. */
  readonly askMicrophone?: () => Promise<boolean>;
  /**
   * A spend cap for agent-driven checks only (§1 Spend, §10); Thomas's
   * sessions have none.
   */
  readonly spendCapUsd?: number;
  /**
   * `page`: the page reports what played (`voice.played`), and a reply
   * ends when it has. `none`: no page (a plain-Node harness); a reply ends
   * when its audio has arrived.
   */
  readonly playback?: "page" | "none";
  /**
   * Whether long sound over voice cuts it before any words arrive; true unless given. False where
   * voice may hear itself (a phone's speaker): then only words cut it. Asked each time, since the
   * route can change.
   */
  readonly cutOnSound?: () => boolean;
  /** What is open on screen, noted as each turn begins. The note stays on this device. */
  readonly openThread?: () => VoiceOpenThread;
  /** What the session measures about itself: numbers and closed codes only. */
  readonly observe?: (event: VoiceMeasureEvent) => void;
  readonly idleMs?: number;
  readonly limitMs?: number;
  readonly connectTimeoutMs?: number;
  readonly now?: () => number;
}

export type VoiceStartResult =
  | { readonly ok: true; readonly state: VoiceStateView }
  /** A session is already running on this installation (§1). */
  | {
      readonly ok: false;
      readonly code: "voice-session-limit";
      readonly state: VoiceStateView;
    };

/** The states that accept microphone audio when not muted (§1). */
const AUDIO_STATES: ReadonlySet<VoiceStateName> = new Set(["listening", "thinking", "speaking"]);

/** Whether a frame is sent in this state: every live state, unless muted. */
export function acceptsAudio(view: VoiceStateView): boolean {
  return AUDIO_STATES.has(view.state) && !view.muted;
}

/** What a response is for: Thomas's words, what follows a tool or a note, or the greeting. */
type ResponseKind = "answer" | "continuation" | "greeting";

interface ResponseTrack {
  readonly id: string;
  /** Undefined when it was never seen created. */
  kind?: ResponseKind | undefined;
  /** Ended (`response.done`), or cancelled by a barge-in. */
  done: boolean;
  /** Function calls of this response still running. */
  pending: number;
  calls: number;
  /**
   * No further response is asked for this one's calls: already asked, or
   * it didn't complete (cancelled, failed, interrupted by speech).
   */
  continued: boolean;
  /** `response.done`'s status; cancelled by a barge-in otherwise. */
  completed: boolean;
}

/**
 * The server refuses a `response.create` while another response is active,
 * such as one just cancelled; it is retried when that response ends.
 */
const ACTIVE_RESPONSE = "conversation_already_has_active_response";

interface OutputItem {
  readonly id: string;
  readonly itemId: string;
  readonly responseId: string;
  readonly contentIndex: number;
  receivedBytes: number;
  playedMs: number;
  audioDone: boolean;
  drained: boolean;
  finished: boolean;
}

/** One speech turn of Thomas's, or a sound taken for one. */
interface Turn {
  readonly id: string;
  /** Its transcript once it completes ('' when it failed). */
  text?: string;
  /** It began while the assistant was audible, or too soon after: it may be its echo. */
  readonly overAssistant: boolean;
  /** A system note went to the model after it began. */
  notedSince: boolean;
  /** Thread text went to the model after it began (`carriesThreadText`). */
  readSince: boolean;
  /** Its capture-clock onset, when known. */
  readonly onset?: number;
  /** What was open on screen as it began. Left out when the turn was reported too late to tell. */
  readonly open?: VoiceOpenThread;
  /** The turn before, if voice had said nothing to it yet: the next answer is to both. */
  readonly joins?: Turn;
  /** Voice has begun to say something to it, or chose to stay silent. */
  replied: boolean;
  /** The audio items it could echo: those still playing as it began, else the last to end. */
  readonly echoOf: readonly string[];
  /** Its first word, not its padding, came while the assistant was audible. */
  readonly during: boolean;
  /** It began over the assistant or its tail, so it is judged as words over voice. */
  readonly over: boolean;
  /**
   * Voice's own sound could reach the microphone as it began, so sound and short words over it prove
   * nothing. Kept from then: headphones connected since don't make it his.
   */
  readonly selfHeard: boolean;
  /** Not yet `CUT_SOUND_MS` of sound. */
  short: boolean;
  /** Its sound has ended; only its transcript is awaited. */
  stopped: boolean;
  /** It came before all of what voice was saying was known, so only "yes" is surely not an echo. */
  early: boolean;
  /** Runs until it is long, then until its transcript is overdue. */
  timer?: ReturnType<typeof setTimeout>;
  readonly settled: Promise<void>;
  readonly settle: () => void;
}

/** A turn of Thomas's as the tools judge it. */
export interface UserTurn {
  readonly id: string;
  /** A system note has gone to the model since it began. */
  readonly notedSince: boolean;
  /** Thread text that asks for a new turn has. */
  readonly readSince?: true;
  /** It gets no reply of its own: a sound, "um", or voice's echo. */
  readonly ignored?: true;
  /**
   * What was open on screen as he spoke, where the client says. Several when it changed between
   * turns that get one answer, as when a pause splits a sentence.
   */
  readonly open?: readonly VoiceOpenThread[];
}

/** What was open, each once, over a turn and those with words it carries on from: none if unsure. */
function openOver(live: Live, turn: Turn): readonly VoiceOpenThread[] {
  const open = new Map<string, VoiceOpenThread>();
  for (let each: Turn | undefined = turn; each !== undefined; each = each.joins) {
    if (live.ignored.has(each.id)) continue;
    if (each.open === undefined) return [];
    const key =
      typeof each.open === "string"
        ? each.open
        : threadItemKey(each.open.environmentId, each.open.threadId);
    open.set(key, each.open);
  }
  return [...open.values()];
}

/** One session's state, dropped whole when it ends. */
class Live {
  transport: RealtimeTransport | undefined;
  readonly handles = new HandleTable();
  readonly tools: VoiceTools;
  spend: SpendMeter;
  /** Session-cumulative PCM timeline: only accepted appends advance it. */
  inputMs = 0;
  inputOriginKnown = true;
  /** `at`: capture time (can only read early); `late`: arrival time (can only read late). */
  readonly inputSpans: { start: number; end: number; at: number; late: number }[] = [];
  ready = false;
  muted = false;
  startedAt: number | undefined;
  lastActivity: number;
  tool: string | undefined;
  selectedKey: string | undefined;
  selectionVersion = 0;
  coverage: VoiceStateView["coverage"];
  /**
   * Turns not yet decided on, by item: nothing is asked of the model until their words, or the lack
   * of any, say whether they get an answer.
   */
  readonly held = new Map<string, Turn>();
  /** Turns that got no answer: only "um", or `dropped` too, as a sound or voice's own echo. */
  readonly ignored = new Map<string, { readonly dropped: boolean }>();
  /** Thomas's words wait for an answer, which goes once voice is quiet. */
  owed = false;
  /** The greeting is still to come; once he has said something, it no longer is. */
  greet = false;
  /**
   * The one `response.create` not yet started or refused, with the turn it answers. Every response
   * is one the page asked for, one at a time, so the next to start is this one's.
   */
  create:
    | {
        readonly eventId: string;
        turn: string | undefined;
        readonly kind: ResponseKind;
        /** Thomas spoke before it began, so it is cancelled as it does. */
        cancelled: boolean;
      }
    | undefined;
  /** A response ended without its ID while one was asked for (OpenAI sends IDs). */
  unattributed = false;
  createSeq = 0;
  /** The server refused a create because a response is still ending: wait for that end. */
  refused = false;
  /**
   * Which turn of Thomas's each response answers, fixed at its `response.created`: a response never
   * seen created answers none, so it can't act.
   */
  readonly responseTurns = new Map<string, string | undefined>();
  /** A continuation waits for the active response to end (§3). */
  deferred = false;
  /** The turn that continuation belongs to; none when several wait with different ones. */
  deferredTurn: string | undefined;
  /** Thomas is speaking. */
  userSpeaking = false;
  pendingCalls = 0;
  readonly responses = new Map<string, ResponseTrack>();
  readonly outputs = new Map<string, OutputItem>();
  readonly captions = new Map<string, { id: string; text: string; final: boolean }>();
  /** Thomas's latest speech turn, dropped ones included. */
  lastTurn: Turn | undefined;
  /** Every one of them, oldest first. */
  readonly turns: Turn[] = [];
  /** When the assistant's audio last finished playing. */
  assistantEndAt: number | undefined = undefined;
  /** The audio item that last finished playing, or was interrupted. */
  lastPlayed: string | undefined;
  outputSeq = 0;
  captionSeq = 0;
  /** When system notes last went to the model. */
  notedAt: number | undefined;
  /** When thread text that asks for a new turn last went to the model. */
  readAt: number | undefined;
  /** System notes waiting for quiet, oldest first. */
  notes: { text: string; delivered?: ((sent: boolean) => void) | undefined }[] = [];
  noteTimer: ReturnType<typeof setTimeout> | undefined;
  /** Measured only: when Thomas's turn ended, until its first reply audio, and tools run since. */
  turnEndedAt: number | undefined;
  toolsSinceTurn = 0;
  /** Measured only: when the session was sent its configuration. */
  configuringAt = 0;
  readonly timers: ReturnType<typeof setTimeout>[] = [];
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  settle: (() => void) | undefined;

  constructor(tools: (handles: HandleTable) => VoiceTools, model: string, now: number) {
    this.tools = tools(this.handles);
    this.spend = new SpendMeter(model);
    this.lastActivity = now;
  }
}

export class VoiceSession {
  readonly #options: VoiceSessionOptions;
  readonly #now: () => number;
  #live: Live | undefined;
  #view: VoiceStateView = { state: "idle", muted: false };
  #published = "";

  constructor(options: VoiceSessionOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /** The current state. */
  view(): VoiceStateView {
    return this.#view;
  }

  /**
   * Whether a session the user started is under way (connecting or live):
   * the page holds the microphone only while this holds (§3).
   */
  active(): boolean {
    return this.#live !== undefined;
  }

  /**
   * Starts a session; resolves once it is `listening` or `unavailable`.
   * One session per installation: a second start while one runs is
   * refused and leaves it alone.
   */
  async start(background?: string): Promise<VoiceStartResult> {
    if (this.#live !== undefined) {
      return { ok: false, code: "voice-session-limit", state: this.#view };
    }
    const live = new Live(this.#options.tools, DEFAULT_REALTIME_MODEL, this.#now());
    if (background) live.notes.push({ text: background });
    this.#live = live;
    this.#observe({ type: "started" });
    let stepAt = this.#now();
    const step = (name: "microphone" | "key" | "socket") => {
      const now = this.#now();
      this.#observe({ type: "step", step: name, ms: now - stepAt });
      stepAt = now;
    };
    this.#set({ state: "connecting", muted: false });
    const settled = new Promise<void>((resolve) => (live.settle = resolve));

    const ask = this.#options.askMicrophone;
    if (ask !== undefined) {
      let granted = false;
      try {
        granted = await ask();
      } catch {
        granted = false;
      }
      if (!granted) {
        this.#fail(live, "microphone-denied");
        return { ok: true, state: this.#view };
      }
    }
    if (this.#live !== live) {
      return { ok: true, state: this.#view };
    }
    step("microphone");
    let key: VoiceKeyResult;
    try {
      key = await this.#options.key();
    } catch {
      key = { ok: false, code: "voice-endpoint-unreachable" };
    }
    if (this.#live !== live) {
      return { ok: true, state: this.#view };
    }
    if (!key.ok) {
      this.#fail(live, key.code);
      return { ok: true, state: this.#view };
    }
    step("key");
    this.#observe({ type: "model", model: key.model });
    live.spend = new SpendMeter(key.model);
    const result = await this.#options.connect(
      { model: key.model, apiKey: key.key },
      {
        event: (value) => this.#onEvent(live, value),
        closed: () => this.#fail(live, "voice-socket-failed"),
      },
    );
    if (this.#live !== live) {
      // Ended while connecting.
      if (result.ok) {
        result.transport.close();
      }
      return { ok: true, state: this.#view };
    }
    if (!result.ok) {
      this.#fail(live, "voice-socket-failed");
      return { ok: true, state: this.#view };
    }
    step("socket");
    live.configuringAt = stepAt;
    live.transport = result.transport;
    const capped = this.#options.spendCapUsd !== undefined;
    this.#send(
      live,
      sessionUpdate({
        instructions: live.tools.instructions(),
        tools: live.tools.definitions(),
        turnDetection: SERVER_VAD,
        voice: key.voice,
        ...(capped ? { maxOutputTokens: CAPPED_MAX_OUTPUT_TOKENS } : {}),
      }),
    );
    live.timers.push(
      setTimeout(() => {
        if (!live.ready) {
          this.#fail(live, "voice-socket-failed");
        }
      }, this.#options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS),
    );
    await settled;
    return { ok: true, state: this.#view };
  }

  /** Ends the session. */
  stop(reason: VoiceEndReason): VoiceStateView {
    const live = this.#live;
    if (live !== undefined) {
      this.#end(live, { state: "idle", muted: false, ended: reason });
    }
    return this.#view;
  }

  mute(muted: boolean): VoiceStateView {
    const live = this.#live;
    if (live !== undefined) {
      live.muted = muted;
      if (live.ready) this.#derive(live);
      // Kept from before the session is ready, so it never opens with a live microphone.
      else this.#set({ ...this.#view, muted });
    }
    return this.#view;
  }

  /**
   * One microphone frame (PCM16 LE mono 24 kHz): sent in every live state
   * unless muted, at most 16 KB and a whole number of samples.
   */
  audio(
    frame: Uint8Array,
    /** When the frame's last sample was captured; the arrival time when the page can't say. */
    capturedAt?: number,
  ): { readonly accepted: boolean } {
    const live = this.#live;
    if (
      live === undefined ||
      !acceptsAudio(this.#view) ||
      frame.byteLength === 0 ||
      frame.byteLength > MAX_AUDIO_FRAME_BYTES ||
      frame.byteLength % 2 !== 0
    ) {
      return { accepted: false };
    }
    const duration = frame.byteLength / AUDIO_BYTES_PER_MS;
    live.inputSpans.push({
      start: live.inputMs,
      end: live.inputMs + duration,
      // The capture time from the page's audio clock, so a delayed frame can't push an onset
      // past the confirmation guard; arrival time is only a fallback.
      at: Math.min(capturedAt ?? this.#now(), this.#now()) - duration,
      late: this.#now() - duration,
    });
    live.inputMs += duration;
    this.#send(live, {
      type: "input_audio_buffer.append",
      audio: bytesToBase64(frame),
    });
    return { accepted: true };
  }

  /**
   * A text input turn (§10: the live-check harness drives a session with
   * no microphone): the text as a user message, then a response. Only
   * while `listening`, so it never talks over a reply or a pending turn;
   * false when refused.
   */
  say(text: string): boolean {
    const live = this.#live;
    if (
      live === undefined ||
      !live.ready ||
      this.#view.state !== "listening" ||
      text.trim() === ""
    ) {
      return false;
    }
    this.#touch(live);
    this.#send(live, {
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text }],
      },
    });
    this.#requestResponse(live, live.lastTurn?.id);
    if (this.#live === live) {
      this.#derive(live);
    }
    return true;
  }

  /**
   * A note from the page to the model (a message didn't go, or its outcome is unknown). It waits
   * for quiet: a note sent while Thomas talks, or before his request is answered, would stop the act
   * he just asked for. Dropped when no session is live.
   */
  note(text: string, delivered?: (sent: boolean) => void): void {
    const live = this.#live;
    if (live?.ready !== true) return delivered?.(false);
    live.notes.push({ text, delivered });
    this.#holdNotes(live);
  }

  /** Sends the waiting notes together once it has been quiet long enough; any activity restarts it. */
  #holdNotes(live: Live): void {
    if (live.notes.length === 0 || live.userSpeaking || this.#view.state !== "listening") {
      clearTimeout(live.noteTimer);
      live.noteTimer = undefined;
      return;
    }
    live.noteTimer ??= setTimeout(() => {
      live.noteTimer = undefined;
      this.#sendNotes(live);
    }, NOTE_QUIET_MS);
  }

  /** Thomas's latest turn now, in this live session, and whether a note or text has followed it. */
  currentTurn(): UserTurn | undefined {
    return this.turns().at(-1);
  }

  /** All his turns in this live session, oldest first, as `currentTurn` gives the latest. */
  turns(): readonly UserTurn[] {
    const live = this.#live;
    if (live === undefined) return [];
    return live.turns.map((turn) => ({
      id: turn.id,
      notedSince: turn.notedSince,
      ...(turn.readSince ? { readSince: true as const } : {}),
      ...(live.ignored.has(turn.id) ? { ignored: true as const } : {}),
      ...(turn.open === undefined ? {} : { open: openOver(live, turn) }),
    }));
  }

  /**
   * Thomas's latest speech turn, waiting up to `waitMs` for its transcription, which can finish
   * after the model has already answered it. Undefined when it wasn't heard.
   */
  async latestUserTurn(waitMs = 2_000): Promise<
    | {
        readonly id: string;
        /** So close to the assistant's audio, and so like its words, that it may be its echo. */
        readonly overAssistant: boolean;
        /** A system note has gone to the model since it began. */
        readonly notedSince: boolean;
      }
    | undefined
  > {
    const live = this.#live;
    const turn = live?.lastTurn;
    if (turn === undefined) return undefined;
    if (turn.text === undefined) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        turn.settled,
        new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs))),
      ]);
      clearTimeout(timer);
    }
    if (turn.text === undefined || turn.text === "" || live?.ignored.has(turn.id) !== false)
      return undefined;
    const said = normalizeSpoken(turn.text);
    // Read now, not as the turn began: a transcript can arrive after its audio.
    const { spoken, complete, asked } = this.#spokenBefore(live, turn);
    const overAssistant =
      turn.overAssistant &&
      (turn.onset === undefined ||
        // A garbled echo can be a "yes" that voice never said, and a "yes" over something that
        // asked nothing answers nothing: ask again rather than act on it.
        (turn.over && !asked && onlyPlainAnswer(said)) ||
        (turn.over && turn.selfHeard && plainAnswerInEcho(said, spoken)) ||
        soundsLikeEcho(said, spoken, {
          during: turn.during,
          complete: complete && !turn.early,
        }));
    return {
      id: turn.id,
      overAssistant,
      notedSince: turn.notedSince,
    };
  }

  /** What voice was saying as a turn began, or had just said, and whether that is all of it. */
  #spokenBefore(
    live: Live,
    turn: Turn,
  ): { readonly spoken: string; readonly complete: boolean; readonly asked: boolean } {
    const sources = turn.echoOf.map((item) => live.captions.get(`assistant:${item}`));
    const text = sources.map((source) => source?.text ?? "").join(" ");
    const complete = sources.length > 0 && sources.every((source) => source?.final === true);
    return { spoken: normalizeSpoken(text), complete, asked: text.includes("?") };
  }

  /**
   * Whether a turn gets an answer, once its words are in: `text`, or undefined when its transcript
   * failed or is overdue. Decided once.
   */
  #decide(live: Live, turn: Turn | undefined, text: string | undefined): void {
    if (turn === undefined || !live.held.delete(turn.id)) return;
    clearTimeout(turn.timer);
    const said = text === undefined ? undefined : normalizeSpoken(text);
    const { spoken, complete, asked } = this.#spokenBefore(live, turn);
    turn.early = turn.over && !complete;
    let verdict: ReturnType<typeof wordsOverVoice> | "leave";
    if (said === undefined) verdict = turn.over && turn.short ? "drop" : "answer";
    else if (said === "") verdict = "drop";
    else if (onlyFillers(said)) verdict = "leave";
    else if (!turn.over) verdict = "answer";
    else {
      verdict = wordsOverVoice(
        said,
        spoken,
        turn.selfHeard ? { asked: asked || !complete } : undefined,
      );
    }
    if (verdict === "drop" || verdict === "leave") {
      const dropped = verdict === "drop";
      live.ignored.set(turn.id, { dropped });
      // Left in the conversation, the model would answer it with whatever comes next. "Um" stays,
      // as the start of what he says next.
      if (dropped) this.#send(live, { type: "conversation.item.delete", item_id: turn.id });
      live.turnEndedAt = undefined;
      this.#observe({ type: "ignored" });
      turn.settle();
      return;
    }
    if (verdict === "cut") this.#bargeIn(live);
    live.owed = true;
    live.greet = false;
  }

  #turnHeard(live: Live, itemId: string, text: string): void {
    const turn = live.lastTurn;
    if (turn?.id !== itemId) return;
    turn.text = text;
    turn.settle();
  }

  /** The page's played position for one audio item (§3). */
  played(report: VoicePlayed): void {
    const live = this.#live;
    const item =
      live === undefined
        ? undefined
        : [...live.outputs.values()].find((entry) => entry.id === report.id);
    if (live === undefined || item === undefined || item.finished) {
      return;
    }
    const received = item.receivedBytes / AUDIO_BYTES_PER_MS;
    if (report.ms > item.playedMs) {
      item.playedMs = Math.min(report.ms, received);
      this.#touch(live);
    }
    item.drained = report.drained;
    this.#finishIfPlayed(item);
    this.#derive(live);
  }

  #onEvent(live: Live, value: unknown): void {
    if (this.#live !== live) {
      return;
    }
    const decoded = decodeServerEvent(value);
    if (!decoded.ok) {
      if (decoded.type === "input_audio_buffer.cleared") {
        // Clear's effect on the session offset is not documented. Refuse
        // confirmation for this connection rather than invent a new origin.
        live.inputOriginKnown = false;
      }
      return;
    }
    const event = decoded.event;
    switch (event.type) {
      case "session.updated":
        if (!live.ready) {
          this.#ready(live);
        }
        return;
      case "error":
        // Before ready, the configuration was refused. After, an error
        // doesn't end the session, but it can answer what was awaited.
        if (!live.ready) {
          this.#fail(live, "voice-socket-failed");
          return;
        }
        this.#serverError(live, event.error.code ?? undefined, event.error.event_id ?? undefined);
        break;
      case "input_audio_buffer.speech_started": {
        this.#touch(live);
        const settled = Promise.withResolvers<void>();
        const onset = this.#inputOnset(live, event.audio_start_ms ?? undefined, "at");
        const playing = [...live.outputs.values()]
          .filter((item) => !item.finished)
          .map((item) => item.itemId);
        const overAssistant =
          playing.length > 0 ||
          onset === undefined ||
          (live.assistantEndAt !== undefined &&
            onset < live.assistantEndAt + ASSISTANT_ECHO_GUARD_MS);
        // When the sound itself began, against the end of voice's; the report can come after it.
        const sinceVoice =
          onset === undefined || live.assistantEndAt === undefined
            ? Infinity
            : onset + SERVER_VAD.prefix_padding_ms - live.assistantEndAt;
        const over = playing.length > 0 || sinceVoice < VOICE_TAIL_MS;
        const turn: Turn = {
          id: event.item_id,
          ...(onset === undefined ? {} : { onset }),
          ...(onset !== undefined &&
            this.#now() - onset <= SCREEN_NOTE_MS &&
            this.#options.openThread && { open: this.#options.openThread() }),
          ...(live.lastTurn?.replied === false && { joins: live.lastTurn }),
          replied: false,
          echoOf:
            playing.length > 0 ? playing : live.lastPlayed === undefined ? [] : [live.lastPlayed],
          during: playing.length > 0 || onset === undefined || sinceVoice < 0,
          over,
          selfHeard: this.#options.cutOnSound?.() === false,
          short: true,
          stopped: false,
          early: false,
          overAssistant,
          // He may have begun before a note went out, and the server says so only afterwards.
          notedSince: live.notedAt !== undefined && (onset === undefined || onset <= live.notedAt),
          readSince: live.readAt !== undefined && (onset === undefined || onset <= live.readAt),
          settled: settled.promise,
          settle: settled.resolve,
        };
        // One whose stop never came would hold back every later answer.
        for (const earlier of live.held.values()) {
          if (!earlier.stopped) this.#awaitWords(live, earlier);
        }
        live.lastTurn = turn;
        live.turns.push(turn);
        live.held.set(turn.id, turn);
        this.#observe({ type: "turn", overAssistant });
        live.turnEndedAt = undefined;
        live.userSpeaking = true;
        if (over) {
          turn.timer = setTimeout(
            () => this.#longSound(live, turn),
            CUT_SOUND_MS + SERVER_VAD.silence_duration_ms,
          );
        } else {
          // A reply he hasn't heard yet would start over his words. If this proves to be a sound,
          // it is asked for again.
          const unheard = live.create ?? [...live.responses.values()].find((track) => !track.done);
          if (unheard !== undefined) {
            this.#bargeIn(live);
            if (unheard.kind === "greeting") live.greet = true;
            else live.owed = true;
          }
        }
        break;
      }
      case "input_audio_buffer.speech_stopped": {
        this.#touch(live);
        live.userSpeaking = false;
        const turn = live.held.get(event.item_id);
        if (turn === undefined) break;
        if (!turn.over) {
          live.turnEndedAt = this.#now();
          live.toolsSinceTurn = 0;
        }
        this.#awaitWords(live, turn);
        break;
      }
      case "response.created": {
        const id = event.response.id ?? undefined;
        const { create } = live;
        live.create = undefined;
        if (create?.cancelled === true) {
          this.#send(live, {
            type: "response.cancel",
            ...(id === undefined ? {} : { response_id: id }),
          });
        }
        if (id === undefined) break;
        if (!live.responseTurns.has(id))
          live.responseTurns.set(id, live.unattributed ? undefined : create?.turn);
        const track = this.#response(live, id);
        track.kind = create?.kind;
        if (create?.cancelled === true) {
          track.done = true;
          track.continued = true;
        }
        break;
      }
      case "conversation.item.input_audio_transcription.delta":
        this.#touch(live);
        // Over voice, words may prove to be its own.
        if (live.held.get(event.item_id)?.over !== true && !live.ignored.has(event.item_id))
          this.#caption(live, event.item_id, "user", event.delta, false, true);
        return;
      case "conversation.item.input_audio_transcription.completed":
        this.#touch(live);
        live.spend.addTranscription(event.usage ?? undefined);
        this.#decide(live, live.held.get(event.item_id), event.transcript);
        if (
          normalizeSpoken(event.transcript) !== "" &&
          live.ignored.get(event.item_id)?.dropped !== true
        )
          this.#caption(live, event.item_id, "user", event.transcript, true);
        this.#turnHeard(live, event.item_id, event.transcript);
        break;
      case "conversation.item.input_audio_transcription.failed":
        if (typeof event.item_id === "string") {
          this.#decide(live, live.held.get(event.item_id), undefined);
          this.#turnHeard(live, event.item_id, "");
        }
        break;
      case "response.output_audio.delta":
        this.#response(live, event.response_id);
        this.#audioDelta(live, event);
        break;
      case "response.output_audio.done": {
        this.#response(live, event.response_id);
        const item = live.outputs.get(event.item_id);
        if (item !== undefined) {
          item.audioDone = true;
          this.#finishIfPlayed(item);
        }
        break;
      }
      case "response.output_audio_transcript.delta":
        this.#response(live, event.response_id);
        this.#caption(live, event.item_id, "assistant", event.delta, false, true);
        return;
      case "response.output_audio_transcript.done":
        this.#response(live, event.response_id);
        this.#caption(live, event.item_id, "assistant", event.transcript, true);
        break;
      case "response.function_call_arguments.done":
        this.#functionCall(live, event);
        break;
      case "response.done":
        this.#responseDone(live, event);
        if (this.#live !== live) {
          return;
        }
        break;
      default:
        return;
    }
    this.#derive(live);
  }

  /** A turn's sound is over: its words decide, or their absence once they are overdue. */
  #awaitWords(live: Live, turn: Turn): void {
    clearTimeout(turn.timer);
    turn.stopped = true;
    turn.timer = setTimeout(() => {
      this.#decide(live, turn, undefined);
      this.#derive(live);
    }, TRANSCRIPT_WAIT_MS);
  }

  /** Sound over voice has gone on too long to be a stray one. */
  #longSound(live: Live, turn: Turn): void {
    // Muted, it can't be known whether it went on.
    if (this.#live !== live || live.muted) return;
    turn.short = false;
    if (turn.selfHeard) return;
    this.#bargeIn(live);
    this.#derive(live);
  }

  /** Map the reported padded offset without adding prefix padding or using event arrival. */
  #inputOnset(live: Live, offset: number | undefined, clock: "at" | "late"): number | undefined {
    if (!live.inputOriginKnown || offset === undefined || !Number.isFinite(offset) || offset < 0) {
      return undefined;
    }
    const span = live.inputSpans.find((entry) => offset >= entry.start && offset < entry.end);
    return span === undefined ? undefined : span[clock] + offset - span.start;
  }

  /** Notes from the core to the model (§8), then one response to them. */
  #sendNotes(live: Live): void {
    if (this.#live !== live) {
      return;
    }
    this.#appendNotes(live);
    this.#requestResponse(live, live.lastTurn?.id);
    this.#derive(live);
  }

  #appendNotes(live: Live): void {
    // The model may act on what a note says; only a new turn of Thomas's can prompt an act again.
    for (const turn of live.turns) turn.notedSince = true;
    live.notedAt = this.#now();
    // What follows answers the notes, so it isn't a slow reply to an earlier turn.
    live.turnEndedAt = undefined;
    for (const { text, delivered } of live.notes.splice(0)) {
      this.#send(live, {
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "system",
          content: [{ type: "input_text", text }],
        },
      });
      delivered?.(this.#live === live);
    }
  }

  #ready(live: Live): void {
    live.ready = true;
    live.startedAt = this.#now();
    this.#observe({
      type: "step",
      step: "configure",
      ms: live.startedAt - live.configuringAt,
    });
    live.lastActivity = live.startedAt;
    live.timers.push(
      setTimeout(
        () => this.#end(live, { state: "idle", muted: false, ended: "time-limit" }),
        this.#options.limitMs ?? SESSION_LIMIT_MS,
      ),
    );
    this.#armIdle(live, this.#options.idleMs ?? IDLE_END_MS);
    // A switch carries no user turn. The tool-free greeting is the only response.
    if (live.notes.length) this.#appendNotes(live);
    live.greet = true;
    this.#derive(live);
    live.settle?.();
  }

  /** The response an event belongs to, tracked from its first event. */
  #response(live: Live, id: string): ResponseTrack {
    let track = live.responses.get(id);
    if (track === undefined) {
      track = {
        id,
        done: false,
        pending: 0,
        calls: 0,
        continued: false,
        completed: false,
      };
      live.responses.set(id, track);
    }
    this.#touch(live);
    return track;
  }

  #audioDelta(
    live: Live,
    event: Extract<ServerEvent, { type: "response.output_audio.delta" }>,
  ): void {
    const bytes = base64ToBytes(event.delta);
    if (bytes.byteLength === 0) {
      return;
    }
    let item = live.outputs.get(event.item_id);
    if (item === undefined) {
      // Cancelled before it was heard; this was already on its way.
      if (live.responses.get(event.response_id)?.done === true) return;
      live.outputSeq += 1;
      item = {
        id: `a${live.outputSeq}`,
        itemId: event.item_id,
        responseId: event.response_id,
        contentIndex: event.content_index ?? 0,
        receivedBytes: 0,
        playedMs: 0,
        audioDone: false,
        drained: false,
        finished: false,
      };
      live.outputs.set(event.item_id, item);
      this.#replied(live, event.response_id);
    }
    if (item.finished) {
      // Audio still arriving for an item flushed by a barge-in.
      return;
    }
    if (live.turnEndedAt !== undefined && live.responses.get(event.response_id)?.done !== true) {
      this.#observe({
        type: "reply",
        ms: this.#now() - live.turnEndedAt,
        afterTool: live.toolsSinceTurn > 0,
      });
      live.turnEndedAt = undefined;
    }
    // A previous drain covers only bytes received before that report.
    item.drained = false;
    item.receivedBytes += bytes.byteLength;
    for (let at = 0; at < bytes.byteLength; at += MAX_OUTPUT_FRAME_BYTES) {
      this.#options.sink.output({
        id: item.id,
        audio: new Uint8Array(bytes.subarray(at, at + MAX_OUTPUT_FRAME_BYTES)),
      });
    }
  }

  #finishIfPlayed(item: OutputItem): void {
    if (!item.audioDone || item.finished) {
      return;
    }
    const received = item.receivedBytes / AUDIO_BYTES_PER_MS;
    if (
      this.#options.playback === "none" ||
      (item.drained && item.playedMs + PLAYED_TOLERANCE_MS >= received)
    ) {
      item.finished = true;
      if (this.#live !== undefined) {
        this.#live.assistantEndAt = this.#now();
        this.#live.lastPlayed = item.itemId;
      }
    }
  }

  /**
   * Barge-in: flush playback, cancel a response still being built, and truncate each unfinished
   * audio item at what played (clamped to what arrived; the API refuses a point past it), so the
   * model's context matches what was heard.
   */
  #bargeIn(live: Live): void {
    const playing = [...live.outputs.values()].filter((item) => !item.finished);
    const building = [...live.responses.values()].filter((track) => !track.done);
    if (live.create !== undefined) live.create.cancelled = true;
    if (building.length > 0) {
      this.#send(live, { type: "response.cancel" });
      // Cancelled, with or without audio yet: the reply is over, and a
      // call it made isn't followed by another response. Its
      // `response.done` still arrives and is counted.
      for (const track of building) {
        track.done = true;
        track.continued = true;
      }
    }
    if (playing.length === 0) {
      return;
    }
    this.#options.sink.flush("barge-in");
    // The flush lands asynchronously and audio already queued still plays: count the assistant
    // as audible a little longer, so its echo can't pass for Thomas.
    live.assistantEndAt = this.#now() + FLUSH_MARGIN_MS;
    for (const item of playing) {
      const received = Math.floor(item.receivedBytes / AUDIO_BYTES_PER_MS);
      const end = Math.max(0, Math.min(Math.floor(item.playedMs), received));
      if (end < received || !item.audioDone) {
        this.#send(live, {
          type: "conversation.item.truncate",
          item_id: item.itemId,
          content_index: item.contentIndex,
          audio_end_ms: end,
        });
      }
      item.finished = true;
      live.lastPlayed = item.itemId;
    }
  }

  #caption(
    live: Live,
    itemId: string,
    role: "user" | "assistant",
    text: string,
    final: boolean,
    delta = false,
  ): void {
    const key = `${role}:${itemId}`;
    let caption = live.captions.get(key);
    if (caption === undefined) {
      live.captionSeq += 1;
      caption = { id: `c${live.captionSeq}`, text: "", final: false };
      live.captions.set(key, caption);
    }
    // Retain the redactor's bounded lookahead so a credential crossing the
    // display limit is masked before clipping. No unbounded transcript.
    caption.text = (delta ? caption.text + text : text).slice(0, 8000);
    caption.final ||= final;
    if (live.captions.size > 12) live.captions.delete(live.captions.keys().next().value!);
    this.#options.sink.caption({
      id: caption.id,
      role,
      text: redact(caption.text, 4000),
      final,
    });
  }

  /** Voice has answered a response's turn and those before it, by words or by silence. */
  #replied(live: Live, responseId: string): void {
    const to = live.responseTurns.get(responseId);
    const at = live.turns.findIndex((turn) => turn.id === to);
    for (const turn of live.turns.slice(0, at + 1)) turn.replied = true;
  }

  /** A function call (§4): answered by the core's tools, then the model continues. */
  #functionCall(
    live: Live,
    event: Extract<ServerEvent, { type: "response.function_call_arguments.done" }>,
  ): void {
    const track = this.#response(live, event.response_id);
    track.pending += 1;
    // Alone, silence is the whole answer; beside another call, that one still gets its follow-up.
    if (event.name !== STAY_SILENT) track.calls += 1;
    else this.#replied(live, event.response_id);
    live.pendingCalls += 1;
    let step: string | undefined;
    try {
      step = live.tools.step?.(event.name, event.arguments);
    } catch {
      step = undefined;
    }
    live.tool = step ?? toolStep(event.name);
    const calledAt = this.#now();
    const turn = live.responseTurns.get(event.response_id);
    const done = (result: unknown) => this.#callDone(live, track, event, result, calledAt, turn);
    void live.tools.call(event.name, event.arguments, { turn }).then(
      (result) => done(result),
      () => done({ error: "tool-failed" }),
    );
  }

  #callDone(
    live: Live,
    track: ResponseTrack,
    event: Extract<ServerEvent, { type: "response.function_call_arguments.done" }>,
    result: unknown,
    calledAt: number,
    turn: string | undefined,
  ): void {
    if (this.#live !== live) {
      return;
    }
    const { name, call_id: callId } = event;
    live.toolsSinceTurn += 1;
    // The model writes the name, so only an offered tool's is kept.
    const known = live.tools.definitions().some((tool) => tool.name === name);
    this.#observe({
      type: "tool",
      name: known ? name : "unknown",
      ms: this.#now() - calledAt,
      code: errorCode(result),
    });
    // Interrupted calls still owe the server an output, but must not move the new turn's view.
    // A response with no known turn may answer the newest one, so its result still shows.
    if (turn === undefined || turn === live.lastTurn?.id) {
      const display = toolPresentation(name, result, live.handles);
      const selectedKey = display.selectedKey;
      if (selectedKey !== undefined) {
        live.selectedKey = selectedKey;
        live.selectionVersion += 1;
      }
      if (name === "get_activity" || name === "get_attention") live.coverage = display.coverage;
    }
    this.#touch(live);
    if (live.tools.carriesThreadText?.(name, result) === true) {
      live.readAt = this.#now();
      for (const turn of live.turns) turn.readSince = true;
    }
    this.#send(live, {
      type: "conversation.item.create",
      item: {
        type: "function_call_output",
        call_id: callId,
        output: JSON.stringify(result),
      },
    });
    track.pending -= 1;
    live.pendingCalls -= 1;
    if (live.pendingCalls === 0) {
      live.tool = undefined;
    }
    this.#continue(live, track);
    if (this.#live === live) {
      this.#derive(live);
    }
  }

  #responseDone(live: Live, event: Extract<ServerEvent, { type: "response.done" }>): void {
    // With no ID, the response can't be told apart: every open one ends.
    const id = event.response.id;
    const tracks =
      id === undefined || id === null
        ? [...live.responses.values()].filter((track) => !track.done)
        : [this.#response(live, id)];
    // Without an ID it may be the one that was asked for, or another: nothing waits for it, and what
    // starts from here on can't be told apart, so it can't act.
    if ((id === undefined || id === null) && live.create !== undefined) {
      live.create = undefined;
      live.unattributed = true;
    }
    live.refused = false;
    for (const track of tracks) {
      // Cancelled by a barge-in stays not completed, whatever arrives.
      track.completed = event.response.status === "completed" && !track.done;
      track.done = true;
      // Only a completed response is continued after its calls.
      if (event.response.status !== "completed") {
        track.continued = true;
      }
    }
    this.#touch(live);
    live.spend.addResponse(event.response.usage ?? undefined);
    this.#observe({ type: "usage", usage: event.response.usage ?? undefined });
    // A capped session stops once the next response could pass the cap.
    if (this.#capReached(live)) {
      this.#end(live, { state: "idle", muted: false, ended: "spend-cap" });
      return;
    }
    for (const track of tracks) {
      this.#continue(live, track);
    }
  }

  /** After a response's calls are all answered: ask for the next response. */
  #continue(live: Live, track: ResponseTrack): void {
    if (!track.done || track.pending > 0 || track.calls === 0 || track.continued) {
      return;
    }
    track.continued = true;
    // Never the latest turn: Thomas may have said "wait, no" while the call ran.
    this.#requestResponse(live, live.responseTurns.get(track.id));
  }

  /**
   * A response is wanted to continue after tools or to a note; `#proceed` asks for it. `asked` is the
   * turn of his it answers, which decides whether it may act.
   */
  #requestResponse(live: Live, asked: string | undefined): void {
    // One response answers all that waits, so it acts only for a turn they share.
    live.deferredTurn = !live.deferred || live.deferredTurn === asked ? asked : undefined;
    live.deferred = true;
  }

  /**
   * Asks for the next response once nothing stands in its way, one at a time: the server refuses a
   * second, and Thomas's words decide first. An answer to him also waits for voice to finish what it
   * is saying, and sees every tool result sent, so it replaces a waiting continuation.
   */
  #proceed(live: Live): void {
    if (
      (!live.owed && !live.deferred && !live.greet) ||
      live.userSpeaking ||
      live.held.size > 0 ||
      live.create !== undefined ||
      live.refused ||
      [...live.responses.values()].some((track) => !track.done) ||
      (live.owed && [...live.outputs.values()].some((item) => !item.finished))
    ) {
      return;
    }
    if (this.#capReached(live)) {
      this.#end(live, { state: "idle", muted: false, ended: "spend-cap" });
      return;
    }
    const kind = live.owed ? "answer" : live.deferred ? "continuation" : "greeting";
    if (kind === "answer" && live.turnEndedAt === undefined) {
      live.turnEndedAt = this.#now();
      live.toolsSinceTurn = 0;
    }
    live.createSeq += 1;
    live.create = {
      eventId: `voice_create_${live.createSeq}`,
      // His latest turn, even a dropped one, which can't act: never an earlier one instead. The
      // greeting has none.
      turn:
        kind === "answer"
          ? live.lastTurn?.id
          : kind === "continuation"
            ? live.deferredTurn
            : undefined,
      kind,
      cancelled: false,
    };
    live.owed = false;
    live.deferred = false;
    live.greet = false;
    this.#send(live, {
      type: "response.create",
      event_id: live.create.eventId,
      ...(kind === "greeting"
        ? { response: { instructions: greeting(live.tools.about), tool_choice: "none" } }
        : {}),
    });
  }

  /**
   * A server error after ready. Only one about the core's own create matters, and it carries that
   * create's ID: refused because a response is still active, it is asked again when that one ends.
   */
  #serverError(live: Live, code: string | undefined, eventId: string | undefined): void {
    const { create } = live;
    if (create === undefined) return;
    if (eventId !== create.eventId && !(code === ACTIVE_RESPONSE && eventId === undefined)) return;
    live.create = undefined;
    if (code !== ACTIVE_RESPONSE) return;
    live.refused = true;
    // That end may have come already.
    live.timers.push(
      setTimeout(() => {
        if (!live.refused) return;
        live.refused = false;
        this.#derive(live);
      }, REFUSED_RETRY_MS),
    );
    if (create.cancelled) return;
    if (create.kind === "answer") live.owed = true;
    else if (create.kind === "greeting") live.greet = true;
    else this.#requestResponse(live, create.turn);
  }

  #capReached(live: Live): boolean {
    const cap = this.#options.spendCapUsd;
    return cap !== undefined && live.spend.wouldPass(cap, CAPPED_MAX_OUTPUT_TOKENS);
  }

  /** Asks for what is due, then shows what is under way: playing, building, or neither. */
  #derive(live: Live): void {
    if (this.#live !== live || !live.ready) {
      return;
    }
    this.#proceed(live);
    if (this.#live !== live) return;
    const speaking = [...live.outputs.values()].some((item) => !item.finished);
    const building =
      live.pendingCalls > 0 ||
      live.create !== undefined ||
      (!live.userSpeaking && (live.owed || live.held.size > 0)) ||
      [...live.responses.values()].some((track) => !track.done);
    const state: VoiceStateName = speaking ? "speaking" : building ? "thinking" : "listening";
    const selectedKey = live.selectedKey;
    this.#set({
      state,
      muted: live.muted,
      ...(live.tool === undefined ? {} : { tool: live.tool }),
      ...(live.startedAt === undefined
        ? {}
        : { startedAt: new Date(live.startedAt).toISOString() }),
      spentUsd: live.spend.usd,
      ...(selectedKey === undefined
        ? {}
        : { selectedKey, selectionVersion: live.selectionVersion }),
      ...(live.coverage === undefined ? {} : { coverage: live.coverage }),
    });
    this.#holdNotes(live);
  }

  #set(view: VoiceStateView): void {
    this.#view = view;
    const text = JSON.stringify(view);
    if (text !== this.#published) {
      this.#published = text;
      this.#options.sink.state(view);
    }
  }

  #touch(live: Live): void {
    live.lastActivity = this.#now();
  }

  /** Busy work holds the idle end off (§1): a tool, a skill run, a reply. */
  #busy(live: Live): boolean {
    return (
      live.pendingCalls > 0 ||
      live.notes.length > 0 ||
      live.tools.running() ||
      [...live.responses.values()].some((track) => !track.done) ||
      [...live.outputs.values()].some((item) => !item.finished)
    );
  }

  #armIdle(live: Live, delay: number): void {
    const idleMs = this.#options.idleMs ?? IDLE_END_MS;
    live.idleTimer = setTimeout(() => {
      if (this.#live !== live) {
        return;
      }
      if (this.#busy(live)) {
        this.#touch(live);
        this.#armIdle(live, idleMs);
        return;
      }
      const quiet = this.#now() - live.lastActivity;
      if (quiet >= idleMs) {
        this.#end(live, { state: "idle", muted: false, ended: "idle" });
      } else {
        this.#armIdle(live, idleMs - quiet);
      }
    }, delay);
  }

  /** Measuring never affects the session. */
  #observe(event: VoiceMeasureEvent): void {
    try {
      this.#options.observe?.(event);
    } catch {
      return;
    }
  }

  #send(live: Live, event: ClientEvent): void {
    live.transport?.send(event);
  }

  #fail(live: Live, code: VoiceUnavailableCode): void {
    if (this.#live === live) {
      this.#end(live, { state: "unavailable", muted: false, code });
    }
  }

  /**
   * Ends the session: closes the socket, cancels a skill run, drops the
   * page's queued audio and every handle, caption and item.
   */
  #end(live: Live, view: VoiceStateView): void {
    if (this.#live !== live) {
      return;
    }
    this.#live = undefined;
    for (const timer of live.timers) {
      clearTimeout(timer);
    }
    clearTimeout(live.idleTimer);
    clearTimeout(live.noteTimer);
    for (const note of live.notes) note.delivered?.(false);
    for (const turn of live.held.values()) clearTimeout(turn.timer);
    live.transport?.close();
    live.transport = undefined;
    live.tools.cancel();
    live.tools.gate?.end();
    live.outputs.clear();
    live.captions.clear();
    live.responses.clear();
    this.#options.sink.flush("end");
    this.#set({
      ...view,
      ...(live.ready ? { spentUsd: live.spend.usd } : {}),
    });
    this.#observe({
      type: "ended",
      reason: view.ended ?? view.code ?? "unknown",
      seconds: live.startedAt === undefined ? 0 : (this.#now() - live.startedAt) / 1000,
      usd: live.spend.usd,
      microphoneMs: live.inputMs,
    });
    live.settle?.();
  }
}

function errorCode(result: unknown): string | undefined {
  if (typeof result !== "object" || result === null || !("error" in result)) return undefined;
  return typeof result.error === "string" ? result.error : "other";
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.byteLength; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return new Uint8Array(0);
  }
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}
