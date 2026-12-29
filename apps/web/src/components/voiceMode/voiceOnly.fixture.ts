import { vi } from "vite-plus/test";

export function fakeCall(status = 200, code = "") {
  const sent: string[] = [];
  const channel = {
    readyState: "open",
    send: (text: string) => sent.push(text),
    close: vi.fn(),
    onmessage: undefined as ((event: { data: string }) => void) | undefined,
    onclose: undefined as (() => void) | undefined,
  };
  const peer = {
    createDataChannel: vi.fn(() => channel),
    addTrack: vi.fn(),
    createOffer: async () => ({ type: "offer" }),
    setLocalDescription: async () => {},
    localDescription: { sdp: "v=0 offer" },
    connectionState: "connected",
    onconnectionstatechange: undefined as (() => void) | undefined,
    iceGatheringState: "complete",
    setRemoteDescription: vi.fn(),
    close: vi.fn(),
    ontrack: undefined as ((event: { track: object; streams: object[] }) => void) | undefined,
  };
  const track = { enabled: true, stop: vi.fn() };
  const audio = { pause: vi.fn(), play: vi.fn(async () => {}) };
  vi.stubGlobal("RTCPeerConnection", function () {
    return peer;
  });
  vi.stubGlobal("Audio", function () {
    return audio;
  });
  vi.stubGlobal("speechSynthesis", undefined);
  const route = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json(status === 200 ? { v: 1, sdp: "v=0 answer" } : { code }, { status }),
  );
  vi.stubGlobal("fetch", route);
  const microphone = async () =>
    ({ getTracks: () => [track], getAudioTracks: () => [track] }) as unknown as MediaStream;
  const emit = (event: object) => channel.onmessage?.({ data: JSON.stringify(event) });
  return { microphone, route, emit, sent, channel, peer, track, audio };
}
