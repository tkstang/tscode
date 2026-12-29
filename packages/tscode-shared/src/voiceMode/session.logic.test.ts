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
    /** Starts and answers the configuration, as the server does; the greeting comes and goes. */
    async live(greeted = true): Promise<void> {
      const started = session.start();
      await vi.waitFor(() => expect(transport.of("session.update")).toHaveLength(1));
      transport.emit({ type: "session.created", session: {} });
      transport.emit({ type: "session.updated", session: {} });
      await started;
      if (!greeted) return;
      for (const type of ["response.created", "response.done"])
        transport.emit({ type, response: { id: "greeting", status: "completed" } });
      transport.sent.splice(transport.sent.findIndex(({ type }) => type === "response.create"));
    },
    /** A turn of Thomas's, and its transcript. */
    speak(id: string, text = "Go on."): void {
      transport.emit({ type: "input_audio_buffer.speech_started", item_id: id });
      transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: id });
      this.transcribe(id, text);
    },
    /** A turn's transcript, or that it failed. */
    transcribe(id: string, transcript: string | undefined): void {
      const type = `conversation.item.input_audio_transcription.${transcript === undefined ? "failed" : "completed"}`;
      transport.emit({ type, item_id: id, transcript });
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
        audio: {
          input: {
            noise_reduction: { type: "far_field" },
            // The page decides what is answered and what stops voice.
            turn_detection: { create_response: false, interrupt_response: false },
          },
        },
      });
      expect(update?.session).not.toHaveProperty("max_output_tokens");
      expect(states(h.states)).toEqual(["connecting", "thinking", "listening"]);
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
        transcript: "Go ahead.",
      });
      // Its onset is unknown (no audio was appended), so it may be the assistant's echo.
      expect(await pending).toEqual({
        id: "u1",
        overAssistant: true,
        notedSince: false,
      });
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

      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "item_1" });
      h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "item_1" });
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
      h.transcribe("u1", "Do it.");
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
      h.transcribe("u2", "Thanks.");
      respond("response.created", "resp_3");
      respond("response.done", "resp_3");
      await vi.advanceTimersByTimeAsync(1_499);
      expect(notes()).toEqual([]);
      const asked = h.transport.of("response.create").length;
      await vi.advanceTimersByTimeAsync(1);
      expect(notes()).toEqual(["A skill finished.", "A message wasn't sent."]);
      expect(h.transport.of("response.create")).toHaveLength(asked + 1);
      // Once the model has a note, Thomas's earlier turn can't cause an act.
      expect(h.session.currentTurn()).toEqual({ id: "u2", notedSince: true });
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
      expect(h.session.currentTurn()).toEqual({ id: "u2", notedSince: false });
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
      h.speak("u1");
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
      expect(h.session.currentTurn()).toEqual({ id: "u2", notedSince: false });
    });

    it("returns interrupted lookups without reopening their thread over a newer turn", async () => {
      const h = harness();
      await h.live();
      const lookup = (id: string) => {
        h.speak(id);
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

    it("binds each response to the turn it was asked for, though Thomas speaks before it begins", async () => {
      const h = harness();
      await h.live();
      const call = (response: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: response,
          call_id: `call_${response}`,
          name: "get_attention",
          arguments: "{}",
        });
      h.speak("u1");
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      // u1's response calls a tool; once it answers, the core asks for a continuation.
      call("resp_1");
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "completed" } });
      h.calls[0]?.resolve({});
      await vi.waitFor(() => expect(h.transport.of("response.create")).toHaveLength(2));
      // It hasn't begun when Thomas speaks again. His own answer waits its turn, so that the two
      // can't be taken for each other, and the one before is cancelled as it begins.
      h.speak("u2");
      expect(h.transport.of("response.create")).toHaveLength(2);
      h.transport.emit({ type: "response.created", response: { id: "resp_2" } });
      expect(h.transport.of("response.cancel")).toEqual([
        { type: "response.cancel", response_id: "resp_2" },
      ]);
      expect(h.transport.of("response.create")).toHaveLength(3);
      call("resp_2");
      h.transport.emit({ type: "response.created", response: { id: "resp_3" } });
      call("resp_3");
      // One that was never seen created answers none.
      call("resp_unseen");
      expect(h.calls.map((pending) => pending.turn)).toEqual(["u1", "u1", "u2", undefined]);
    });

    it.each([
      ['the turn that asked, not a "wait, no" since', false, "u1"],
      ["no turn when the newer response also called a tool", true, undefined],
    ])("gives a late tool result's continuation to %s", async (_, newerCalls, turn) => {
      const h = harness();
      await h.live();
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
      h.speak("u1");
      respond("resp_1", "response.created");
      call("resp_1");
      respond("resp_1", "response.done");
      h.speak("u2");
      respond("resp_2", "response.created");
      if (newerCalls) call("resp_2");
      for (const pending of h.calls) pending.resolve({});
      await vi.waitFor(() =>
        expect(h.transport.of("conversation.item.create")).toHaveLength(newerCalls ? 2 : 1),
      );
      respond("resp_2", "response.done");
      expect(h.transport.of("response.create")).toHaveLength(3);
      respond("resp_3", "response.created");
      call("resp_3");
      expect(h.calls.at(-1)?.turn).toBe(turn);
    });

    it("answers no turn with a response created without an ID, and the next turn with its own", async () => {
      const h = harness();
      await h.live();
      const call = (response: string) =>
        h.transport.emit({
          type: "response.function_call_arguments.done",
          response_id: response,
          call_id: `call_${response}`,
          name: "get_attention",
          arguments: "{}",
        });
      h.speak("u1");
      h.transport.emit({ type: "response.created", response: {} });
      call("resp_lost");
      h.transport.emit({
        type: "response.done",
        response: { id: "resp_lost", status: "completed" },
      });
      h.speak("u2");
      h.transport.emit({ type: "response.created", response: { id: "resp_2" } });
      call("resp_2");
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
      // Thomas speaks during the tool call, and gets his own reply.
      h.speak("item_5");
      h.transport.emit(created("resp_2"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      expect(h.transport.of("response.create")).toHaveLength(1);
      h.transport.emit(done("resp_2"));
      expect(h.transport.of("response.create")).toHaveLength(2);
      expect(h.session.view().state).toBe("thinking");
      h.transport.emit(created("resp_3"));
      h.transport.emit(done("resp_3"));
      expect(h.session.view().state).toBe("listening");
      expect(h.transport.of("response.create")).toHaveLength(2);
    });

    it("asks again after a refused response.create, once the active response ends", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(created("resp_1"));
      h.transport.emit(audioDelta(200));
      h.speak("u1", "Wait.");
      const [create] = h.transport.of("response.create");
      // The reply he cut hadn't quite ended, so the server refuses the request.
      h.transport.emit({
        type: "error",
        error: { code: "conversation_already_has_active_response", event_id: create?.event_id },
      });
      h.session.played({ id: "a1", ms: 40, drained: false });
      expect(h.transport.of("response.create")).toHaveLength(1);
      h.transport.emit(done("resp_1", "cancelled"));
      expect(h.transport.of("response.create")).toHaveLength(2);
      h.transport.emit(created("resp_2"));
      h.transport.emit(call("resp_2"));
      expect(h.calls[0]?.turn).toBe("u1");
    });

    it("stops thinking when its request is refused, but not for another event's error", async () => {
      const h = harness();
      await h.live();
      h.speak("item_5");
      const [create] = h.transport.of("response.create");
      h.transport.emit({ type: "error", error: { code: "item_not_found" } });
      expect(h.session.view().state).toBe("thinking");
      h.transport.emit({
        type: "error",
        error: { code: "invalid_value", event_id: create?.event_id },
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
      turn.speak("item_5");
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
      h.transcribe("item_6", "Never mind.");
      h.transport.emit(created("resp_3"));
      h.transport.emit(done("resp_3"));
      expect(h.transport.of("response.create")).toHaveLength(1);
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
      h.speak("item_5", "Wait.");
      expect(h.flushes).toEqual(["barge-in"]);
      h.transport.emit(created("resp_2"));
      h.transport.emit(done("resp_2"));
      h.calls[0]?.resolve({ ok: true });
      await settle();
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      // Only his own answer.
      expect(h.transport.of("response.create")).toHaveLength(1);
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

    it("on a stop word over a reply: flushes, cancels the response and truncates at the played position", async () => {
      const h = harness();
      await h.live();
      h.transport.emit(audioDelta(300));
      h.session.played({ id: "a1", ms: 140.6, drained: false });
      h.speak("item_10", "Wait, stop.");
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
      // And answers it at once.
      expect(h.transport.of("response.create")).toHaveLength(1);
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
      h.speak("item_10", "Stop.");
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

  describe("whether a turn is answered", () => {
    /** Voice says something long, all of it generated and none of it played yet. */
    const talk = (h: ReturnType<typeof harness>, words = "There is no open question.") => {
      const item = { response_id: "resp_1", item_id: "item_9" };
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      h.transport.emit(audioDelta(5_000));
      h.transport.emit({
        type: "response.output_audio_transcript.done",
        ...item,
        transcript: words,
      });
      h.transport.emit({ type: "response.output_audio.done", ...item });
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "completed" } });
      h.captions.length = 0;
    };
    const played = (h: ReturnType<typeof harness>) =>
      h.session.played({ id: "a1", ms: 5_000, drained: true });
    const asked = (h: ReturnType<typeof harness>) => h.transport.of("response.create").length;
    const deleted = (h: ReturnType<typeof harness>) =>
      h.transport.of("conversation.item.delete").map(({ item_id }) => item_id);

    it.each([
      ["a sound without words", ""],
      ["a sound whose transcript failed", undefined],
      ["its own words", "Open."],
      ["its own sentence", "There is no open question."],
      ["its own words garbled", "Beautiful."],
      ["a stray phrase", "Good morning."],
      ["a yes to nothing it asked", "Sure."],
      ["its own sentence garbled", "There is open a question now."],
    ])("neither cuts voice for %s, nor answers or shows it", async (_, text) => {
      const events: VoiceMeasureEvent[] = [];
      const h = harness({ observe: (event) => events.push(event), cutOnSound: () => false });
      await h.live();
      talk(h);
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
      h.transport.emit({
        type: "conversation.item.input_audio_transcription.delta",
        item_id: "u1",
        delta: text ?? "",
      });
      h.transcribe("u1", text);
      expect(h.flushes).toEqual([]);
      expect(deleted(h)).toEqual(["u1"]);
      played(h);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(asked(h)).toBe(0);
      expect(h.captions).toEqual([]);
      expect(h.session.view().state).toBe("listening");
      expect(events.filter(({ type }) => type === "ignored")).toHaveLength(1);
    });

    it.each(["Yes.", "Okay.", "Go ahead.", "The second one."])(
      "answers %s over voice once it has finished",
      async (text) => {
        const h = harness();
        await h.live();
        talk(h, "Yes or no: the first one, or the other?");
        h.speak("u1", text);
        expect(h.flushes).toEqual([]);
        expect(asked(h)).toBe(0);
        played(h);
        expect(asked(h)).toBe(1);
        expect(h.captions).toMatchObject([{ role: "user", text }]);
      },
    );

    it("still takes a request made mostly of voice's words, where it hears itself", async () => {
      const h = harness({ cutOnSound: () => false });
      await h.live();
      talk(h, "The billing thread waits for you to say yes.");
      h.speak("u1", "Tell the billing thread to go ahead.");
      expect([h.flushes, asked(h)]).toEqual([["barge-in"], 1]);
    });

    it("answers any short words over voice where it can't hear itself, once it has finished", async () => {
      const h = harness();
      await h.live();
      talk(h, "Open one, or open two?");
      // Voice may have read that option out.
      h.speak("u1", "Open one.");
      expect([h.flushes, deleted(h), asked(h)]).toEqual([[], [], 0]);
      h.speak("echo", "Open one or open two.");
      expect([h.flushes, deleted(h)]).toEqual([[], ["echo"]]);
      h.speak("u2", "Please open number two.");
      expect(h.flushes).toEqual(["barge-in"]);
      expect(asked(h)).toBe(1);
    });

    it("cuts voice for long sound before its words arrive, unless told that it may hear itself", async () => {
      for (const cutOnSound of [undefined, false]) {
        const h = harness(cutOnSound === undefined ? {} : { cutOnSound: () => cutOnSound });
        await h.live();
        talk(h);
        h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
        // 800 ms of sound, and the 500 ms of silence before the server would report a stop.
        await vi.advanceTimersByTimeAsync(1_299);
        expect(h.flushes).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(h.flushes).toEqual(cutOnSound === false ? [] : ["barge-in"]);
        h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
        expect(asked(h)).toBe(0);
        h.transcribe("u1", "Tell me about the laptop.");
        expect(h.flushes).toEqual(["barge-in"]);
        expect(asked(h)).toBe(1);
      }
    });

    it("answers a turn begun in quiet once its words arrive, or fail, or are overdue", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      h.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
      expect(asked(h)).toBe(0);
      h.transcribe("u1", "Beautiful.");
      expect(asked(h)).toBe(1);

      const failed = harness();
      await failed.live();
      failed.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      failed.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
      failed.transcribe("u1", undefined);
      expect(asked(failed)).toBe(1);

      const late = harness();
      await late.live();
      late.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "u1" });
      late.transport.emit({ type: "input_audio_buffer.speech_stopped", item_id: "u1" });
      await vi.advanceTimersByTimeAsync(1_499);
      expect(asked(late)).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(asked(late)).toBe(1);
      // Answered already, so only its caption is left to show.
      late.transcribe("u1", "Beautiful.");
      expect(asked(late)).toBe(1);
      expect(late.captions).toMatchObject([{ text: "Beautiful." }]);
    });

    it("isn't left silent by a turn whose stop never comes, or a refusal after the end it waits for", async () => {
      const h = harness();
      await h.live();
      h.transport.emit({ type: "input_audio_buffer.speech_started", item_id: "lost" });
      h.speak("u1", "What is waiting?");
      expect(asked(h)).toBe(0);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(asked(h)).toBe(1);

      const { event_id } = h.transport.of("response.create")[0]!;
      const code = "conversation_already_has_active_response";
      h.transport.emit({ type: "error", error: { code, event_id } });
      expect(asked(h)).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(asked(h)).toBe(2);
    });

    it("keeps a request apart from the next one when a response ends without its ID", async () => {
      const h = harness();
      await h.live();
      h.speak("u1", "Send it.");
      h.transport.emit({ type: "response.done", response: { status: "cancelled" } });
      h.speak("u2", "Wait, don't send it.");
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "take_action",
        arguments: "{}",
      });
      expect(h.calls).toMatchObject([{ turn: undefined }]);
    });

    it("gives a sound without words in quiet no answer, and asks again for the reply it stopped", async () => {
      const h = harness();
      await h.live();
      h.speak("noise", "");
      expect([asked(h), deleted(h), h.captions]).toEqual([0, ["noise"], []]);
      expect(h.session.view().state).toBe("listening");

      h.speak("u1", "What is waiting?");
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      h.speak("typing", "");
      expect(h.transport.of("response.cancel")).toHaveLength(1);
      expect(asked(h)).toBe(2);
      // It isn't his words, but nor may an act go for the ones before it.
      expect(h.session.currentTurn()).toMatchObject({ id: "typing", ignored: true });
      expect(await h.session.latestUserTurn()).toBeUndefined();
    });

    it("leaves um and hmm unanswered in the conversation, but takes mm-hmm as a yes", async () => {
      const h = harness();
      await h.live();
      h.speak("u1", "Um.");
      expect([asked(h), deleted(h)]).toEqual([0, []]);
      expect(h.captions).toMatchObject([{ text: "Um." }]);
      talk(h);
      h.speak("u2", "Uh, hmm.");
      expect([h.flushes, deleted(h)]).toEqual([[], []]);
      h.speak("u3", "Mm-hmm.");
      expect(asked(h)).toBe(0);
      played(h);
      expect(asked(h)).toBe(1);
    });

    it("says nothing and asks for nothing more after stay_silent", async () => {
      const h = harness();
      await h.live();
      h.speak("u1", "And now the weather.");
      h.transport.emit({ type: "response.created", response: { id: "resp_1" } });
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "stay_silent",
        arguments: "{}",
      });
      h.transport.emit({ type: "response.done", response: { id: "resp_1", status: "completed" } });
      h.calls[0]?.resolve({ silent: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(h.transport.of("conversation.item.create")).toHaveLength(1);
      expect(asked(h)).toBe(1);
      expect(h.outputs).toEqual([]);
      expect(h.session.view().state).toBe("listening");
    });

    it("greets once as it connects, unasked and without tools", async () => {
      const h = harness();
      await h.live(false);
      expect(h.transport.of("response.create")).toMatchObject([
        { response: { tool_choice: "none", instructions: expect.stringContaining("Greet him") } },
      ]);
      talk(h, "Hi Thomas, I'm here.");
      // No turn of his began it.
      h.transport.emit({
        type: "response.function_call_arguments.done",
        response_id: "resp_1",
        call_id: "call_1",
        name: "get_attention",
        arguments: "{}",
      });
      expect(h.calls[0]?.turn).toBeUndefined();
      played(h);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(asked(h)).toBe(1);
    });

    it("takes his words over the greeting like words over any reply, and answers him instead before it", async () => {
      const over = harness();
      await over.live(false);
      talk(over, "Hi Thomas, I'm here.");
      over.speak("echo", "Thomas.");
      expect([over.flushes, deleted(over)]).toEqual([[], ["echo"]]);
      over.speak("u1", "Wait.");
      expect(over.flushes).toEqual(["barge-in"]);
      expect(over.transport.of("response.create")[1]).not.toHaveProperty("response");

      for (const [text, greets] of [
        ["What is waiting?", false],
        ["", true],
      ] as const) {
        const h = harness();
        await h.live(false);
        h.speak("u1", text);
        // The first is cancelled as it begins, unheard.
        h.transport.emit({ type: "response.created", response: { id: "resp_0" } });
        expect(asked(h)).toBe(2);
        expect("response" in h.transport.of("response.create")[1]!).toBe(greets);
      }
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
        { type: "response.create", event_id: "voice_create_2" },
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

    it("keeps a note queued for quiet across the idle deadline", async () => {
      const h = harness();
      await h.live();
      await vi.advanceTimersByTimeAsync(119_500);
      h.session.note("An answer just arrived.");
      await vi.advanceTimersByTimeAsync(2_000);
      expect(h.session.view().state).not.toBe("idle");
      expect(JSON.stringify(h.transport.of("conversation.item.create"))).toContain(
        "An answer just arrived.",
      );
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
