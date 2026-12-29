// Custom (tkstang/voice): Switchboard exchanges the offer. The page alone carries the call.
import { redact } from "@tscode/shared/voice-mode/redact.logic";
import { voiceUrl } from "@tscode/shared/voice-mode/keyEndpoint.logic";
import {
  CONNECT_TIMEOUT_MS,
  IDLE_END_MS,
  SESSION_LIMIT_MS,
  type VoiceCaption,
  type VoiceStateView,
  type VoiceUnavailableCode,
} from "@tscode/shared/voice-mode/session.logic";
import type { VoiceOnlyCall, VoiceOnlyOptions } from "@tscode/shared/voice-mode/voiceOnly.logic";

const DECLINE =
  "Answer the caller yourself now in your own words. If a fact is missing, say the notes don't say. If asked to send or do something, say this mode only talks and a double tap switches to full voice, where the caller can ask again. Never delegate again.";

type Settings = { readonly endpoint: string; readonly token: string };

async function exchange(
  { endpoint, token }: Settings,
  sdp: string,
  signal: AbortSignal,
): Promise<{ sdp: string } | { code: VoiceUnavailableCode }> {
  const url = voiceUrl(endpoint, "live-call");
  if (!url || !token.trim()) return { code: "voice-not-configured" };
  const body = JSON.stringify({ v: 1, sdp });
  try {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token.trim()}`, "Content-Type": "application/json" },
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT_MS)]),
        body,
      });
      const result: unknown = await response.json().catch(() => null);
      const record =
        typeof result === "object" && result !== null ? (result as Record<string, unknown>) : {};
      switch (response.status) {
        case 200:
          return record.v === 1 && typeof record.sdp === "string" && record.sdp.startsWith("v=0")
            ? { sdp: record.sdp }
            : { code: "voice-only-unavailable" };
        case 401:
          return { code: "voice-token-rejected" };
        case 404:
          return { code: "voice-only-missing" };
        case 429:
          return { code: "voice-daily-limit" };
        case 503:
          if (record.code !== "busy") return { code: "voice-only-unavailable" };
          if (attempt) return { code: "voice-only-busy" };
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 2_000);
            signal.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          });
          break;
        default:
          return {
            code:
              response.status >= 400 && response.status < 500
                ? "voice-endpoint-refused"
                : "voice-only-unavailable",
          };
      }
    }
  } catch {
    return { code: "voice-endpoint-unreachable" };
  }
}

async function offer(peer: RTCPeerConnection, signal: AbortSignal) {
  await peer.setLocalDescription(await peer.createOffer());
  signal.throwIfAborted();
  // There is no second request for late ICE candidates.
  if (peer.iceGatheringState !== "complete") {
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        peer.onicegatheringstatechange = null;
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, 1_500);
      signal.addEventListener("abort", finish);
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState === "complete") finish();
      };
    });
  }
  signal.throwIfAborted();
  return peer.localDescription!.sdp;
}

export function startVoiceOnly(
  options: VoiceOnlyOptions,
  settings: Settings,
  microphone: (signal: AbortSignal) => Promise<MediaStream>,
): VoiceOnlyCall {
  const controller = new AbortController();
  const { signal } = controller;
  let stream: MediaStream | undefined;
  let peer: RTCPeerConnection | undefined;
  let channel: RTCDataChannel | undefined;
  let audio: HTMLAudioElement | undefined;
  let greeting: SpeechSynthesisUtterance | undefined;
  let muted = options.muted;
  let startedAt: string | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let disconnected: ReturnType<typeof setTimeout> | undefined;
  const completed = new Set<string>();
  const partial = new Map<VoiceCaption["role"], VoiceCaption>();
  let sequence = 0;

  function stop() {
    if (signal.aborted) return;
    controller.abort();
    clearTimeout(disconnected);
    clearTimeout(idle);
    clearTimeout(limit);
    if (channel?.readyState === "open") {
      try {
        channel.send(JSON.stringify({ type: "session.close" }));
      } catch {
        // The transport may already have gone away.
      }
    }
    channel?.close();
    peer?.close();
    for (const track of stream?.getTracks() ?? []) track.stop();
    audio?.pause();
    if (audio) audio.srcObject = null;
    if (greeting) speechSynthesis.cancel();
    for (const line of partial.values())
      options.caption({ ...line, text: redact(line.text, 4_000), final: true });
  }

  function finish(state: VoiceStateView) {
    if (signal.aborted) return;
    stop();
    options.state(state);
  }
  function fail(code: VoiceUnavailableCode = "voice-socket-failed") {
    finish({ state: "unavailable", muted: false, code });
  }
  function activity() {
    clearTimeout(idle);
    idle = setTimeout(() => finish({ state: "idle", muted: false, ended: "idle" }), IDLE_END_MS);
  }
  function publish() {
    if (!startedAt || signal.aborted) return;
    for (const track of stream?.getAudioTracks() ?? []) track.enabled = !muted && !greeting;
    options.state({
      state: greeting || partial.has("assistant") ? "speaking" : "listening",
      startedAt,
      muted,
    });
  }

  function greet(title?: string) {
    const text = title ? `Let's talk about ${title}.` : "Hi, I'm here. No thread is open.";
    options.caption({ role: "assistant", id: "greeting", text, final: true });
    // Context appends don't trigger speech. Keep the title on-device and out of the microphone.
    const synth = globalThis.speechSynthesis;
    const voice = synth?.getVoices().find((v) => v.localService && v.lang.startsWith("en"));
    if (voice && !synth.speaking && !synth.pending && !synth.paused) {
      greeting = new SpeechSynthesisUtterance(text);
      greeting.voice = voice;
      greeting.onend = greeting.onerror = () => {
        greeting = undefined;
        publish();
      };
      synth.speak(greeting);
    }
    publish();
  }

  async function ready() {
    const { text: note, title } = await options.note;
    if (signal.aborted) return;
    for (let i = 0; i < note.length; i += 500) {
      channel!.send(
        JSON.stringify({
          type: "session.context.append",
          content: [{ type: "input_text", text: note.slice(i, i + 500) }],
        }),
      );
    }
    clearTimeout(limit);
    startedAt = new Date().toISOString();
    limit = setTimeout(
      () => finish({ state: "idle", muted: false, ended: "time-limit" }),
      SESSION_LIMIT_MS,
    );
    activity();
    greet(title);
  }

  function line(role: VoiceCaption["role"], text: string, final: boolean) {
    activity();
    const previous = partial.get(role);
    const caption = {
      role,
      id: previous?.id ?? String(++sequence),
      text: (final ? text : (previous?.text ?? "") + text).slice(0, 8_000),
      final,
    };
    if (final) partial.delete(role);
    else partial.set(role, caption);
    options.caption({ ...caption, text: redact(caption.text, 4_000) });
    if (!previous || final) publish();
  }

  function message(data: string) {
    if (signal.aborted) return;
    const event = JSON.parse(data) as {
      type: string;
      item?: { id?: unknown; text?: unknown };
      turn?: { id?: unknown; role?: unknown; transcript?: unknown };
    };
    const { item, turn } = event;
    switch (event.type) {
      case "session.started":
        void ready().catch(() => fail());
        break;
      case "delegation.created":
        if (typeof item?.id === "string")
          channel!.send(
            JSON.stringify({
              type: "delegation.context.append",
              delegation_item_id: item.id,
              channel: "speakable",
              content: [{ type: "input_text", text: DECLINE }],
            }),
          );
        break;
      case "turn.done":
        if (
          (turn?.role === "user" || turn?.role === "assistant") &&
          typeof turn.transcript === "string"
        ) {
          if (typeof turn.id === "string") {
            if (completed.has(turn.id)) return;
            completed.add(turn.id);
          }
          line(turn.role, turn.transcript, true);
        }
        break;
      case "input_transcript.added":
      case "output_transcript.added":
        if (typeof item?.text === "string")
          line(event.type === "input_transcript.added" ? "user" : "assistant", item.text, false);
        break;
      case "error":
      case "session.closed":
        fail();
    }
  }

  async function connect() {
    try {
      stream = await microphone(signal);
    } catch (error) {
      fail(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "microphone-denied"
          : "voice-audio-failed",
      );
      return;
    }
    if (signal.aborted) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    // Chromium loads the list asynchronously on the first request.
    globalThis.speechSynthesis?.getVoices();
    const pc = new RTCPeerConnection();
    peer = pc;
    const track = stream.getAudioTracks()[0]!;
    track.enabled = false;
    track.onended = () => fail("voice-audio-failed");
    pc.addTrack(track, stream);
    channel = pc.createDataChannel("oai-events");
    channel.onclose = channel.onerror = () => fail();
    channel.onmessage = ({ data }) => {
      try {
        message(data);
      } catch {
        fail();
      }
    };
    pc.onconnectionstatechange = () => {
      if (signal.aborted) return;
      clearTimeout(disconnected);
      if (pc.connectionState === "disconnected") disconnected = setTimeout(() => fail(), 8_000);
      if (pc.connectionState === "closed" || pc.connectionState === "failed") fail();
    };
    const player = new Audio();
    audio = player;
    pc.ontrack = (event) => {
      if (signal.aborted) return;
      event.track.onended = () => fail();
      player.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      void player.play().catch(() => fail("voice-audio-failed"));
    };
    const sdp = await offer(pc, signal);
    const answer = await exchange(settings, sdp, signal);
    if (signal.aborted) return;
    if ("code" in answer) return fail(answer.code);
    limit = setTimeout(() => fail(), CONNECT_TIMEOUT_MS);
    await pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
  }

  globalThis.addEventListener?.(
    "pagehide",
    () => finish({ state: "idle", muted: false, ended: "window-closed" }),
    { signal },
  );
  void connect().catch(() => fail());
  return {
    stop,
    mute(next) {
      muted = next;
      publish();
    },
  };
}
