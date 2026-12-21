import { describe, expect, it } from "vite-plus/test";

import { isCancel, isEcho, isSend, normalizeSpoken, numberWords } from "./readback.logic";

// Spoken words: normalization, the send and cancel phrases, and the echo rule.

describe("normalizeSpoken", () => {
  it("folds case, punctuation, spacing and numbers into words", () => {
    expect(normalizeSpoken("  Reply to Retry: 'Cap it at 10 minutes.'  ")).toBe(
      "reply to retry cap it at ten minutes",
    );
    expect(normalizeSpoken("2,000 or 2000 tries")).toBe("two thousand or two thousand tries");
    expect(normalizeSpoken("claude-opus-5-5")).toBe("claude opus five five");
    expect(normalizeSpoken("Opus 5.5")).toBe("opus five point five");
    expect(normalizeSpoken("Okay — to proceed?")).toBe("okay to proceed");
  });

  it("spells numbers", () => {
    expect(numberWords("0")).toBe("zero");
    expect(numberWords("15")).toBe("fifteen");
    expect(numberWords("42")).toBe("forty two");
    expect(numberWords("100")).toBe("one hundred");
    expect(numberWords("1999")).toBe("one thousand nine hundred ninety nine");
    expect(numberWords("3000000")).toBe("three million");
    expect(numberWords("12345678901234")).toBe(
      "one two three four five six seven eight nine zero one two three four",
    );
  });
});

describe("card words", () => {
  it("sends on a whole send phrase, however it's punctuated", () => {
    for (const utterance of [
      "Send it.",
      "send",
      "Yeah, send it.",
      "yes",
      "Yep!",
      "Okay, send it now.",
      "sure, go ahead",
      "Yes, please.",
      "please send it",
      "do it",
      "Sounds good, send it.",
    ]) {
      expect(isSend(utterance)).toBe(true);
    }
  });

  it("never sends on a question, a hedge, a soft lead alone or a send inside a sentence", () => {
    for (const utterance of [
      "did you say yes",
      "should I send it",
      "yes, but wait",
      "don't send it",
      "send it to someone else",
      "okay",
      "sure",
      "sounds good",
      "yes yes",
      "no",
      "",
    ]) {
      expect(isSend(utterance)).toBe(false);
    }
  });

  it("declines on a whole no, and on nothing else", () => {
    for (const utterance of ["No.", "No, don't send it.", "cancel that", "never mind", "stop"]) {
      expect(isCancel(utterance)).toBe(true);
    }
    for (const utterance of ["no problem, send it", "wait", "not now, maybe later", "yes"]) {
      expect(isCancel(utterance)).toBe(false);
    }
  });

  it("treats words that all appear in order in what the assistant said as echo", () => {
    const said = "Here's the reply to Deploys. Send it when you're ready.";
    expect(isEcho("send it", said)).toBe(true);
    expect(isEcho("Send it.", said)).toBe(true);
    expect(isEcho("it send", said)).toBe(false);
    expect(isEcho("yeah send it", said)).toBe(false);
    expect(isEcho("send it", "")).toBe(false);
  });

  it("says a leading zero digit by digit, so 001 and 1 differ", () => {
    expect(normalizeSpoken("Build 001")).toBe("build zero zero one");
    expect(normalizeSpoken("Build 1")).toBe("build one");
  });
});
