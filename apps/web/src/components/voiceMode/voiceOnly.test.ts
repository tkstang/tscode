import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { fakeCall } from "./voiceOnly.fixture";
import { startVoiceOnly } from "./voiceOnly";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function call(
  status = 200,
  code = "",
  note: { text: string; title?: string } = { text: "n".repeat(501), title: "Release notes" },
) {
  const fake = fakeCall(status, code);
  const state = vi.fn();
  const caption = vi.fn();
  const handle = startVoiceOnly(
    {
      state,
      caption,
      muted: false,
      note: Promise.resolve(note),
    },
    { endpoint: "https://example.invalid/base/", token: "test" },
    fake.microphone,
  );
  return { ...fake, handle, state, caption };
}

it("posts just the offer, declines delegations locally and closes even mid-sentence", async () => {
  const h = call();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.route).toHaveBeenCalledWith(
    "https://example.invalid/base/voice/live-call",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ v: 1, sdp: "v=0 offer" }),
      headers: expect.objectContaining({ Authorization: "Bearer test" }),
      redirect: "error",
    }),
  );
  expect(h.peer.createDataChannel).toHaveBeenCalledWith("oai-events");
  expect(h.peer.setRemoteDescription).toHaveBeenCalledWith({ type: "answer", sdp: "v=0 answer" });
  h.peer.ontrack?.({ track: {}, streams: [{}] });
  expect(h.audio.play).toHaveBeenCalledOnce();
  h.emit({ type: "session.started" });
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(299);
  expect(h.sent).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  h.emit({ type: "delegation.created", item: { id: "d1", content: [{ text: "Send it" }] } });
  h.emit({ type: "delegation.created", item: { id: "d2", content: [{ text: "Start a thread" }] } });
  h.emit({ type: "response.function_call_arguments.done", name: "take_action" });
  expect(h.route).toHaveBeenCalledOnce();
  expect(h.sent.map((event) => JSON.parse(event))).toEqual([
    {
      type: "session.context.append",
      channel: "commentary",
      content: [{ type: "input_text", text: "n".repeat(500) }],
    },
    {
      type: "session.context.append",
      channel: "commentary",
      content: [{ type: "input_text", text: "n" }],
    },
    {
      type: "session.context.append",
      channel: "speakable",
      content: [{ type: "input_text", text: expect.stringContaining("Release notes") }],
    },
    ...["d1", "d2"].map((id) => ({
      type: "delegation.context.append",
      channel: "speakable",
      delegation_item_id: id,
      content: [
        {
          type: "input_text",
          text: expect.stringMatching(/suggestion and a reason.*double.tap.*full voice/i),
        },
      ],
    })),
  ]);
  expect(h.track.enabled).toBe(true);
  h.handle.mute(true);
  expect(h.track.enabled).toBe(false);
  h.emit({ type: "input_transcript.added", item: { text: " A" } });
  h.emit({ type: "output_transcript.added", item: { text: "B" } });
  h.emit({ type: "turn.done", turn: { role: "user", transcript: "A!", id: "1" } });
  h.emit({ type: "output_transcript.added", item: { text: "C" } });
  h.handle.stop();
  expect(h.caption).toHaveBeenCalledWith({
    id: h.caption.mock.calls[0]![0].id,
    role: "user",
    text: "A!",
    final: true,
  });
  expect(h.caption).toHaveBeenCalledWith({
    id: h.caption.mock.calls[1]![0].id,
    role: "assistant",
    text: "BC",
    final: true,
  });
  expect(h.sent.at(-1)).toBe('{"type":"session.close"}');
  expect(h.peer.close).toHaveBeenCalledOnce();
  expect(h.track.stop).toHaveBeenCalledOnce();
  expect(h.audio.pause).toHaveBeenCalledOnce();
});

it.each([
  [400, "voice-endpoint-refused"],
  [404, "voice-only-missing"],
  [502, "voice-only-unavailable"],
  [401, "voice-token-rejected"],
  [429, "voice-daily-limit"],
] as const)("releases the mic and peer on refusal %i", async (status, code) => {
  const h = call(status);
  await vi.advanceTimersByTimeAsync(0);
  expect(h.state).toHaveBeenCalledWith(expect.objectContaining({ state: "unavailable", code }));
  expect(h.track.stop).toHaveBeenCalledOnce();
  expect(h.peer.close).toHaveBeenCalledOnce();
});

it("retries busy once with the same offer, unless already ended", async () => {
  const h = call(503, "busy");
  await vi.advanceTimersByTimeAsync(1999);
  expect(h.route).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(5000);
  expect(h.route).toHaveBeenCalledTimes(2);
  expect(h.route.mock.calls[0]![1].body).toEqual(h.route.mock.calls[1]![1].body);
  expect(h.state).toHaveBeenCalledWith(expect.objectContaining({ code: "voice-only-busy" }));
  const cancelled = call(503, "busy");
  await vi.advanceTimersByTimeAsync(1);
  cancelled.handle.stop();
  await vi.advanceTimersByTimeAsync(3000);
  expect(cancelled.route).toHaveBeenCalledOnce();
  expect(cancelled.track.stop).toHaveBeenCalledOnce();
});

it("ends on silence or a dropped connection, ignoring late events", async () => {
  const quiet = call();
  await vi.advanceTimersByTimeAsync(0);
  quiet.emit({ type: "session.started" });
  await vi.advanceTimersByTimeAsync(119_000);
  quiet.emit({ type: "input_transcript.added", item: { text: "Hello" } });
  await vi.advanceTimersByTimeAsync(119_999);
  expect(quiet.peer.close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(quiet.state).toHaveBeenLastCalledWith(expect.objectContaining({ ended: "idle" }));
  expect(quiet.peer.close).toHaveBeenCalledOnce();
  const dropped = call();
  await vi.advanceTimersByTimeAsync(0);
  dropped.channel.onclose?.();
  dropped.emit({ type: "session.started" });
  await vi.advanceTimersByTimeAsync(0);
  expect(dropped.state).toHaveBeenLastCalledWith(
    expect.objectContaining({ code: "voice-socket-failed" }),
  );
  expect(dropped.track.stop).toHaveBeenCalledOnce();
  expect(dropped.caption).not.toHaveBeenCalled();
});

it("stops a microphone that arrives after Cancel without making an offer", async () => {
  const h = call();
  h.handle.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.track.stop).toHaveBeenCalledOnce();
  expect(h.route).not.toHaveBeenCalled();
  expect(h.state).not.toHaveBeenCalled();
});

it("masks and bounds draft, completed and interrupted captions before display or copy", async () => {
  const h = call();
  await vi.advanceTimersByTimeAsync(0);
  const text = "password=hidden " + "x".repeat(5000);
  h.emit({ type: "input_transcript.added", item: { text: "password=hid" } });
  h.emit({ type: "input_transcript.added", item: { text: text.slice(12) } });
  h.emit({ type: "turn.done", turn: { role: "user", transcript: text, id: "1" } });
  h.emit({ type: "output_transcript.added", item: { text } });
  h.handle.stop();
  const lines = h.caption.mock.calls.map(([caption]) => caption.text);
  expect(lines).toHaveLength(5);
  for (const line of lines) {
    expect(line).toContain("password=•••");
    expect(line).not.toContain("hidden");
    expect(line.length).toBeLessThanOrEqual(4000);
  }
});

it("keeps emoji whole at a note boundary and greets without claiming no thread is open", async () => {
  const text = "n".repeat(499) + "🌱x";
  const h = call(200, "", { text });
  await vi.advanceTimersByTimeAsync(0);
  h.emit({ type: "session.started" });
  await vi.advanceTimersByTimeAsync(300);
  const parts = h.sent.map((event) => JSON.parse(event).content[0].text);
  expect(parts.slice(0, 2)).toEqual(["n".repeat(499), "🌱x"]);
  expect(parts[2]).toContain("no thread notes");
});

it("cancels a pending greeting on End", async () => {
  const h = call();
  await vi.advanceTimersByTimeAsync(0);
  h.emit({ type: "session.started" });
  await vi.advanceTimersByTimeAsync(100);
  h.handle.stop();
  await vi.advanceTimersByTimeAsync(300);
  expect(h.sent.at(-1)).toBe('{"type":"session.close"}');
});

it("allows eight seconds for a disconnect to recover and fails immediately on peer failure", async () => {
  const h = call();
  await vi.advanceTimersByTimeAsync(0);
  h.emit({ type: "session.started" });
  await vi.advanceTimersByTimeAsync(0);
  const change = (state: string) => {
    h.peer.connectionState = state;
    h.peer.onconnectionstatechange?.();
  };
  change("disconnected");
  await vi.advanceTimersByTimeAsync(7999);
  change("connected");
  await vi.advanceTimersByTimeAsync(1);
  expect(h.peer.close).not.toHaveBeenCalled();
  change("disconnected");
  await vi.advanceTimersByTimeAsync(8000);
  expect(h.peer.close).toHaveBeenCalledOnce();
  const failed = call();
  await vi.advanceTimersByTimeAsync(0);
  failed.peer.connectionState = "failed";
  failed.peer.onconnectionstatechange?.();
  expect(failed.peer.close).toHaveBeenCalledOnce();
});
