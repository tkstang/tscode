// Custom (tkstang/overview-send): what a ⌘-clicked Overview line answers. See fork/features/overview-send.md.
import { describe, expect, it } from "vite-plus/test";

import { choicePrefill, sentKey } from "./overviewSend.logic";

describe("choicePrefill", () => {
  it("labels a lettered choice with its decision", () => {
    expect(
      choicePrefill("A (recommended):", [
        "D3, drop the metas_ prefix?",
        "Metas MVP, open questions:",
      ]),
    ).toBe("D3: A");
    expect(choicePrefill("B:", ["D4, a ChatGPT spike:"])).toBe("D4: B");
  });

  it("labels a named choice", () => {
    expect(
      choicePrefill("Create it, I'm there (recommended):", [
        "Switchboard Area, open question E1: create the read-only token",
      ]),
    ).toBe("E1: Create it, I'm there");
  });

  it("leaves a bare decision line ready to answer", () => {
    expect(choicePrefill("D2:", [])).toBe("D2: ");
    expect(choicePrefill("D1 (action):", [])).toBe("D1: ");
    expect(choicePrefill("D1: approve merging and deploying", [])).toBe("D1: ");
    expect(choicePrefill("D3, drop the metas_ prefix?", ["Metas MVP, open questions:"])).toBe(
      "D3: ",
    );
  });

  it("returns the choice alone when no decision encloses it", () => {
    expect(choicePrefill("A (recommended):", ["Needs you"])).toBe("A");
  });

  it("ignores lines that aren't choices", () => {
    expect(
      choicePrefill("The report counts 3 Needs-you items; there are about 12.", []),
    ).toBeNull();
    expect(choicePrefill("", ["D3, drop the prefix?"])).toBeNull();
  });
});

describe("sentKey", () => {
  it("keys sent marks to one report", () => {
    const a = sentKey({ environmentId: "e", threadId: "t", runId: "r1" }, "D3: A");
    expect(a).toBe(sentKey({ environmentId: "e", threadId: "t", runId: "r1" }, "D3: A"));
    expect(a).not.toBe(sentKey({ environmentId: "e", threadId: "t", runId: "r2" }, "D3: A"));
  });
});
