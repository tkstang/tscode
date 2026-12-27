import { describe, expect, it } from "vite-plus/test";

import { normalizeSpoken, numberWords } from "./readback.logic.ts";

// Spoken words: normalization.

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

describe("numbers", () => {
  it("says a leading zero digit by digit, so 001 and 1 differ", () => {
    expect(normalizeSpoken("Build 001")).toBe("build zero zero one");
    expect(normalizeSpoken("Build 1")).toBe("build one");
  });
});
