// Custom (tkstang/voice): ported from Switchboard src/core/voice/session.test.ts at 782442c.
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { HandleTable } from "./handles.logic.ts";
import type { VoiceMeasureEvent } from "./measure.logic.ts";
import type {
  ClientEvent,
  ConnectFailure,
  ConnectOptions,
  ConnectRealtime,
  RealtimeTool,
  RealtimeTransport,
  TransportHandlers,
} from "./realtime.logic.ts";
import {
  acceptsAudio,
  MAX_AUDIO_FRAME_BYTES,
  VoiceSession,
  type VoiceKeyResult,
  type VoiceCaption,
  type VoiceSessionOptions,
  type VoiceStateName,
  type VoiceStateView,
} from "./session.logic.ts";

// A scripted transport and stub tools only: no network, no key but a
// synthetic one, no page.
const KEY = "ek_test_synthetic_0000000000000000";
const ISSUED: VoiceKeyResult = {
  ok: true,
  key: KEY,
  model: "gpt-realtime-2.1",
  voice: "marin",
};

/** A transport tests drive by hand: it records what the session sends and emits server events. */
class ScriptedTransport implements RealtimeTransport {
  readonly sent: ClientEvent[] = [];
  closed = false;
  connected: ConnectOptions | undefined;
  #handlers: TransportHandlers | undefined;
  #refuse: ConnectFailure | undefined;

  refuse(failure: ConnectFailure = { ok: false, code: "voice-socket-failed" }): void {
    this.#refuse = failure;
  }

  readonly connect: ConnectRealtime = async (options, handlers) => {
    if (this.#refuse !== undefined) {
      const failure = this.#refuse;
      this.#refuse = undefined;
      return failure;
    }
    this.connected = options;
    this.#handlers = handlers;
    this.closed = false;
    this.sent.length = 0;
    return { ok: true, transport: this };
  };

  send(event: ClientEvent): void {
    this.sent.push(event);
  }

  close(): void {
    this.closed = true;
  }

  emit(event: Readonly<Record<string, unknown>>): void {
    this.#handlers?.event(event);
  }

  drop(): void {
    this.#handlers?.closed();
  }

  of<T extends ClientEvent["type"]>(type: T): Extract<ClientEvent, { type: T }>[] {
    return this.sent.filter(
      (event): event is Extract<ClientEvent, { type: T }> => event.type === type,
    );
  }
}
const TOOL: RealtimeTool = {
  type: "function",
  name: "get_attention",
  description: "What is waiting.",
  parameters: { type: "object", properties: {} },
};

interface PendingCall {
  readonly name: string;
  readonly args: string;
  readonly resolve: (value: unknown) => void;
  readonly turn: string | undefined;
}

function harness(options: Partial<VoiceSessionOptions> = {}) {
  const transport = new ScriptedTransport();
  const states: VoiceStateView[] = [];
  const captions: VoiceCaption[] = [];
  const outputs: { id: string; bytes: number }[] = [];
  const flushes: string[] = [];
  const calls: PendingCall[] = [];
  const hosts: HandleTable[] = [];
  let cancels = 0;
  let running = false;
  const session = new VoiceSession({
    connect: transport.connect,
    key: async () => ISSUED,
    tools: (handles) => {
      hosts.push(handles);
      return {
        instructions: () => "Test instructions.",
        definitions: () => [TOOL],
        call: (name, args, context) =>
          new Promise((resolve) => calls.push({ name, args, turn: context?.turn, resolve })),
        running: () => running,
        cancel: () => {
          cancels += 1;
          return true;
        },
      };
    },
    sink: {
      state: (view) => states.push(view),
      caption: (caption) => captions.push(caption),
      output: (output) => outputs.push({ id: output.id, bytes: output.audio.byteLength }),
      flush: (reason) => flushes.push(reason),
    },
    ...options,
  });
  return {
    session,
    transport,
    states,
    captions,
    outputs,
    flushes,
    calls,
    hosts,
    cancels: () => cancels,
    setRunning: (value: boolean) => (running = value),
    /** Starts and answers the configuration, as the server does. */
    async live(): Promise<void> {
      const started = session.start();
      await vi.waitFor(() => expect(transport.of("session.update")).toHaveLength(1));
      transport.emit({ type: "session.created", session: {} });
      transport.emit({ type: "session.updated", session: {} });
      await started;
    },
  };
}

/** `ms` of PCM16 at 24 kHz, base64. */
function audio(ms: number): string {
  return btoa("\0".repeat(ms * 48));
}

function audioDelta(ms: number, response = "resp_1", item = "item_9") {
  return {
    type: "response.output_audio.delta",
    response_id: response,
    item_id: item,
    output_index: 0,
    content_index: 0,
    delta: audio(ms),
  };
}

const states = (views: readonly VoiceStateView[]): VoiceStateName[] =>
  views.map((view) => view.state);

describe("the voice session (voice design §1, §3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("starting", () => {
    it("asks for a key at start, connects with it, configures the session and listens", async () => {
      const h = harness();
      await h.live();
      expect(h.transport.connected).toEqual({
        model: "gpt-realtime-2.1",
        apiKey: KEY,
      });
      const [update] = h.transport.of("session.update");
      expect(update?.session).toMatchObject({
        type: "realtime",
        tools: [TOOL],
        tracing: null,
        audio: { input: { turn_detection: { type: "server_vad" } } },
      });
      expect(update?.session).not.toHaveProperty("max_output_tokens");
      expect(states(h.states)).toEqual(["connecting", "listening"]);
      expect(h.session.view()).toMatchObject({
        state: "listening",
        muted: false,
        spentUsd: 0,
      });
      // The key went to the transport's connect, nowhere else.
      const everything = JSON.stringify([h.states, h.captions, h.transport.sent, h.session.view()]);
      expect(everything).not.toContain(KEY);
    });

    it("is unavailable with the key endpoint’s code, without connecting", async () => {
      for (const code of ["voice-not-configured", "voice-daily-limit"] as const) {
        const h = harness({ key: async () => ({ ok: false, code }) });
        const result = await h.session.start();
        expect(result).toEqual({
          ok: true,
          state: { state: "unavailable", muted: false, code },
        });
        expect(h.transport.connected).toBeUndefined();
      }
      const thrown = harness({
        key: async () => {
          throw new Error("offline");
        },
      });
      expect((await thrown.session.start()).state.code).toBe("voice-endpoint-unreachable");
    });

    it("is microphone-denied when the microphone is refused, before asking for a key", async () => {
      const key = vi.fn(async () => ISSUED);
      const h = harness({ askMicrophone: async () => false, key });
      expect((await h.session.start()).state).toMatchObject({
        state: "unavailable",
        code: "microphone-denied",
      });
      expect(key).not.toHaveBeenCalled();
      expect(h.session.active()).toBe(false);
    });

    it("is voice-socket-failed when the socket is refused, the configuration errs or never lands", async () => {
      const refused = harness();
      refused.transport.refuse({
        ok: false,
        code: "voice-socket-failed",
        status: 401,
      });
      expect((await refused.session.start()).state).toMatchObject({
        state: "unavailable",
        code: "voice-socket-failed",
      });

      const erred = harness();
      const started = erred.session.start();
      await vi.waitFor(() => expect(erred.transport.connected).toBeDefined());
      erred.transport.emit({
        type: "error",
        error: { type: "invalid_request_error", code: "bad_param" },
      });
      expect((await started).state.code).toBe("voice-socket-failed");
      expect(erred.transport.closed).toBe(true);

      const silent = harness({ connectTimeoutMs: 1_000 });
      const waiting = silent.session.start();
      await vi.waitFor(() => expect(silent.transport.connected).toBeDefined());
      await vi.advanceTimersByTimeAsync(1_000);
      expect((await waiting).state.code).toBe("voice-socket-failed");
    });

    it("runs one session per installation, and a later one gets fresh handles", async () => {
      const h = harness();
      await h.live();
      const second = await h.session.start();
      expect(second).toMatchObject({
        ok: false,
        code: "voice-session-limit",
        state: { state: "listening" },
      });
      expect(h.session.view().state).toBe("listening");
      h.session.stop("button");
      await h.live();
      expect(h.hosts).toHaveLength(2);
      expect(h.hosts[0]).not.toBe(h.hosts[1]);
    });
  });

  describe("audio", () => {
    it("waits for the latest turn's transcription, which can land after the model answers", async () => {
      const h = harness();
      await h.live();
      expect(await h.session.latestUserTurn()).toBeUndefined();
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      const pending = h.session.latestUserTurn();
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "u1",
        transcript: "Undo that.",
      });
      // Its onset is unknown (no audio was appended), so it may be the assistant's echo.
      expect(await pending).toEqual({
        id: "u1",
        text: "Undo that.",
        mayBeEcho: true,
        overAssistant: true,
        notedSince: false,
      });
    });

    it("treats a turn soon after a barge-in, or after the assistant said an undo word, as possible echo", async () => {
      let now = 10_000;
      const h = harness({ playback: "page", now: () => now });
      await h.live();
      h.transport.emit(audioDelta(500));
      h.transport.emit({
        type: "response.output_audio_transcript.done",
        response_id: "resp_1",
        item_id: "item_9",
        transcript: "Settled. You can undo it.",
      });
      expect(h.session.audio(Buffer.alloc(40 * 48), now).accepted).toBe(true);
      // Thomas barges in; the flush marks the assistant audible a little longer.
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "u1",
        audio_start_ms: 0,
      });
      // Past the flush margin and guard (10 000 + 500 + 300), inside the 3 s undo-word window.
      now = 11_100;
      expect(h.session.audio(Buffer.alloc(40 * 48), now).accepted).toBe(true);
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "u2",
        audio_start_ms: 40,
      });
      // A newer caption before the tool runs can't erase what the assistant had said.
      h.transport.emit({
        type: "response.output_audio_transcript.done",
        response_id: "resp_2",
        item_id: "item_10",
        transcript: "One moment.",
      });
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "u2",
        transcript: "Undo that.",
      });
      expect(await h.session.latestUserTurn()).toMatchObject({ id: "u2", mayBeEcho: true });
    });

    it("dates a frame by its capture time, so speech just after the assistant can't look later", async () => {
      let now = 10_000;
      const h = harness({ playback: "page", now: () => now });
      await h.live();
      h.transport.emit(audioDelta(100));
      h.transport.emit({
        type: "response.output_audio.done",
        response_id: "resp_1",
        item_id: "item_9",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "completed" } });
      h.session.played({ id: "a1", ms: 100, drained: true });
      // Spoken 100 ms after the assistant stopped, inside the echo guard, but delivered 400 ms late.
      now += 500;
      expect(h.session.audio(Buffer.alloc(40 * 48), now - 400).accepted).toBe(true);
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "early",
        audio_start_ms: 0,
      });
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "early",
        transcript: "Yeah, send it.",
      });
      expect(await h.session.latestUserTurn()).toMatchObject({ overAssistant: true });
      // Later, with the speakers quiet, a turn is Thomas's own.
      now += 2_000;
      h.session.audio(Buffer.alloc(40 * 48), now);
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "later",
        audio_start_ms: 40,
      });
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "later",
        transcript: "Yeah, send it.",
      });
      expect(await h.session.latestUserTurn()).toMatchObject({
        id: "later",
        overAssistant: false,
        notedSince: false,
      });
      h.session.stop("button");
    });

    it("accepts frames in every live state unless muted, including thinking", () => {
      const all: VoiceStateName[] = [
        "idle",
        "connecting",
        "listening",
        "thinking",
        "speaking",
        "unavailable",
      ];
      expect(all.filter((state) => acceptsAudio({ state, muted: false }))).toEqual([
        "listening",
        "thinking",
        "speaking",
      ]);
      expect(all.filter((state) => acceptsAudio({ state, muted: true }))).toEqual([]);
    });

    it("forwards frames as input_audio_buffer.append while listening, thinking and speaking", async () => {
      const h = harness();
      const frame = new Uint8Array([1, 0, 2, 0]);
      expect(h.session.audio(frame)).toEqual({ accepted: false });
      await h.live();
      expect(h.session.audio(frame)).toEqual({ accepted: true });

      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "item_1",
        audio_end_ms: 900,
      });
      expect(h.session.view().state).toBe("thinking");
      expect(h.session.audio(frame)).toEqual({ accepted: true });

      h.transport.emit(audioDelta(100));
      expect(h.session.view().state).toBe("speaking");
      expect(h.session.audio(frame)).toEqual({ accepted: true });

      expect(h.transport.of("input_audio_buffer.append")).toEqual(
        Array.from({ length: 3 }, () => ({
          type: "input_audio_buffer.append",
          audio: "AQACAA==",
        })),
      );
    });

    it("refuses frames while muted, past 16 KB, empty or split mid-sample", async () => {
      const h = harness();
      await h.live();
      expect(h.session.audio(new Uint8Array(MAX_AUDIO_FRAME_BYTES + 2))).toEqual({
        accepted: false,
      });
      expect(h.session.audio(new Uint8Array(0))).toEqual({ accepted: false });
      expect(h.session.audio(new Uint8Array(3))).toEqual({ accepted: false });
      expect(h.session.audio(new Uint8Array(MAX_AUDIO_FRAME_BYTES))).toEqual({
        accepted: true,
      });
      expect(h.session.mute(true)).toMatchObject({
        state: "listening",
        muted: true,
      });
      expect(h.session.audio(new Uint8Array(2))).toEqual({ accepted: false });
      h.session.mute(false);
      expect(h.session.audio(new Uint8Array(2))).toEqual({ accepted: true });
    });
  });

  describe("system notes", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("holds notes until it has been quiet, so one can't stop the act Thomas just asked for", async () => {
      const h = harness({ playback: "none" });
      await h.live();
      const notes = () =>
        h.transport
          .of("conversation.item.create")
          .flatMap(({ item }) => (item.type === "message" ? item.content[0]?.text : []));
      const speak = (type: "speech_started" | "speech_stopped", item_id: string) =>
        h.transport.emit({ type: `input_audio_buffer.${type}`, item_id });
      const respond = (type: "response.created" | "response.done", id: string) =>
        h.transport.emit({ type, response: { id, status: "completed" } });

      speak("speech_started", "u1");
      h.session.note("A skill finished.");
      await vi.advanceTimersByTimeAsync(5_000);
      speak("speech_stopped", "u1");
      respond("response.created", "resp_1");
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      respond("response.done", "resp_1");
      await vi.advanceTimersByTimeAsync(5_000);
      // While Thomas talks, and while a tool answers: nothing sent, and the act is still allowed.
      expect(notes()).toEqual([]);
      expect(h.calls[0]?.turn).toBe("u1");
      expect(h.session.currentTurn()).toEqual({ id: "u1", notedSince: false });

      h.calls[0]?.resolve({});
      await vi.advanceTimersByTimeAsync(0);
      respond("response.created", "resp_2");
      respond("response.done", "resp_2");
      h.session.note("A message wasn't sent.");
      await vi.advanceTimersByTimeAsync(1_000);
      // Speaking again starts the wait over.
      speak("speech_started", "u2");
      speak("speech_stopped", "u2");
      respond("response.created", "resp_3");
      respond("response.done", "resp_3");
      await vi.advanceTimersByTimeAsync(1_499);
      expect(notes()).toEqual([]);
      const asked = h.transport.of("response.create").length;
      await vi.advanceTimersByTimeAsync(1);
      expect(notes()).toEqual(["A skill finished.", "A message wasn't sent."]);
      expect(h.transport.of("response.create")).toHaveLength(asked + 1);
      // Once the model has a note, Thomas's earlier turn can't cause an act.
      expect(h.session.currentTurn()).toEqual({ id: "u2", after: "u1", notedSince: true });
      h.session.stop("button");
    });

    it("counts a turn that began before a note went out, though the server says so later, as noted", async () => {
      const h = harness({ playback: "none" });
      await h.live();
      const frame = () => h.session.audio(Buffer.alloc(40 * 48));
      h.session.note("A skill finished.");
      await vi.advanceTimersByTimeAsync(1_490);
      frame();
      await vi.advanceTimersByTimeAsync(10);
      expect(h.transport.of("response.create")).toHaveLength(1);
      h.transport.emit({ type: "response.created", response: { id: "resp_note" } });
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "u1",
        audio_start_ms: 0,
      });
      expect(h.session.currentTurn()).toEqual({ id: "u1", notedSince: true });
      h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
      // Begun after the note, a turn is his own again.
      await vi.advanceTimersByTimeAsync(1_000);
      frame();
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "u2",
        audio_start_ms: 40,
      });
      expect(h.session.currentTurn()).toEqual({ id: "u2", after: "u1", notedSince: false });
      h.session.stop("button");
    });

    it("drops waiting notes when the session ends", async () => {
      const h = harness();
      await h.live();
      h.session.note("A skill finished.");
      h.session.stop("button");
      await vi.advanceTimersByTimeAsync(5_000);
      expect(h.transport.of("conversation.item.create")).toEqual([]);
    });
  });

  describe("measuring", () => {
    it("reports times and codes, and never what was said, asked or returned", async () => {
      let now = 1_000;
      const events: VoiceMeasureEvent[] = [];
      const h = harness({ now: () => now, observe: (event) => events.push(event) });
      await h.live();
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "u1",
        transcript: "Payroll secret",
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      const call = (name: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: "resp_1",
          call_id: `call_${name}`,
          name,
          arguments: '{"text":"Payroll secret"}',
        });
      call("get_attention");
      call("payroll_secret");
      now += 250;
      h.calls[0]?.resolve({ threads: ["Payroll secret"] });
      h.calls[1]?.resolve({ error: "tool-not-found" });
      await vi.waitFor(() => expect(h.transport.of("conversation.item.create")).toHaveLength(2));
      now += 100;
      h.transport.emit(audioDelta(20));
      h.transport.emit(audioDelta(20));
      h.session.stop("button");
      expect(events.filter(({ type }) => ["turn", "tool", "reply"].includes(type))).toEqual([
        { type: "turn", overAssistant: true },
        { type: "tool", name: "get_attention", ms: 250, code: undefined },
        { type: "tool", name: "unknown", ms: 250, code: "tool-not-found" },
        { type: "reply", ms: 350, afterTool: true },
      ]);
      expect(events.at(-1)).toMatchObject({ type: "ended", reason: "button" });
      expect(JSON.stringify(events)).not.toMatch(/payroll/iu);
      expect(JSON.stringify(events)).not.toContain(KEY);
    });
  });

  describe("function calls", () => {
    it("answers a call with function_call_output, then asks for the next response once", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        item_id: "item_2",
        call_id: "call_1",
        name: "get_attention",
        arguments: '{"limit":3}',
      });
      expect(h.session.view()).toMatchObject({
        state: "thinking",
        tool: "Checking what's waiting…",
      });
      expect(h.calls.map(({ name, args }) => ({ name, args }))).toEqual([
        { name: "get_attention", args: '{"limit":3}' },
      ]);
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_1", status: "completed" },
      });
      // The call is still running: nothing more is asked yet.
      expect(h.transport.of("response.create")).toEqual([]);
      h.calls[0]?.resolve({ needsYou: [] });
      await vi.waitFor(() => expect(h.transport.of("response.create")).toHaveLength(1));
      expect(h.transport.of("conversation.item.create")).toEqual([
        {
          type: "conversation.item.create",
          item: {
            type: "function_call_output",
            call_id: "call_1",
            output: '{"needsYou":[]}',
          },
        },
      ]);
      expect(h.session.view()).toMatchObject({ state: "thinking" });
      expect(h.session.view()).not.toHaveProperty("tool");
    });

    it("tells each call which turn of Thomas's began its response, even if he speaks again", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u1",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      const call = (id: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: "resp_1",
          item_id: `item_${id}`,
          call_id: id,
          name: "get_attention",
          arguments: "{}",
        });
      call("call_1");
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u2" });
      call("call_2");
      expect(h.calls.map((pending) => pending.turn)).toEqual(["u1", "u1"]);
      expect(h.session.currentTurn()).toEqual({ id: "u2", after: "u1", notedSince: false });
    });

    it("returns interrupted lookups without reopening their thread over a newer turn", async () => {
      const h = harness();
      await h.live();
      const lookup = (id: string) => {
        h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: id });
        h.transport.emit({
          type: "input_audio_buffer.speech_stopped",
          item_id: id,
          audio_end_ms: 0,
        });
        h.transport.emit({ type: "response.created", response: { id: `resp_${id}` } });
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: `resp_${id}`,
          call_id: `call_${id}`,
          name: "get_thread_status",
          arguments: "{}",
        });
      };
      lookup("a");
      lookup("b");
      h.calls[1]!.resolve({ thread: { handle: h.hosts[0]!.handle("env:b") } });
      await vi.waitFor(() => expect(h.transport.of("conversation.item.create")).toHaveLength(1));
      expect(h.session.view()).toMatchObject({ selectedKey: "env:b", selectionVersion: 1 });
      h.calls[0]!.resolve({ thread: { handle: h.hosts[0]!.handle("env:a") } });
      await vi.waitFor(() => expect(h.transport.of("conversation.item.create")).toHaveLength(2));
      expect(h.session.view()).toMatchObject({ selectedKey: "env:b", selectionVersion: 1 });
    });

    it("binds a response the core asked for to the turn it was asked under, not one begun since", async () => {
      const h = harness();
      await h.live();
      const call = (response: string, id: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: response,
          item_id: `item_${id}`,
          call_id: id,
          name: "get_attention",
          arguments: "{}",
        });
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u1",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      // u1's response calls a tool; once it answers, the core asks for a continuation.
      call("resp_1", "call_1");
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "completed" } });
      h.calls[0]?.resolve({});
      await vi.waitFor(() => expect(h.transport.of("response.create")).toHaveLength(1));
      // An unrelated error doesn't unbind it. Thomas starts again before it begins, so it and his
      // turn's response could arrive in either order: it answers no turn.
      h.transport.emit({ type: "error", error: { code: "unrelated" } });
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u2" });
      h.transport.emit({ type: "response.created", response: { id: "resp_2" } });
      call("resp_2", "call_2");
      // A response first seen while he is still speaking, or never seen created, answers none.
      h.transport.emit({ type: "response.created", response: { id: "resp_3" } });
      call("resp_3", "call_3");
      call("resp_unseen", "call_4");
      expect(h.calls.map((pending) => pending.turn)).toEqual([
        "u1",
        undefined,
        undefined,
        undefined,
      ]);
    });

    it.each([
      ['the turn that asked, not a "wait, no" since', false, "u1"],
      ["no turn when the newer response also called a tool", true, undefined],
    ])("gives a late tool result's continuation to %s", async (_, newerCalls, turn) => {
      const h = harness();
      await h.live();
      const speak = (id: string) => {
        h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: id });
        h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: id });
      };
      const respond = (id: string, type: "response.created" | "response.done") =>
        h.transport.emit({ type, response: { id, status: "completed" } });
      const call = (response: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: response,
          call_id: `call_${response}`,
          name: "get_attention",
          arguments: "{}",
        });
      speak("u1");
      respond("resp_1", "response.created");
      call("resp_1");
      respond("resp_1", "response.done");
      speak("u2");
      respond("resp_2", "response.created");
      if (newerCalls) call("resp_2");
      for (const pending of h.calls) pending.resolve({});
      await vi.waitFor(() =>
        expect(h.transport.of("conversation.item.create")).toHaveLength(newerCalls ? 2 : 1),
      );
      respond("resp_2", "response.done");
      expect(h.transport.of("response.create")).toHaveLength(1);
      respond("resp_3", "response.created");
      call("resp_3");
      expect(h.calls.at(-1)?.turn).toBe(turn);
    });

    it("answers no turn when Thomas's response and a pending continuation could arrive in either order", async () => {
      const h = harness();
      await h.live();
      const call = (response: string, id: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: response,
          item_id: `item_${id}`,
          call_id: id,
          name: "get_attention",
          arguments: "{}",
        });
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u1",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      call("resp_1", "call_1");
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "completed" } });
      h.calls[0]?.resolve({});
      await vi.waitFor(() => expect(h.transport.of("response.create")).toHaveLength(1));
      // u2 begins and ends with the continuation still pending; then both responses arrive.
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u2" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u2",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_vad" } });
      h.transport.emit({ type: "response.created", response: { id: "resp_continued" } });
      call("resp_vad", "call_2");
      call("resp_continued", "call_3");
      // Past the overlap, a fresh turn is attributed normally.
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_vad", status: "completed" },
      });
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_continued", status: "completed" },
      });
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u3" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u3",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_4" } });
      call("resp_4", "call_4");
      expect(h.calls.map((pending) => pending.turn)).toEqual(["u1", undefined, undefined, "u3"]);
    });

    it("answers no turn after a response created without an ID, until Thomas speaks with nothing pending", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({ type: "response.created", response: {} });
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u1",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        item_id: "item_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "cancelled" } });
      // The ID-less response ends (its done names an ID never seen created); the next turn is clean.
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_lost", status: "completed" },
      });
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u2" });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "u2",
        audio_end_ms: 0,
      });
      h.transport.emit({ type: "response.created", response: { id: "resp_2" } });
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_2",
        item_id: "item_2",
        call_id: "call_2",
        name: "get_attention",
        arguments: "{}",
      });
      expect(h.calls.map((pending) => pending.turn)).toEqual([undefined, "u2"]);
    });

    it("projects recap coverage to the panel and clears it for a later full result (m04 M1)", async () => {
      const h = harness();
      await h.live();
      for (const [i, result] of [
        {
          answer: "Recap.",
          coverage: "partial",
          coverageSentence: "This recap is partial: Laptop not paired; 8 threads omitted.",
        },
        { answer: "Complete recap.", coverage: "full" },
      ].entries()) {
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: `resp_${i}`,
          call_id: `call_${i}`,
          name: "get_activity",
          arguments: "{}",
        });
        h.calls[i]!.resolve(result);
        await vi.waitFor(() =>
          expect(h.transport.of("conversation.item.create")).toHaveLength(i + 1),
        );
        expect(h.session.view().coverage).toEqual(
          i === 0 ? { title: "Recap is partial", sentence: result.coverageSentence } : undefined,
        );
      }
    });

    it("waits for the response to finish when the call answers first", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      h.calls[0]?.resolve({ ok: true });
      await vi.waitFor(() => expect(h.transport.of("conversation.item.create")).toHaveLength(1));
      expect(h.transport.of("response.create")).toEqual([]);
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_1", status: "completed" },
      });
      expect(h.transport.of("response.create")).toHaveLength(1);
    });
  });

  describe("the response lifecycle (p11 r1 B2, B5, B9)", () => {
    const call = (response = "resp_1", id = "call_1") => ({
      type: "response.function_call_arguments.done",
      response_id: response,
      call_id: id,
      name: "get_attention",
      arguments: "{}",
    });
    const created = (id: string) => ({
      type: "response.created",
      response: { id, status: "in_progress" },
    });
    const done = (id: string | null, status = "completed") => ({
      type: "response.done",
      response: { id, status },
    });
    /** Lets the tool's promise settle into the session. */
    const settle = () => vi.advanceTimersByTimeAsync(0);

    it("holds a tool continuation while a newer response is active, then asks once it ends", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(created("resp_1"));
      h.transport.emit(call());
      h.transport.emit(done("resp_1"));
      // Thomas speaks during the tool call; server VAD starts its own reply.
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_5",
      });
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "item_5",
      });
      h.transport.emit(created("resp_2"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      expect(h.transport.of("response.create")).toEqual([]);
      h.transport.emit(done("resp_2"));
      expect(h.transport.of("response.create")).toHaveLength(1);
      expect(h.session.view().state).toBe("thinking");
      h.transport.emit(created("resp_3"));
      h.transport.emit(done("resp_3"));
      expect(h.session.view().state).toBe("listening");
      expect(h.transport.of("response.create")).toHaveLength(1);
    });

    it("asks again after a refused response.create, once the active response ends", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(call());
      h.transport.emit(done("resp_1"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("response.create")).toHaveLength(1);
      // A VAD reply started first, so the server refuses the request.
      h.transport.emit(created("resp_2"));
      h.transport.emit({
        type: "error",
        error: {
          type: "invalid_request_error",
          code: "conversation_already_has_active_response",
        },
      });
      expect(h.transport.of("response.create")).toHaveLength(1);
      h.transport.emit(done("resp_2"));
      expect(h.transport.of("response.create")).toHaveLength(2);
    });

    it("stops thinking when an error answers the turn instead of a response", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "item_5",
      });
      expect(h.session.view().state).toBe("thinking");
      h.transport.emit({
        type: "error",
        error: {
          type: "invalid_request_error",
          code: "input_audio_buffer_commit_empty",
        },
      });
      expect(h.session.view().state).toBe("listening");
    });

    it("ends every open response on a response.done with no ID", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(created("resp_1"));
      expect(h.session.view().state).toBe("thinking");
      h.transport.emit(done(null));
      expect(h.session.view().state).toBe("listening");
    });

    it("settles an awaited turn or request on a response.done with no ID (p11 r2 R1)", async () => {
      const turn = harness();
      await turn.live();
      turn.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "item_5",
      });
      expect(turn.session.view().state).toBe("thinking");
      turn.transport.emit(done(null));
      expect(turn.session.view().state).toBe("listening");

      const request = harness();
      await request.live();
      request.transport.emit(call());
      request.transport.emit(done("resp_1"));
      request.calls[0]?.resolve({ ok: true });
      await settle();
      expect(request.transport.of("response.create")).toHaveLength(1);
      expect(request.session.view().state).toBe("thinking");
      request.transport.emit(done(null));
      expect(request.session.view().state).toBe("listening");
    });

    it("drops a held continuation when Thomas speaks, leaving his turn’s reply to answer it (p11 r2 R2)", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(created("resp_1"));
      h.transport.emit(call());
      h.transport.emit(done("resp_1"));
      // A VAD reply is active when the tool answers, so the request waits.
      h.transport.emit(created("resp_2"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("response.create")).toEqual([]);
      // Thomas speaks over it: the reply is cancelled and ends.
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_6",
      });
      h.transport.emit(done("resp_2", "cancelled"));
      expect(h.transport.of("response.create")).toEqual([]);
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "item_6",
      });
      h.transport.emit(created("resp_3"));
      h.transport.emit(done("resp_3"));
      expect(h.transport.of("response.create")).toEqual([]);
      expect(h.session.view().state).toBe("listening");
    });

    it("asks for no response while Thomas speaks when a tool answers (p11 r2 R2)", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(created("resp_1"));
      h.transport.emit(call());
      h.transport.emit(done("resp_1"));
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_7",
      });
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      expect(h.transport.of("response.create")).toEqual([]);
    });

    it("answers but never continues a call whose response was cancelled", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(call());
      h.transport.emit(done("resp_1", "cancelled"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      expect(h.transport.of("response.create")).toEqual([]);
      expect(h.session.view().state).toBe("listening");
    });

    it("treats speech before any audio as interrupting the response", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(created("resp_1"));
      h.transport.emit(call());
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_5",
      });
      expect(h.transport.of("response.cancel")).toHaveLength(1);
      expect(h.flushes).toEqual([]);
      // Its done was already on its way as completed.
      h.transport.emit(done("resp_1"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("response.create")).toEqual([]);
    });

    it("asks for no response after a call whose playing reply was barged in on (B9)", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(call());
      h.transport.emit(audioDelta(200));
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_5",
      });
      expect(h.flushes).toEqual(["barge-in"]);
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      expect(h.transport.of("response.create")).toEqual([]);
    });
  });

  describe("playback, barge-in and truncation", () => {
    it("speaks until the page has played and drained the reply, then listens", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(audioDelta(100));
      expect(h.outputs).toEqual([{ id: "a1", bytes: 4_800 }]);
      h.transport.emit({
        type: "response.output_audio.done",
        response_id: "resp_1",
        item_id: "item_9",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_1" } });
      expect(h.session.view().state).toBe("speaking");
      // Drained early (more audio was still on its way) doesn't end it.
      h.session.played({ id: "a1", ms: 20, drained: true });
      expect(h.session.view().state).toBe("speaking");
      h.session.played({ id: "a1", ms: 100, drained: true });
      expect(h.session.view().state).toBe("listening");
    });

    it("splits a long delta into frames of at most 16 KB", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(audioDelta(400));
      expect(h.outputs.map((output) => output.bytes)).toEqual([16_384, 2_816]);
    });

    it("on speech over a reply: flushes, cancels the response and truncates at the played position", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(audioDelta(300));
      h.session.played({ id: "a1", ms: 140.6, drained: false });
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_10",
        audio_start_ms: 5_000,
      });
      expect(h.flushes).toEqual(["barge-in"]);
      expect(h.transport.of("response.cancel")).toHaveLength(1);
      expect(h.transport.of("conversation.item.truncate")).toEqual([
        {
          type: "conversation.item.truncate",
          item_id: "item_9",
          content_index: 0,
          audio_end_ms: 140,
        },
      ]);
      expect(h.session.view().state).toBe("listening");
      // Audio still arriving for the flushed item isn't played.
      h.transport.emit(audioDelta(100));
      expect(h.outputs).toHaveLength(1);
    });

    it("clamps the truncation to the audio received for the item, and cancels nothing finished", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(audioDelta(100));
      h.transport.emit({ type: "response.done", response: { id: "resp_1" } });
      // The page reports more than main ever received for the item.
      h.session.played({ id: "a1", ms: 900, drained: false });
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_10",
      });
      expect(h.transport.of("response.cancel")).toEqual([]);
      expect(h.transport.of("conversation.item.truncate")).toEqual([
        {
          type: "conversation.item.truncate",
          item_id: "item_9",
          content_index: 0,
          audio_end_ms: 100,
        },
      ]);
    });

    it("does nothing on speech when no reply is playing", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "input_audio_buffer.speech_started",
        item_id: "item_1",
      });
      expect(h.flushes).toEqual([]);
      expect(h.transport.of("response.cancel")).toEqual([]);
      expect(h.transport.of("conversation.item.truncate")).toEqual([]);
    });

    it("ends a reply when its audio has arrived if no page plays it", async () => {
      const h = harness({ playback: "none" });
      await h.live();
      h.transport.emit(audioDelta(100));
      h.transport.emit({
        type: "response.output_audio.done",
        response_id: "resp_1",
        item_id: "item_9",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_1" } });
      expect(h.session.view().state).toBe("listening");
    });
  });

  describe("text turns (§10, the live-check harness)", () => {
    it("sends a text turn as a user message and asks for a response, only while listening", async () => {
      const h = harness({ playback: "none" });
      expect(h.session.say("before start")).toBe(false);
      await h.live();
      expect(h.session.say("  ")).toBe(false);
      expect(h.session.say("What is waiting on me?")).toBe(true);
      expect(h.transport.sent.slice(-2)).toEqual([
        {
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "What is waiting on me?" }],
          },
        },
        { type: "response.create", event_id: "voice_create_1" },
      ]);
      expect(h.session.view().state).toBe("thinking");
      // Not again until the reply is over.
      expect(h.session.say("And now?")).toBe(false);
      h.transport.emit({
        type: "response.created",
        response: { id: "resp_1", status: "in_progress" },
      });
      h.transport.emit(audioDelta(100));
      h.transport.emit({
        type: "response.output_audio.done",
        response_id: "resp_1",
        item_id: "item_9",
      });
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_1", status: "completed" },
      });
      expect(h.session.view().state).toBe("listening");
      expect(h.session.say("And now?")).toBe(true);
      expect(h.transport.of("response.create")).toHaveLength(2);
    });
  });

  describe("captions", () => {
    it("builds captions from transcripts, in memory, and replaces them by ID", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "item_1",
        content_index: 0,
        transcript: "What is waiting?",
      });
      for (const delta of ["Two ", "threads."]) {
        h.transport.emit({
          type: "response.output_audio_transcript.delta",
          response_id: "resp_1",
          item_id: "item_9",
          delta,
        });
      }
      h.transport.emit({
        type: "response.output_audio_transcript.done",
        response_id: "resp_1",
        item_id: "item_9",
        transcript: "Two threads.",
      });
      expect(h.captions).toEqual([
        { id: "c1", role: "user", text: "What is waiting?", final: true },
        { id: "c2", role: "assistant", text: "Two ", final: false },
        { id: "c2", role: "assistant", text: "Two threads.", final: false },
        { id: "c2", role: "assistant", text: "Two threads.", final: true },
      ]);
    });
  });

  describe("spend (K7)", () => {
    const usage = {
      input_tokens: 1_000,
      output_tokens: 1_000,
      input_token_details: { text_tokens: 1_000, audio_tokens: 0 },
      output_token_details: { text_tokens: 0, audio_tokens: 1_000 },
    };

    it("counts response and transcription usage into the state", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "item_1",
        transcript: "hi",
        usage: { type: "duration", seconds: 60 },
      });
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_1", usage },
      });
      // 1,000 text in at $4/M, 1,000 audio out at $64/M, a minute of
      // transcription at $0.0045.
      expect(h.session.view().spentUsd).toBeCloseTo(0.004 + 0.064 + 0.0045, 9);
    });

    it("caps output tokens in a capped session and ends it before the next response could pass the cap", async () => {
      const h = harness({ spendCapUsd: 0.2 });
      await h.live();
      expect(h.transport.of("session.update")[0]?.session).toMatchObject({
        max_output_tokens: 1_024,
      });
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      // $0.068 spent; the next response is estimated at about $0.19.
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_1", usage },
      });
      expect(h.session.view()).toMatchObject({
        state: "idle",
        ended: "spend-cap",
      });
      expect(h.session.view().spentUsd).toBeCloseTo(0.068, 9);
      h.calls[0]?.resolve({ ok: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(h.transport.of("response.create")).toEqual([]);
      expect(h.transport.closed).toBe(true);
    });

    it("has no cap unless one is given", async () => {
      const h = harness();
      await h.live();
      for (let index = 0; index < 50; index += 1) {
        h.transport.emit({
          type: "response.done",
          response: { id: `resp_${index}`, usage },
        });
      }
      expect(h.session.view().state).toBe("listening");
    });
  });

  describe("ending", () => {
    it("ends on the button: closes the socket, cancels a skill run, flushes and drops everything", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(audioDelta(100));
      expect(h.session.stop("button")).toEqual({
        state: "idle",
        muted: false,
        ended: "button",
        spentUsd: 0,
      });
      expect(h.transport.closed).toBe(true);
      expect(h.cancels()).toBe(1);
      expect(h.flushes).toEqual(["end"]);
      expect(h.session.active()).toBe(false);
      // Later events and reports from the old session change nothing.
      h.transport.emit(audioDelta(100));
      h.session.played({ id: "a1", ms: 50, drained: true });
      expect(h.outputs).toHaveLength(1);
      expect(h.session.audio(new Uint8Array(2))).toEqual({ accepted: false });
    });

    it("ends on Esc and when the window closes", async () => {
      for (const reason of ["escape", "window-closed"] as const) {
        const h = harness();
        await h.live();
        expect(h.session.stop(reason)).toMatchObject({ ended: reason });
      }
    });

    it("fails a socket that drops mid-session as voice-socket-failed", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      h.transport.drop();
      expect(h.session.view()).toMatchObject({
        state: "unavailable",
        code: "voice-socket-failed",
      });
      expect(h.cancels()).toBe(1);
      // A call answering afterwards sends nothing.
      h.calls[0]?.resolve({ ok: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(h.transport.of("conversation.item.create")).toEqual([]);
    });

    it("ends after 2 minutes with no activity, but not while a tool or skill runs", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_1" } });
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(h.session.view().state).toBe("thinking");

      h.calls[0]?.resolve({ ok: true });
      await vi.advanceTimersByTimeAsync(0);
      h.transport.emit({ type: "response.done", response: { id: "resp_2" } });
      h.setRunning(true);
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(h.session.view().state).toBe("listening");

      h.setRunning(false);
      await vi.advanceTimersByTimeAsync(2 * 60_000 - 1_000);
      expect(h.session.view().state).toBe("listening");
      h.transport.emit({
        type: "input_audio_buffer.speech_stopped",
        item_id: "item_3",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_3" } });
      await vi.advanceTimersByTimeAsync(2 * 60_000 - 1_000);
      expect(h.session.view().state).toBe("listening");
      await vi.advanceTimersByTimeAsync(2_000);
      expect(h.session.view()).toMatchObject({ state: "idle", ended: "idle" });
    });

    it("ends at 30 minutes whatever is under way", async () => {
      const h = harness();
      await h.live();
      h.setRunning(true);
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      expect(h.session.view()).toMatchObject({
        state: "idle",
        ended: "time-limit",
      });
      expect(h.cancels()).toBe(1);
    });

    it("ends a session stopped while connecting, and closes the late socket", async () => {
      let open!: () => void;
      const gate = new Promise<void>((resolve) => (open = resolve));
      const transport = new ScriptedTransport();
      let connecting = false;
      const h = harness({
        connect: async (options, handlers) => {
          connecting = true;
          await gate;
          return transport.connect(options, handlers);
        },
      });
      const started = h.session.start();
      await vi.waitFor(() => expect(connecting).toBe(true));
      expect(h.session.view().state).toBe("connecting");
      expect(h.session.stop("button")).toMatchObject({
        state: "idle",
        ended: "button",
      });
      open();
      await started;
      expect(transport.closed).toBe(true);
      expect(transport.of("session.update")).toEqual([]);
    });

    it("never connects when stopped while the key is being fetched", async () => {
      let issue!: (result: VoiceKeyResult) => void;
      const h = harness({
        key: () => new Promise<VoiceKeyResult>((resolve) => (issue = resolve)),
      });
      const started = h.session.start();
      await vi.waitFor(() => expect(issue).toBeDefined());
      h.session.stop("button");
      issue(ISSUED);
      await started;
      expect(h.transport.connected).toBeUndefined();
      expect(h.session.view()).toMatchObject({ state: "idle", ended: "button" });
    });
  });
});
