import { ProviderInstanceId, RunId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../test-fixtures";
import { markReplyAsk, replyAsksUser } from "./replyAsks.logic";

// Shapes real replies closed with, reworded.
describe("replyAsksUser", () => {
  it.each([
    ["a status line", 'All checks pass.\n\n**Needs you:** reply "D1 A" or "D1 B".'],
    ["a bullet in a status block", '- **Now:** idle.\n- **Needs you:** say "go" for the fix.'],
    ["a go-ahead with its list below", "**Needs your go-ahead on:**\n1. Whether to merge #4."],
    ["a heading", "## Waiting on Thomas\n\n1. **Merge approval:** confirm #4."],
    ["a labelled decision with no status line", "**D1: Can #4 merge?**\nIt deploys nothing."],
    ["an invitation to reply", 'Either works.\n\nReply "A" or "B".'],
    ["options with a recommendation", "Still open:\n- **A (recommended):** merge.\n- **B:** wait."],
    ["work held for a confirmation", "I'd use both.\n\nOnce you confirm, I can remap the list."],
    ["a closing offer", "The tests pass.\n\nWould you like me to open the PR?"],
    ["a short closing question", "It is green.\n\n**Ready to merge?**"],
    [
      "an offer with evidence after it",
      "Want me to merge it?\n\nCI passed.\n\nNo comments.\n\n`a1b2`",
    ],
    ["an offer explained on its line", "Tests pass.\n\nWant me to merge it? CI is green."],
    ["a wait inside a sentence", "Not merged: I'm waiting on your approval."],
    ["a status that opens with no", "**Needs you:** No rush, but pick A or B."],
    ["a request", "The script is ready.\n\nPlease confirm before I run the migration."],
    ["a word to say", "It is ready. Say `go` and I'll merge it."],
    ["a choice to send back", "Both work. Let me know which you'd like."],
    ["a status naming what is missing", "- [ ] Waiting on your approval."],
    ["a callout", "> ⏳ **Blocked on you:** the API key."],
    [
      "a block described as nothing until then",
      "**Needs you:** nothing merges until you approve #4.",
    ],
    [
      "one open decision, even if nothing is urgent",
      "**Waiting on you:**\n\nD1: Close it now.\n\n**Needs you:** Nothing urgent.",
    ],
  ])("asks: %s", (_, reply) => {
    expect(replyAsksUser(reply)).toBe(true);
  });

  it.each([
    ["a sign-off", "Landed #4.\n\nLet me know if you want any other follow-up."],
    ["a status with its own label", "Merged.\n\n**Needs your input:** none"],
    ["a wait that is over", "Nothing is waiting on you. The docs say `foo` is deprecated."],
    [
      "no work held",
      "No question to raise: it is optional, and no work is waiting on your answer.",
    ],
    ["a one-word status", "Merged.\n\n**Needs you:** `nothing`"],
    ["a heading that asks", "## Why did it fail?\n\nThe cache was stale. It is fixed."],
    ["a plain result", "Merged as `20583b12`, and the deploy finished."],
    ["nothing needed", "**Waiting on you:** nothing.\n\n**Needs you:** nothing."],
    [
      "nothing needed, with an optional follow-up",
      "1. Reply `done` and I'll detach.\n\n**Needs you:** Nothing required. Want me to tidy up?",
    ],
    ["a question the agent answers itself", "Should I retry? Yes, so I did.\n\nIt ran.\n\nDone."],
    ["a draft for someone else", 'Send this:\n\n```\nReply with "yes" if it works?\n```\n\nDone.'],
    ["a quoted question", "The issue said:\n\n> Which option do you prefer?\n\nIt is fixed."],
    ["options already decided", "- **A:** the old path.\n- **B:** the new path, now live."],
  ])("doesn't ask: %s", (_, reply) => {
    expect(replyAsksUser(reply)).toBe(false);
  });
});

it("gives way to what the thread is known to be doing", () => {
  const latestRun = {
    runId: RunId.make("run-1"),
    status: "completed" as const,
    requestedAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:01:00.000Z",
    assistantMessageId: null,
  };
  const runtime = {
    status: "completed" as const,
    activeRunId: null,
    providerInstanceId: ProviderInstanceId.make("codex"),
    providerName: null,
    lastError: null,
    updatedAt: latestRun.completedAt,
  };
  const thread = makeThreadFixture({ latestRun, runtime, settledOverride: null });
  const record = { runId: latestRun.runId, asks: true };
  expect(markReplyAsk(thread, record).replyAsks).toBe(true);
  // Home lists a waiting thread even when settled, so the mark itself has to go.
  expect(markReplyAsk({ ...thread, settledOverride: "settled" }, record).replyAsks).toBeUndefined();
  expect(markReplyAsk(thread, { ...record, runId: "older-run" }).replyAsks).toBeUndefined();
  // A guest's message is a real request, so it follows the switches for those.
  const guest = { ...thread, pendingGuestMessageCount: 1 };
  expect(markReplyAsk(guest, record).replyAsks).toBeUndefined();
  const childApproval = { ...thread, pendingSubagentRequest: "approval" as const };
  expect(markReplyAsk(childApproval, record).replyAsks).toBeUndefined();
  // Parked on a subagent or a watched pull request: still Waiting, not blocked.
  const parked = { ...thread, runtime: { ...runtime, status: "idle" as const } };
  expect(markReplyAsk(parked, record).replyAsks).toBeUndefined();
});
