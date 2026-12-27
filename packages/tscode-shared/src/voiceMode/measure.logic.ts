// oxlint-disable effecttsgo/global-date -- voice runs outside Effect; tests pass its clock and fake its timers
// Custom (tkstang/voice): what a voice session measures about itself. See
// fork/features/voice-internals.md.
import { REALTIME_MODELS, type RealtimeModel, type ResponseUsage } from "./realtime.logic.ts";

/**
 * Numbers and closed codes only, by construction: no event carries words, titles, arguments,
 * results, IDs or keys, so nothing said or read can reach the stored record.
 */
export type VoiceMeasureEvent =
  | { readonly type: "started" }
  | { readonly type: "step"; readonly step: StartStep; readonly ms: number }
  | { readonly type: "model"; readonly model: string }
  | { readonly type: "turn"; readonly overAssistant: boolean }
  /** A turn left unanswered: no words, only "um", or a stray sound or echo over voice. */
  | { readonly type: "ignored" }
  /** From the server saying a turn ended to its first reply audio arriving. */
  | { readonly type: "reply"; readonly ms: number; readonly afterTool: boolean }
  /** `code`: the closed error code a tool returned, when it did. */
  | {
      readonly type: "tool";
      readonly name: string;
      readonly ms: number;
      readonly code?: string | undefined;
    }
  | { readonly type: "usage"; readonly usage: ResponseUsage | undefined }
  | {
      readonly type: "ended";
      readonly reason: string;
      readonly seconds: number;
      readonly usd: number;
      readonly microphoneMs: number;
    };

export type StartStep = "microphone" | "key" | "socket" | "configure";

export interface MeasureStats {
  readonly count: number;
  readonly medianMs: number;
  readonly p90Ms: number;
  readonly maxMs: number;
}

export interface SessionMeasures {
  readonly v: 1;
  readonly startedAt: string;
  readonly model?: RealtimeModel | "unknown";
  readonly ended: string;
  readonly seconds: number;
  readonly startMs: Partial<Record<StartStep, number>>;
  readonly turns: number;
  /** Turns that couldn't act, because they began over (or just after) the assistant. */
  readonly turnsOverAssistant: number;
  /** Turns left unanswered: sounds, "um", echo. Missing before 2026-12-27. */
  readonly turnsIgnored?: number;
  readonly replyMs: { readonly direct?: MeasureStats; readonly afterTool?: MeasureStats };
  readonly tools: Readonly<
    Record<string, MeasureStats & { readonly errors?: Readonly<Record<string, number>> }>
  >;
  readonly responses: number;
  readonly tokens: {
    readonly audioIn: number;
    readonly audioInCached: number;
    readonly textIn: number;
    readonly textInCached: number;
    readonly audioOut: number;
    readonly textOut: number;
  };
  readonly usd: number;
  /** Microphone audio sent, silence included. */
  readonly microphoneSeconds: number;
}

/** Error codes are closed words; anything else is counted without being kept. */
const CODE = /^[A-Za-z][A-Za-z0-9-]{0,63}$/u;

function stats(samples: readonly number[]): MeasureStats | undefined {
  if (samples.length === 0) return undefined;
  const sorted = [...samples].sort((a, b) => a - b);
  // Nearest rank, so every figure is one that happened.
  const rank = (share: number) => Math.round(sorted[Math.ceil(share * sorted.length) - 1] ?? 0);
  return { count: sorted.length, medianMs: rank(0.5), p90Ms: rank(0.9), maxMs: rank(1) };
}

interface ToolSamples {
  readonly samples: number[];
  readonly errors: Map<string, number>;
}

const EMPTY_TOKENS = {
  audioIn: 0,
  audioInCached: 0,
  textIn: 0,
  textInCached: 0,
  audioOut: 0,
  textOut: 0,
};

/** Gathers one session at a time; `started` begins the next. */
export class SessionMeasure {
  readonly #now: () => number;
  #startedAt = 0;
  #model: RealtimeModel | "unknown" | undefined;
  #startMs: Partial<Record<StartStep, number>> = {};
  #turns = 0;
  #overAssistant = 0;
  #ignored = 0;
  #direct: number[] = [];
  #afterTool: number[] = [];
  #tools = new Map<string, ToolSamples>();
  #responses = 0;
  #tokens = { ...EMPTY_TOKENS };

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** The finished session's record, on `ended` only. */
  observe(event: VoiceMeasureEvent): SessionMeasures | undefined {
    switch (event.type) {
      case "started":
        this.#startedAt = this.#now();
        this.#model = undefined;
        this.#startMs = {};
        this.#turns = 0;
        this.#overAssistant = 0;
        this.#ignored = 0;
        this.#direct = [];
        this.#afterTool = [];
        this.#tools = new Map();
        this.#responses = 0;
        this.#tokens = { ...EMPTY_TOKENS };
        return undefined;
      case "step":
        this.#startMs[event.step] = Math.round(event.ms);
        return undefined;
      case "model":
        // The key endpoint names it, so only a model voice knows is kept.
        this.#model = REALTIME_MODELS.find((model) => model === event.model) ?? "unknown";
        return undefined;
      case "turn":
        this.#turns += 1;
        if (event.overAssistant) this.#overAssistant += 1;
        return undefined;
      case "ignored":
        this.#ignored += 1;
        return undefined;
      case "reply":
        (event.afterTool ? this.#afterTool : this.#direct).push(event.ms);
        return undefined;
      case "tool": {
        const tool: ToolSamples = this.#tools.get(event.name) ?? {
          samples: [],
          errors: new Map(),
        };
        this.#tools.set(event.name, tool);
        tool.samples.push(event.ms);
        if (event.code !== undefined) {
          const code = CODE.test(event.code) ? event.code : "other";
          tool.errors.set(code, (tool.errors.get(code) ?? 0) + 1);
        }
        return undefined;
      }
      case "usage":
        this.#responses += 1;
        this.#count(event.usage);
        return undefined;
      case "ended":
        return this.#record(event);
    }
  }

  #count(usage: ResponseUsage | undefined): void {
    const input = usage?.input_token_details;
    const cached = input?.cached_tokens_details;
    const output = usage?.output_token_details;
    this.#tokens.audioIn += input?.audio_tokens ?? 0;
    this.#tokens.audioInCached += cached?.audio_tokens ?? 0;
    this.#tokens.textIn += input?.text_tokens ?? 0;
    this.#tokens.textInCached += cached?.text_tokens ?? 0;
    this.#tokens.audioOut += output?.audio_tokens ?? 0;
    this.#tokens.textOut += output?.text_tokens ?? 0;
  }

  #record(event: Extract<VoiceMeasureEvent, { type: "ended" }>): SessionMeasures {
    const direct = stats(this.#direct);
    const afterTool = stats(this.#afterTool);
    return {
      v: 1,
      startedAt: new Date(this.#startedAt).toISOString(),
      ...(this.#model === undefined ? {} : { model: this.#model }),
      ended: event.reason,
      seconds: Math.round(event.seconds),
      startMs: this.#startMs,
      turns: this.#turns,
      turnsOverAssistant: this.#overAssistant,
      turnsIgnored: this.#ignored,
      replyMs: {
        ...(direct === undefined ? {} : { direct }),
        ...(afterTool === undefined ? {} : { afterTool }),
      },
      tools: Object.fromEntries(
        [...this.#tools].flatMap(([name, tool]) => {
          const times = stats(tool.samples);
          if (times === undefined) return [];
          const errors = tool.errors.size === 0 ? {} : { errors: Object.fromEntries(tool.errors) };
          return [[name, { ...times, ...errors }]];
        }),
      ),
      responses: this.#responses,
      tokens: this.#tokens,
      usd: Math.round(event.usd * 10_000) / 10_000,
      microphoneSeconds: Math.round(event.microphoneMs / 1000),
    };
  }
}
