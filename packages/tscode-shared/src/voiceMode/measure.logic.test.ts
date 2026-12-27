import { describe, expect, it } from "vite-plus/test";

import { SessionMeasure } from "./measure.logic.ts";

const ENDED = {
  type: "ended",
  reason: "button",
  seconds: 61.4,
  usd: 0.123456,
  microphoneMs: 45_400,
} as const;

describe("a session's measurements", () => {
  it("sums up one session, and starts the next from nothing", () => {
    const measure = new SessionMeasure(() => Date.parse("2026-12-24T18:00:00.000Z"));
    measure.observe({ type: "started" });
    measure.observe({ type: "step", step: "key", ms: 320.4 });
    measure.observe({ type: "model", model: "gpt-realtime-2.1" });
    measure.observe({ type: "turn", overAssistant: false });
    measure.observe({ type: "turn", overAssistant: true });
    measure.observe({ type: "ignored" });
    for (const ms of [900, 300, 500, 700]) measure.observe({ type: "reply", ms, afterTool: false });
    measure.observe({ type: "reply", ms: 2_000, afterTool: true });
    measure.observe({ type: "tool", name: "take_action", ms: 40 });
    measure.observe({ type: "tool", name: "take_action", ms: 60, code: "not-asked" });
    measure.observe({
      type: "usage",
      usage: {
        input_token_details: {
          audio_tokens: 100,
          text_tokens: 50,
          cached_tokens_details: { audio_tokens: 80, text_tokens: 20 },
        },
        output_token_details: { audio_tokens: 30, text_tokens: 5 },
      },
    });
    expect(measure.observe(ENDED)).toEqual({
      v: 1,
      startedAt: "2026-12-24T18:00:00.000Z",
      model: "gpt-realtime-2.1",
      ended: "button",
      seconds: 61,
      startMs: { key: 320 },
      turns: 2,
      turnsOverAssistant: 1,
      turnsIgnored: 1,
      replyMs: {
        direct: { count: 4, medianMs: 500, p90Ms: 900, maxMs: 900 },
        afterTool: { count: 1, medianMs: 2_000, p90Ms: 2_000, maxMs: 2_000 },
      },
      tools: {
        take_action: { count: 2, medianMs: 40, p90Ms: 60, maxMs: 60, errors: { "not-asked": 1 } },
      },
      responses: 1,
      tokens: {
        audioIn: 100,
        audioInCached: 80,
        textIn: 50,
        textInCached: 20,
        audioOut: 30,
        textOut: 5,
      },
      usd: 0.1235,
      microphoneSeconds: 45,
    });
    measure.observe({ type: "started" });
    expect(measure.observe(ENDED)).toMatchObject({
      turns: 0,
      turnsIgnored: 0,
      responses: 0,
      tools: {},
      replyMs: {},
    });
  });

  it("keeps no text the key endpoint gives as a model", () => {
    const measure = new SessionMeasure();
    measure.observe({ type: "started" });
    measure.observe({ type: "model", model: "Payroll, or a credential" });
    expect(measure.observe(ENDED)?.model).toBe("unknown");
  });

  it("counts an error that isn't a closed code without keeping its words", () => {
    const measure = new SessionMeasure();
    measure.observe({ type: "started" });
    measure.observe({ type: "tool", name: "get_activity", ms: 1, code: "Couldn't read Payroll" });
    expect(measure.observe(ENDED)?.tools.get_activity?.errors).toEqual({ other: 1 });
  });
});
