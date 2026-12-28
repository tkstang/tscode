// oxlint-disable effecttsgo/global-timers -- voice runs outside Effect, and so does what it is tested with
// The dry run's stand-in for OpenAI's service: it finds speech in the audio it gets, as the real one
// does, and answers each turn with what a script says. No network.
import type {
  ConnectRealtime,
  RealtimeTransport,
} from "../../packages/tscode-shared/src/voiceMode/realtime.logic.ts";
import { SERVER_VAD } from "../../packages/tscode-shared/src/voiceMode/realtime.logic.ts";

/** One response: words, tool calls or both. "@Docs site" in an argument becomes that thread's handle. */
export interface FakeResponse {
  readonly say?: string;
  /** It breaks off, and the service doesn't say what it cost. */
  readonly fails?: true;
  /** The service refuses to begin it. */
  readonly refused?: true;
  readonly calls?: readonly (readonly [name: string, args?: Readonly<Record<string, unknown>>])[];
}
/** For each turn of his, the responses to it: one, and one more after each that calls tools. */
export type FakeScript = readonly (readonly FakeResponse[])[];

export interface FakeModel {
  readonly connect: ConnectRealtime;
  /** From the next turn on. */
  play(script: FakeScript): void;
}

/** Louder than this in a frame is speech. */
const LOUD = 500;
const BYTES_PER_MS = 48;
const USAGE = {
  input_tokens: 6_000,
  output_tokens: 150,
  input_token_details: { text_tokens: 5_800, audio_tokens: 200, cached_tokens: 5_000 },
  output_token_details: { text_tokens: 50, audio_tokens: 100 },
};

/** `heard`: the words of the line being said, which stand in for a transcription. */
export function fakeModel(heard: () => string): FakeModel {
  let script: FakeScript = [];
  let from = 0;
  let turns = 0;
  const connect: ConnectRealtime = async (_options, handlers) => {
    const handles = new Map<string, string>();
    let closed = false;
    let ids = 0;
    let audioMs = 0;
    let loudAt = 0;
    let speech: string | undefined;
    let due: FakeResponse[] = [];
    let responding: { readonly id: string; cancelled: boolean } | undefined;
    const later = (ms: number, then: () => void) => {
      setTimeout(() => {
        if (!closed) then();
      }, ms);
    };
    const pause = (ms: number) => new Promise<void>((resolve) => later(ms, resolve));
    const emit = (type: string, fields: object = {}) => handlers.event({ type, ...fields });

    const listen = (audio: Buffer) => {
      let loud = false;
      for (let at = 0; at + 1 < audio.length; at += 2)
        loud ||= Math.abs(audio.readInt16LE(at)) > LOUD;
      if (loud) loudAt = audioMs;
      if (loud && speech === undefined) {
        speech = `turn${(ids += 1)}`;
        emit("input_audio_buffer.speech_started", {
          item_id: speech,
          audio_start_ms: Math.max(0, audioMs - SERVER_VAD.prefix_padding_ms),
        });
      }
      audioMs += audio.length / BYTES_PER_MS;
      if (speech === undefined || audioMs - loudAt < SERVER_VAD.silence_duration_ms) return;
      const item_id = speech;
      const transcript = heard();
      speech = undefined;
      emit("input_audio_buffer.speech_stopped", { item_id, audio_end_ms: audioMs });
      later(200, () => {
        due = [...(script[turns - from] ?? [])];
        turns += 1;
        emit("conversation.item.input_audio_transcription.completed", {
          item_id,
          transcript,
          usage: { type: "duration", seconds: 3 },
        });
      });
    };

    const withHandles = (args: Readonly<Record<string, unknown>>) =>
      Object.fromEntries(
        Object.entries(args).map(([name, value]) => [
          name,
          typeof value === "string" && value.startsWith("@")
            ? (handles.get(value.slice(1)) ?? "t999")
            : value,
        ]),
      );
    const respond = async (next: FakeResponse) => {
      const response = { id: `response${(ids += 1)}`, cancelled: false };
      responding = response;
      const ids_ = { response_id: response.id, item_id: `item${(ids += 1)}`, content_index: 0 };
      emit("response.created", { response: { id: response.id } });
      await pause(200);
      if (next.say !== undefined && !response.cancelled) {
        const delta = Buffer.alloc(next.say.split(" ").length * 60 * BYTES_PER_MS);
        emit("response.output_audio.delta", { ...ids_, delta: delta.toString("base64") });
        emit("response.output_audio_transcript.done", { ...ids_, transcript: next.say });
        emit("response.output_audio.done", ids_);
      }
      for (const [name, args] of response.cancelled ? [] : (next.calls ?? []))
        emit("response.function_call_arguments.done", {
          response_id: response.id,
          call_id: `call${(ids += 1)}`,
          name,
          arguments: JSON.stringify(withHandles(args ?? {})),
        });
      const status = response.cancelled ? "cancelled" : next.fails ? "failed" : "completed";
      const usage = next.fails ? {} : USAGE;
      responding = undefined;
      emit("response.done", { response: { id: response.id, status, usage } });
    };

    const learnHandles = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      if ("handle" in value && "title" in value)
        handles.set(String(value.title), String(value.handle));
      for (const each of Object.values(value)) learnHandles(each);
    };
    const send: RealtimeTransport["send"] = (event) => {
      if (event.type === "session.update")
        later(20, () => emit("session.updated", { session: {} }));
      if (event.type === "input_audio_buffer.append") listen(Buffer.from(event.audio, "base64"));
      if (event.type === "conversation.item.create" && event.item.type === "function_call_output")
        learnHandles(JSON.parse(event.item.output));
      if (event.type === "response.cancel" && responding !== undefined) responding.cancelled = true;
      if (event.type === "response.create") {
        const next =
          event.response?.tool_choice === "none" ? { say: "Hi, I'm here." } : (due.shift() ?? {});
        const error = { code: "server_error", event_id: event.event_id };
        later(50, () => (next.refused ? emit("error", { error }) : void respond(next)));
      }
    };
    return { ok: true, transport: { send, close: () => (closed = true) } };
  };
  return {
    connect,
    play(next) {
      script = next;
      from = turns;
    },
  };
}
