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

describe("voice acts (decision V3)", () => {
  it("holds a reply for the undo delay, then sends it once", async () => {
    const { acts, sent } = setup();
    expect(await acts.submitConfirmed(REPLY)).toMatchObject({ ok: true });
    expect(acts.views()).toMatchObject([{ state: "waiting", undoable: true }]);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([REPLY]);
    expect(acts.views()).toMatchObject([{ state: "sent", undoable: false }]);
    expect(await acts.undo()).toEqual({ error: "already-sent" });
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
      expect(watched).toHaveLength(sent);
      await vi.advanceTimersByTimeAsync(2_000);
      sent = watched.length;
      // Long enough that the same words count as asked for again.
      await vi.advanceTimersByTimeAsync(10_000);
      return result;
    };
    let sent = 0;
    await act(REPLY);
    expect(watched).toEqual([]);
    expect(await act({ ...REPLY, tellWhenDone: true })).toMatchObject({
      kind: "reply, sending in 2 seconds; a system note will come when it is done",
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
    await vi.advanceTimersByTimeAsync(2_000);
    expect(watched).toEqual([]);
    expect(notes[0]).toMatch(/answer was sent.*cannot watch/i);
  });

  it("names the session that asked when a held act fails, so a later one isn't told", async () => {
    const { acts, notes } = setup([{ outcome: "refused", code: "gone" }, { outcome: "unknown" }]);
    await acts.submitConfirmed(REPLY, OWNER);
    // The same again while it waits would be a second copy.
    expect(await acts.submitConfirmed(REPLY, OWNER)).toEqual({ ok: false, code: "already-done" });
    await acts.submitConfirmed({ ...REPLY, text: "And another." }, OWNER);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(notes).toEqual([
      expect.stringMatching(/^Not sent: .*\[owner\]$/u),
      expect.stringMatching(/^It's unknown .*\[owner\]$/u),
    ]);
  });

  it("cancels a held act on undo inside the window, so nothing is sent", async () => {
    const { acts, sent } = setup();
    await acts.submitConfirmed(REPLY);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await acts.undo()).toEqual({ undone: "reply", sent: false });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sent).toEqual([]);
    expect(acts.views()).toMatchObject([{ state: "cancelled" }]);
  });

  it("keeps every waiting act cancellable after a later act: voice undo cancels them all, the panel one", async () => {
    const { acts, sent } = setup();
    const owner = {};
    await acts.submitConfirmed(REPLY, owner);
    await acts.submitConfirmed({ ...REPLY, text: "And another." }, owner);
    await acts.submitConfirmed(SETTLE, owner);
    expect(acts.views().map((view) => view.undoable)).toEqual([true, true, true]);
    // The panel's Undo on the first reply cancels only it.
    const [first] = acts.views();
    expect(await acts.undo(undefined, first?.id)).toEqual({ undone: "reply", sent: false });
    // "Undo" by voice cancels what hasn't gone out yet, ahead of reversing the settle.
    expect(await acts.undo(owner)).toEqual({ undone: "reply", sent: false });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sent).toEqual([SETTLE]);
  });

  it("never drops a waiting act from the list, however many acts follow it", async () => {
    const { acts, sent } = setup();
    await acts.submitConfirmed(REPLY);
    for (let at = 0; at < 4; at += 1) await acts.submitConfirmed(SETTLE);
    const [first] = acts.views();
    expect(first).toMatchObject({ state: "waiting", undoable: true });
    expect(await acts.undo(undefined, first?.id)).toEqual({ undone: "reply", sent: false });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sent).not.toContain(REPLY);
  });

  it("sends a state act at once and undoes it with the opposite command", async () => {
    const { acts, sent } = setup();
    expect(await acts.submitConfirmed(SETTLE)).toEqual({ ok: true, kind: "settle, done" });
    expect(await acts.undo()).toEqual({ undone: "settle", sent: true });
    expect(sent).toEqual([SETTLE, { kind: "unsettle", target: TARGET }]);
    expect(await acts.undo()).toEqual({ error: "nothing-to-undo" });
  });

  it("hands on a new thread that left the page, sent or maybe, but not one refused or undone", async () => {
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
    await acts.submitConfirmed(run("debrief"), owner);
    await acts.undo();
    await vi.advanceTimersByTimeAsync(2_000);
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
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toEqual([SETTLE, REPLY]);
    expect(notes.at(-1)).toContain("unknown whether T3 received the reply");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(2);
  });

  it("takes back a settle that still waits on this device, once", async () => {
    const { acts, sent } = setup([{ outcome: "unknown", queued: true }]);
    expect(await acts.submitConfirmed(SETTLE, OWNER)).toEqual({ ok: "unknown", kind: "settle" });
    expect(acts.views()).toMatchObject([{ state: "unknown", undoable: true }]);
    expect(await acts.undo(OWNER)).toEqual({ undone: "settle", sent: true });
    expect(sent).toEqual([SETTLE, { kind: "unsettle", target: TARGET }]);
    expect(acts.views()).toMatchObject([{ state: "undone", undoable: false }]);
    expect(await acts.undo(OWNER)).toEqual({ error: "nothing-to-undo" });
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

  it("lets a session's voice undo reach only its own act, and never offers an uncertain reversal again", async () => {
    const { acts, sent } = setup([{ outcome: "sent" }, { outcome: "unknown" }]);
    const earlier = {};
    const later = {};
    await acts.forSession(earlier).submitConfirmed(SETTLE);
    expect(await acts.undo(later)).toEqual({ error: "nothing-to-undo" });
    expect(await acts.undo(earlier)).toEqual({ error: "undo-unknown" });
    expect(acts.views()).toMatchObject([{ state: "undo-unknown", undoable: false }]);
    expect(await acts.undo()).toEqual({ error: "nothing-to-undo" });
    expect(sent).toEqual([SETTLE, { kind: "unsettle", target: TARGET }]);
  });
});
