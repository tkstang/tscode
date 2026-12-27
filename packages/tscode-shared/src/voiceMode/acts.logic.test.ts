import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { VoiceActs, type SendResult } from "./acts.logic.ts";
import type { VoiceActRequest } from "./intents.logic.ts";

const TARGET = { environmentId: "studio", threadId: "retry" };
const REPLY: VoiceActRequest = { kind: "reply", target: TARGET, text: "Use exponential backoff." };
const OWNER = {};
const SETTLE: VoiceActRequest = { kind: "settle", target: TARGET };

function setup(results: SendResult[] = [], refusal?: string) {
  const sent: VoiceActRequest[] = [];
  const notes: string[] = [];
  const launched: { threadId: string; skill: string | undefined; owner: object | undefined }[] = [];
  const watched: unknown[] = [];
  const acts = new VoiceActs(
    {
      refusal: () => refusal,
      send: async (request) => {
        sent.push(request);
        return results.shift() ?? { outcome: "sent" };
      },
    },
    (request) => `${request.kind} on Retry`,
    {
      note: (text, owner) => notes.push(owner === OWNER ? `${text} [owner]` : text),
      changed: () => {},
      launched: (launch, owner) =>
        launched.push({ threadId: launch.threadId, skill: launch.skill, owner }),
      tellWhenDone: (watch) => watched.push(watch),
    },
  );
  return { acts, sent, notes, launched, watched };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("voice acts", () => {
  it("sends a reply at once, and the same words again only after 10 seconds", async () => {
    const { acts, sent } = setup();
    expect(await acts.submitConfirmed(REPLY)).toEqual({ ok: true, kind: "reply, sending now" });
    expect(sent).toEqual([REPLY]);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(acts.views()).toMatchObject([{ state: "sent" }]);
    // However many others went since.
    for (const text of ["One.", "Two.", "Three."]) await acts.submitConfirmed({ ...REPLY, text });
    expect(await acts.submitConfirmed({ ...REPLY, kind: "steer" })).toEqual({
      ok: false,
      code: "already-done",
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await acts.submitConfirmed(REPLY)).toMatchObject({ ok: true });
    expect(sent).toHaveLength(5);
  });

  it("watches a sent act only when Thomas asked to be told, and only once T3 has it", async () => {
    const { acts, watched } = setup([
      { outcome: "sent", messageId: "msg-1" },
      { outcome: "sent", messageId: "msg-2" },
      { outcome: "sent", messageId: "msg-3" },
      { outcome: "unknown" },
      { outcome: "sent", runOrdinal: 4 },
    ]);
    const act = async (request: VoiceActRequest) => {
      const result = await acts.submitConfirmed(request);
      // Long enough that the same words count as asked for again.
      await vi.advanceTimersByTimeAsync(10_000);
      return result;
    };
    await act(REPLY);
    expect(watched).toEqual([]);
    expect(await act({ ...REPLY, tellWhenDone: true })).toMatchObject({
      kind: "reply, sending now; a system note will come when it is done",
    });
    await act({ ...REPLY, kind: "steer", tellWhenDone: true });
    await act({ ...REPLY, tellWhenDone: true });
    await act({
      kind: "answer",
      target: TARGET,
      requestId: "req-1",
      signature: "s",
      answers: {},
      tellWhenDone: true,
    });
    expect(watched).toEqual([
      { ...TARGET, messageId: "msg-2" },
      { ...TARGET, messageId: "msg-3" },
      { ...TARGET, ordinal: 4, answered: "req-1" },
    ]);
  });

  it("reports a sent answer that has no way to track completion", async () => {
    const { acts, watched, notes } = setup([{ outcome: "sent" }]);
    await acts.submitConfirmed({
      kind: "answer",
      target: TARGET,
      requestId: "req-1",
      signature: "s",
      answers: {},
      tellWhenDone: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(watched).toEqual([]);
    expect(notes[0]).toMatch(/answer was sent.*cannot watch/i);
  });

  it("names the session that asked when a message fails, so a later one isn't told", async () => {
    const { acts, notes } = setup([{ outcome: "refused", code: "gone" }, { outcome: "unknown" }]);
    await acts.submitConfirmed(REPLY, OWNER);
    await acts.submitConfirmed({ ...REPLY, text: "And another." }, OWNER);
    await vi.advanceTimersByTimeAsync(0);
    expect(notes).toEqual([
      expect.stringMatching(/^Not sent: .*\[owner\]$/u),
      expect.stringMatching(/^It's unknown .*\[owner\]$/u),
    ]);
  });

  it("hands on a new thread that left the page, sent or maybe, but not one refused", async () => {
    const run = (skill?: string): VoiceActRequest => ({
      kind: "launch",
      environmentId: "studio",
      projectId: "stoa",
      title: "Debrief",
      prompt: "/debrief",
      modelSelection: { instanceId: "claude", model: "claude-opus-5-5" } as never,
      runtimeMode: "full-access",
      ...(skill === undefined ? {} : { skill }),
    });
    const { acts, launched } = setup([
      { outcome: "sent", threadId: "a" },
      { outcome: "unknown", threadId: "b" },
      { outcome: "refused", code: "nope" },
      { outcome: "sent", threadId: "d" },
    ]);
    const owner = {};
    for (const request of [run("debrief"), run("debrief"), run("debrief"), run()]) {
      await acts.submitConfirmed(request, owner);
      await vi.advanceTimersByTimeAsync(12_000);
    }
    expect(launched).toEqual([
      { threadId: "a", skill: "debrief", owner },
      { threadId: "b", skill: "debrief", owner },
      { threadId: "d", skill: undefined, owner },
    ]);
  });

  it("reports an unknown outcome and never resends it", async () => {
    const { acts, sent, notes } = setup([{ outcome: "unknown" }, { outcome: "unknown" }]);
    expect(await acts.submitConfirmed(SETTLE)).toEqual({ ok: "unknown", kind: "settle" });
    await acts.submitConfirmed(REPLY);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([SETTLE, REPLY]);
    expect(notes.at(-1)).toContain("unknown whether T3 received this");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(2);
  });

  it("treats a throw while sending as unknown, and a refusal as nothing sent", async () => {
    const throwing = new VoiceActs(
      {
        refusal: () => undefined,
        send: async () => {
          throw new Error("socket closed");
        },
      },
      () => "act",
      { note: () => {}, changed: () => {} },
    );
    expect(await throwing.submitConfirmed(SETTLE)).toEqual({ ok: "unknown", kind: "settle" });
    const { acts, sent } = setup([], "not-permitted");
    expect(await acts.submitConfirmed(REPLY)).toEqual({ ok: false, code: "not-permitted" });
    expect(sent).toEqual([]);
  });
});
