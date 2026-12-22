// Custom (tkstang/overview-send): what a ⌘-clicked Overview line answers. See fork/features/overview-send.md.
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  choicePrefill,
  enterMaySend,
  sendModes,
  sentKey,
  stateAfterEdit,
  threadRefFromCopy,
  threadsMentioned,
} from "./overviewSend.logic";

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
  const report = { environmentId: "e", threadId: "t", runId: "r1" };

  it("keys sent marks to one report", () => {
    const a = sentKey(report, "0.1.0", "D3: A");
    expect(a).toBe(sentKey(report, "0.1.0", "D3: A"));
    expect(a).not.toBe(sentKey({ ...report, runId: "r2" }, "0.1.0", "D3: A"));
  });

  it("tells apart two choices with the same label", () => {
    expect(sentKey(report, "0.1.0", "A")).not.toBe(sentKey(report, "0.2.0", "A"));
  });
});

describe("threadRefFromCopy", () => {
  const hosted = "https://app.t3.codes";

  it("reads a thread chip's hosted link", () => {
    expect(
      threadRefFromCopy("[New thread](https://app.t3.codes/threads/env-1/thread-1)", hosted),
    ).toEqual({
      environmentId: "env-1",
      threadId: "thread-1",
    });
  });

  it("ignores images and files whose path looks like a thread", () => {
    expect(
      threadRefFromCopy("![status](https://cdn.example.org/icons/status.png)", hosted),
    ).toBeNull();
    expect(
      threadRefFromCopy("[notes](https://example.org/threads/env-1/thread-1)", hosted),
    ).toBeNull();
  });
});

describe("threadsMentioned", () => {
  const here = EnvironmentId.make("here");
  const thread = (environmentId: string, threadId: string) => ({
    environmentId: EnvironmentId.make(environmentId),
    threadId: ThreadId.make(threadId),
  });

  it("lists each linked thread once, and nothing else a report links to", () => {
    const report = [
      "- **D1:** [Agent Messaging](https://app.t3.codes/threads/env-1/a) and",
      "  [PR 12](https://github.com/tkstang/tscode/pull/12)",
      "- [again](https://app.t3.codes/threads/env-1/a), [\\[WIP\\] Fix](t3-thread://v2/env-1/b)",
      "- <t3-thread://v2/env-1/c> and `[code](t3-thread://v2/env-1/d)`",
      "- ![status](https://app.t3.codes/icons/status.png)",
    ].join("\n");
    expect(threadsMentioned(report, here, [])).toEqual([
      { ref: thread("env-1", "a"), label: "Agent Messaging" },
      { ref: thread("env-1", "b"), label: "[WIP] Fix" },
      { ref: thread("env-1", "c"), label: "" },
    ]);
  });

  it("finds the machine of a link that names none", () => {
    const report = "[x](t3-thread://v1/a)";
    const refOf = (known: ReturnType<typeof thread>[]) =>
      threadsMentioned(report, here, known)[0]?.ref;
    expect(refOf([thread("other", "a"), thread("here", "a")])).toEqual(thread("here", "a"));
    expect(refOf([thread("other", "a")])).toEqual(thread("other", "a"));
    expect(refOf([])).toEqual(thread("here", "a"));
  });
});

describe("sendModes", () => {
  it("keeps a known thread's modes", () => {
    expect(sendModes({ runtimeMode: "auto", interactionMode: "plan" })).toEqual({
      runtimeMode: "auto",
      interactionMode: "plan",
    });
  });

  it("never grants more access to a thread this client hasn't loaded", () => {
    expect(sendModes(null)).toEqual({
      runtimeMode: "approval-required",
      interactionMode: "default",
    });
  });
});

describe("an unconfirmed send", () => {
  it("can't be sent again with Enter", () => {
    expect(enterMaySend("unknown")).toBe(false);
    expect(enterMaySend("sending")).toBe(false);
    expect(enterMaySend("failed")).toBe(true);
    expect(enterMaySend("idle")).toBe(true);
  });

  it("keeps its warning while the text is edited", () => {
    expect(stateAfterEdit("unknown")).toBe("unknown");
    expect(stateAfterEdit("failed")).toBe("idle");
  });
});
