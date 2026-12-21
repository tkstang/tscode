// Custom (tkstang/voice): the confirmation gate, which sends an on-screen card (Thomas, 2026-12-21).
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { CONFIRM_GUARD_MS, CONFIRM_TIMEOUT_MS, ConfirmGate, type GateProposal } from "./gate.logic";

interface OperationRequest {
  readonly kind: string;
  readonly text?: string;
  readonly target: { readonly environmentId: string; readonly threadId: string };
}
type Proposal = GateProposal<OperationRequest>;

// The gate on its own: a stub submitter, a manual clock and fake timers. Nothing reaches T3.

const SETTLE: OperationRequest = {
  kind: "settle",
  target: { environmentId: "env-mini", threadId: "thread-1" },
};
const PROPOSAL: Proposal = {
  action: "settle",
  request: SETTLE,
  readBack: "Settle Retry webhooks, on Mini. Okay to proceed?",
  card: { title: "Settle Retry webhooks", where: "on Mini" },
};
const REPLY: Proposal = {
  action: "reply",
  request: { ...SETTLE, kind: "reply", text: "Ship it" },
  readBack: "Reply to Retry webhooks, on Mini: 'Ship it'. Okay to proceed?",
  card: { title: "Reply to Retry webhooks", where: "on Mini", body: "Ship it" },
};
const SAID = "Here's the reply to Retry webhooks. Send it when you're ready.";

function setup(submit: GateProposal<OperationRequest>["request"][] = []) {
  let now = 1_000;
  const notes: string[] = [];
  const gate = new ConfirmGate<OperationRequest>(
    {
      submitConfirmed: (request) => {
        submit.push(request);
        return Promise.resolve({ ok: true, kind: request.kind });
      },
    },
    { now: () => now },
  );
  gate.attach({ note: (text) => notes.push(text), changed: () => {} });
  const advance = async (ms: number) => {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
  };
  /** One input turn starting `after` ms from now, transcribed as `text`. */
  const turn = async (
    id: string,
    after: number,
    text: string,
    over: { readonly overAssistant?: boolean; readonly said?: string } = {},
  ) => {
    await advance(after);
    gate.speechStarted(id, now, undefined, over.overAssistant ?? false);
    gate.transcription(id, text, over.said ?? "");
    await gate.settled();
  };
  return { gate, submitted: submit, notes, advance, turn, now: () => now };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ConfirmGate", () => {
  it("sends exactly the proposed request when Thomas says to while the card is up", async () => {
    const { gate, submitted, notes, turn } = setup();
    expect(gate.propose(REPLY)).toEqual({ proposal: "p1", onScreen: REPLY.readBack });
    expect(gate.confirming()).toBe(true);
    await turn("u1", 2_000, "Yeah, send it.");
    expect(submitted).toEqual([REPLY.request]);
    expect(gate.open()).toBe(false);
    expect(notes.at(-1)).toContain("Thomas confirmed it");
  });

  it("sends on the card's Send button at once, and only once", async () => {
    const { gate, submitted } = setup();
    gate.propose(REPLY);
    expect(gate.confirm()).toBe(true);
    expect(gate.confirm()).toBe(false);
    await gate.settled();
    expect(submitted).toEqual([REPLY.request]);
  });

  it("never sends with a turn that began before the card, or inside the guard after it", async () => {
    const { gate, submitted, turn, now } = setup();
    // Begun before the proposal: a yes to something else.
    gate.speechStarted("before", now());
    gate.propose(REPLY);
    gate.transcription("before", "yes");
    await turn("soon", CONFIRM_GUARD_MS - 1, "send it");
    expect(submitted).toEqual([]);
    expect(gate.open()).toBe(true);
  });

  it("ignores its own words heard back: a send phrase over the assistant, in its words, leaves the card up", async () => {
    const { gate, submitted, turn } = setup();
    gate.propose(REPLY);
    await turn("echo", 1_000, "Send it.", { overAssistant: true, said: SAID });
    expect(submitted).toEqual([]);
    expect(gate.open()).toBe(true);
    // Said again once the assistant is quiet, it sends.
    await turn("u2", 1_000, "Send it.", { overAssistant: false, said: SAID });
    expect(submitted).toEqual([REPLY.request]);
  });

  it("sends when Thomas talks over the assistant with words it didn't say", async () => {
    const { submitted, gate, turn } = setup();
    gate.propose(REPLY);
    await turn("u1", 1_000, "Yeah, send it.", { overAssistant: true, said: SAID });
    expect(submitted).toEqual([REPLY.request]);
  });

  it("treats a turn of unknown footing as over the assistant", async () => {
    const { gate, submitted, advance, now } = setup();
    gate.propose(REPLY);
    await advance(1_000);
    gate.speechStarted("u1", now());
    gate.transcription("u1", "send it", SAID);
    await gate.settled();
    expect(submitted).toEqual([]);
  });

  it("keeps the card up through conversation, and closes it on a no", async () => {
    const { gate, submitted, notes, turn } = setup();
    gate.propose(REPLY);
    await turn("u1", 1_000, "What does it say again?");
    expect(gate.open()).toBe(true);
    await turn("u2", 1_000, "No, don't send it.");
    expect(gate.open()).toBe(false);
    expect(submitted).toEqual([]);
    expect(notes.at(-1)).toContain("nothing was sent");
  });

  it("expires when its time runs out, and by the onset even if the timer hasn't run", async () => {
    const { gate, submitted, notes, advance } = setup();
    gate.propose(REPLY);
    await advance(CONFIRM_TIMEOUT_MS);
    expect(gate.open()).toBe(false);
    expect(notes.at(-1)).toContain("timed out");

    let now = 0;
    const late = new ConfirmGate<OperationRequest>(
      { submitConfirmed: async (request) => (submitted.push(request), { ok: true, kind: "x" }) },
      { now: () => now },
    );
    late.propose(REPLY);
    now = CONFIRM_TIMEOUT_MS + 1;
    late.speechStarted("u1", now, now, false);
    late.transcription("u1", "send it");
    await late.settled();
    expect(submitted).toEqual([]);
    expect(late.open()).toBe(false);
  });

  it("takes the send away from a turn when another begins before it's transcribed", async () => {
    const { gate, submitted, advance, now } = setup();
    gate.propose(REPLY);
    await advance(1_000);
    gate.speechStarted("u1", now(), undefined, false);
    await advance(500);
    gate.speechStarted("u2", now(), undefined, false);
    gate.transcription("u1", "send it");
    gate.transcription("u2", "hold on");
    await gate.settled();
    expect(submitted).toEqual([]);
    expect(gate.open()).toBe(true);
  });

  it("never sends a new card with a turn bound to the card it replaced", async () => {
    const { gate, submitted, advance, now } = setup();
    gate.propose(PROPOSAL);
    await advance(1_000);
    gate.speechStarted("u1", now(), undefined, false);
    expect(gate.propose(REPLY)).toEqual({ proposal: "p2", onScreen: REPLY.readBack });
    gate.transcription("u1", "send it");
    await gate.settled();
    expect(submitted).toEqual([]);
    expect(gate.presentation()?.card).toEqual(REPLY.card);
  });

  it("can't send with a turn whose transcription failed", async () => {
    const { gate, submitted, advance, now } = setup();
    gate.propose(REPLY);
    await advance(1_000);
    gate.speechStarted("u1", now(), undefined, false);
    gate.transcriptionFailed("u1");
    gate.transcription("u1", "send it");
    await gate.settled();
    expect(submitted).toEqual([]);
  });

  it("Esc cancels the card", () => {
    const { gate, submitted, notes } = setup();
    gate.propose(REPLY);
    expect(gate.cancel()).toBe(true);
    expect(gate.cancel()).toBe(false);
    expect(submitted).toEqual([]);
    expect(notes.at(-1)).toContain("cancelled");
  });

  it("says an act whose delivery is unknown wasn't refused, and never resubmits it", async () => {
    let calls = 0;
    const notes: string[] = [];
    const gate = new ConfirmGate<OperationRequest>({
      submitConfirmed: async (request) => {
        calls += 1;
        return { ok: "unknown", kind: request.kind };
      },
    });
    gate.attach({ note: (text) => notes.push(text), changed: () => {} });
    gate.propose(REPLY);
    gate.confirm();
    await gate.settled();
    expect(calls).toBe(1);
    expect(notes.at(-1)).toContain("unknown whether T3 received it");
    expect(notes.at(-1)).not.toContain("nothing was sent");
  });

  it("sends nothing when an answer's question changed before confirmation", async () => {
    const { gate, submitted, notes } = setup();
    gate.propose({ ...REPLY, stillValid: () => Promise.resolve(false) });
    gate.confirm();
    await gate.settled();
    expect(submitted).toEqual([]);
    expect(notes.at(-1)).toContain("question changed");
  });

  it("opens no card while a confirmation submits, and the confirming turn can't authorize an undo", async () => {
    const validity = Promise.withResolvers<boolean>();
    const submission = Promise.withResolvers<void>();
    const submitted: OperationRequest[] = [];
    let now = 1_000;
    const gate = new ConfirmGate<OperationRequest>(
      {
        submitConfirmed: async (request) => {
          submitted.push(request);
          await submission.promise;
          return { ok: true, kind: request.kind };
        },
      },
      { now: () => now },
    );
    gate.propose({ ...REPLY, stillValid: () => validity.promise });
    now += 1_000;
    gate.speechStarted("confirm", now, undefined, false);
    gate.transcription("confirm", "send it");
    // Refused even before the confirmation's first asynchronous callback runs.
    expect(gate.propose(PROPOSAL)).toEqual({ error: "confirmation-pending" });
    expect(gate.undoRefusal()).toBe("confirmation-pending");
    validity.resolve(true);
    submission.resolve();
    await gate.settled();
    expect(submitted).toEqual([REPLY.request]);
    expect(gate.undoRefusal()).toBe("proposal-turn");
    gate.speechStarted("later-explicit-undo", now + 2_000);
    expect(gate.undoRefusal()).toBeUndefined();
    expect(gate.propose(PROPOSAL)).toEqual({ proposal: "p2", onScreen: PROPOSAL.readBack });
    gate.end();
  });
});
