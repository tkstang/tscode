// Custom (tkstang/voice): the act gate (Thomas, 2026-12-21: voice acts when he asks, no card).
import { describe, expect, it } from "vite-plus/test";

import { ACTS_PER_TURN, ActGate, type GateProposal, type GateTurn } from "./gate.logic.ts";

interface OperationRequest {
  readonly kind: string;
  readonly text?: string;
}

const REPLY: GateProposal<OperationRequest> = {
  action: "reply",
  request: { kind: "reply", text: "Ship it" },
  readBack: "Reply to Retry webhooks, on Mini: 'Ship it'. Okay to proceed?",
};
const ASKED: GateTurn = { id: "u1", overAssistant: false, notedSince: false };

function setup(result: "sent" | "unknown" | "refused" = "sent") {
  const submitted: OperationRequest[] = [];
  const gate = new ActGate<OperationRequest>({
    submitConfirmed: async (request) => {
      submitted.push(request);
      return result === "sent"
        ? { ok: true, kind: "reply, sending in 2 seconds" }
        : result === "unknown"
          ? { ok: "unknown", kind: "reply" }
          : { ok: false, code: "thread-busy" };
    },
  });
  return { gate, submitted };
}

describe("ActGate", () => {
  it("does exactly the act at once when Thomas's fresh turn asked for it", async () => {
    const { gate, submitted } = setup();
    expect(await gate.act(REPLY, ASKED)).toEqual({
      done: "Reply to Retry webhooks, on Mini: 'Ship it'.",
      status: "reply, sending in 2 seconds",
    });
    expect(submitted).toEqual([REPLY.request]);
  });

  it("never acts without a turn of Thomas's, on one begun over the assistant, or after a system note", async () => {
    const { gate, submitted } = setup();
    expect(await gate.act(REPLY, undefined)).toEqual({ error: "not-asked" });
    // Possibly the assistant's own audio heard back.
    expect(await gate.act(REPLY, { ...ASKED, overAssistant: true })).toEqual({
      error: "not-asked",
    });
    // A note (a skill finishing, a failed send) reached the model since he spoke.
    expect(await gate.act(REPLY, { ...ASKED, notedSince: true })).toEqual({ error: "not-asked" });
    expect(submitted).toEqual([]);
  });

  it("lets one turn cause a few acts, then needs Thomas again", async () => {
    const { gate, submitted } = setup();
    const reply = (text: string) => ({ ...REPLY, request: { kind: "reply", text } });
    expect(await gate.act(REPLY, ASKED)).toHaveProperty("done");
    // The same act again is the model repeating itself.
    expect(await gate.act(REPLY, ASKED)).toEqual({ error: "already-done" });
    for (let at = 1; at < ACTS_PER_TURN; at += 1) {
      expect(await gate.act(reply(`${at}`), ASKED)).toHaveProperty("done");
    }
    expect(await gate.act(reply("more"), ASKED)).toEqual({ error: "too-many-acts" });
    expect(await gate.act(REPLY, { ...ASKED, id: "u2" })).toHaveProperty("done");
    expect(submitted).toHaveLength(ACTS_PER_TURN + 1);
  });

  it("does one act at a time, and the turn that caused it can't also undo it", async () => {
    const release = Promise.withResolvers<void>();
    const gate = new ActGate<OperationRequest>({
      submitConfirmed: async () => {
        await release.promise;
        return { ok: true, kind: "settle, done" };
      },
    });
    const first = gate.act(REPLY, ASKED);
    expect(gate.undoRefusal(undefined)).toBe("act-pending");
    expect(await gate.act(REPLY, ASKED)).toEqual({ error: "act-pending" });
    release.resolve();
    await first;
    expect(gate.undoRefusal("u1")).toBe("proposal-turn");
    expect(gate.undoRefusal("u2")).toBeUndefined();
  });

  it("stops an act when End, a newer turn or a note comes during its last read", async () => {
    const { gate, submitted } = setup();
    let fresh = true;
    const reading = Promise.withResolvers<boolean>();
    const act = gate.act({ ...REPLY, stillValid: () => reading.promise }, ASKED, () => fresh);
    fresh = false;
    reading.resolve(true);
    expect(await act).toEqual({ error: "not-asked" });
    expect(submitted).toEqual([]);
  });

  it("sends nothing when an answer's question changed, and says so", async () => {
    const { gate, submitted } = setup();
    expect(await gate.act({ ...REPLY, stillValid: async () => false }, ASKED)).toEqual({
      error: "question-changed",
    });
    expect(submitted).toEqual([]);
  });

  it("reports an act T3 may or may not have received, and a refusal, without resubmitting", async () => {
    const unknown = setup("unknown");
    expect(await unknown.gate.act(REPLY, ASKED)).toMatchObject({
      unknown: "Reply to Retry webhooks, on Mini: 'Ship it'.",
    });
    expect(unknown.submitted).toHaveLength(1);
    const refused = setup("refused");
    expect(await refused.gate.act(REPLY, ASKED)).toEqual({ error: "thread-busy" });
  });
});
