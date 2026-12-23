import { describe, expect, it } from "vite-plus/test";

import { replyAsksUser } from "./replyAsks.logic";

// Shapes real Cursor replies closed with, reworded.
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
    ["a closing offer", "The tests pass.\n\nShould I open the PR?"],
    [
      "one open decision, even if nothing is urgent",
      "**Waiting on you:**\n\nD1: Close it now.\n\n**Needs you:** Nothing urgent.",
    ],
  ])("asks: %s", (_, reply) => {
    expect(replyAsksUser(reply)).toBe(true);
  });

  it.each([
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
