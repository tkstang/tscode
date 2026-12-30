import { isThreadAwaitingUser } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { replyInTextAnswers } from "@tscode/shared/answer-notes";
import { automationThreadNeedsUser } from "@tscode/shared/mobile-spaces/automationThreads.logic";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";

import { makeThreadFixture } from "../test-fixtures";
import {
  markThread,
  remainingReports,
  markReplyAsk,
  replyAskFromProjection,
  replyAsksUser,
  runAsksUser,
} from "./replyAsks.logic";

// Shapes real replies closed with, reworded.
describe("replyAsksUser", () => {
  it("reads the status line on Hermes when matchAll omits named groups", () => {
    const matchAll = String.prototype.matchAll;
    using _hermes = vi.spyOn(String.prototype, "matchAll").mockImplementation(function (
      this: string,
      regexp: RegExp,
    ) {
      const matches = Array.from(matchAll.call(this, regexp));
      for (const match of matches) delete match.groups;
      return matches.values();
    });
    expect(replyAsksUser("**Needs you:** Choose a release date.")).toBe(true);
    expect(replyAsksUser("**Needs you:** Nothing.\n\nAll checks passed.")).toBe(false);
    expect(replyAsksUser("Waiting on your approval")).toBe(true);
  });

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

describe("a question closed without a choice", () => {
  const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, minute));
  const question = (minute: number, change: object = {}) => ({
    kind: "user_input",
    status: "resolved",
    responseCapability: { type: "live" },
    createdAt: at(minute),
    resolvedAt: at(minute + 1),
    decision: "cancel",
    ...change,
  });
  const asks = (
    requests: ReadonlyArray<object>,
    change: { run?: object; message?: object },
    reply = "It is done.",
  ) =>
    runAsksUser(
      {
        runs: [{ id: "run", status: "completed", startedAt: at(0), ...change.run }],
        runtimeRequests: requests,
        messages: change.message
          ? [{ runId: "run", role: "user", createdAt: at(9), ...change.message }]
          : [],
      } as unknown as Pick<
        OrchestrationV2ThreadProjection,
        "runs" | "messages" | "runtimeRequests"
      >,
      "run",
      reply,
    );
  // What the card's ✕ answers.
  const answers = replyInTextAnswers({
    responseCapability: "live",
    questions: [{ id: "q", options: [{ label: "Yes" }] }],
  });
  const setAside = question(1, { decision: undefined, answers });

  it.each([
    { after: "the agent's message", message: { createdBy: "user", creationSource: "mcp" } },
    { after: "feedback on an approval", message: { createdBy: "user", creationSource: "server" } },
  ])("blocks when it closed for a message and only $after followed", ({ message }) => {
    expect(asks([question(1)], { message })).toBe(true);
  });

  it("doesn't block on an agent that waits because the user closed it here", () => {
    const waiting = "Waiting on your next message.";
    expect(asks([], {}, waiting)).toBe(true);
    expect(asks([setAside], {}, waiting)).toBe(false);
    // Once they have written, the reply is judged by its wording again.
    const message = { createdBy: "user", creationSource: "web" };
    expect(asks([setAside], { message }, waiting)).toBe(true);
  });

  it.each<{ why: string; requests: object[]; change?: Parameters<typeof asks>[1] }>([
    { why: "it was asked again", requests: [question(1), question(3, { answers: { q: "Yes" } })] },
    {
      why: "the user dismissed a question that didn't block",
      requests: [question(1, { responseCapability: { type: "message" } })],
    },
    {
      why: "the user stopped the turn",
      requests: [question(1)],
      change: { run: { status: "interrupted" } },
    },
    {
      why: "the user replied after the close",
      requests: [question(1)],
      change: { message: { createdBy: "user", creationSource: "web" } },
    },
    {
      why: "an earlier turn asked it",
      requests: [question(1)],
      change: { run: { startedAt: at(5) } },
    },
  ])("doesn't block when $why", ({ requests, change = {} }) => {
    expect(asks(requests, change)).toBe(false);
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
  expect(isThreadAwaitingUser(markReplyAsk(thread, record))).toBe(true);
  // Kept out of Needs you, its row says the same, and a hidden automation isn't brought back.
  const inPlace = markReplyAsk(thread, record, true);
  expect(resolveThreadListRowStatus(inPlace)).toBe("action");
  expect(isThreadAwaitingUser(inPlace)).toBe(false);
  expect(automationThreadNeedsUser(inPlace)).toBe(false);
  // A session that fails afterwards records no run, and its failure must not hide behind the mark.
  const failed = { ...thread, runtime: { ...runtime, status: "failed" as const } };
  expect(resolveThreadListRowStatus(markReplyAsk(failed, record, true))).toBe("failed");
  expect(automationThreadNeedsUser(markReplyAsk(failed, record, true))).toBe(true);
  expect(isThreadAwaitingUser(markReplyAsk(thread, record))).toBe(true);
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

it("requires the current run's finished reply and gives its proposed plan precedence", () => {
  const runId = RunId.make("latest");
  const run = {
    id: runId,
    ordinal: 2,
    status: "completed" as const,
    completedAt: DateTime.makeUnsafe("2026-01-01T00:01:00.000Z"),
  };
  const message = { runId, role: "assistant" as const, streaming: false, text: "Please approve." };
  const olderPlan = {
    runId: RunId.make("older"),
    kind: "proposed_plan" as const,
    status: "active" as const,
  };
  const read = (change: object = {}) =>
    replyAskFromProjection(
      {
        runs: [run],
        messages: [message],
        plans: [olderPlan],
        runtimeRequests: [],
        ...change,
      } as unknown as Parameters<typeof replyAskFromProjection>[0],
      runId,
      { environmentId: EnvironmentId.make("desk"), threadId: ThreadId.make("report") },
    );
  const link = "Needs you: Do · under a minute\n[Maps](t3-thread://v2/desk/maps%3Anorth)";
  const proof = "[Proof](t3-thread://v2/desk/proof) approve the colors";
  const approve = `**Needs you:** Approve · 1-5 minutes\n${proof}`;
  const listed = (text: string) => read({ messages: [{ ...message, text }] })?.listed;
  expect(listed(link)).toEqual([["desk:maps%3Anorth", "desk:maps:north"]]);
  expect(listed(`${approve}\n\n${link}\n\nThe next update is on Friday.`)).toEqual([
    ["desk:proof"],
    ["desk:maps%3Anorth", "desk:maps:north"],
  ]);
  const mixed = read({ messages: [{ ...message, text: link + "\n\n" + approve }] })!;
  const lead = makeThreadFixture({
    environmentId: EnvironmentId.make("desk"),
    id: ThreadId.make("report"),
    runtime: null,
    latestRun: {
      runId,
      status: "completed",
      startedAt: null,
      requestedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-01T00:01:00.000Z",
      assistantMessageId: null,
    },
  });
  const held = { ...lead, id: ThreadId.make("proof"), needsHeld: true as const };
  const labels = (ready: boolean, report = mixed) =>
    markThread(
      lead,
      report,
      undefined,
      undefined,
      false,
      remainingReports(
        [lead, held],
        {},
        { byThread: new Map(), allByThread: new Map() },
        undefined,
        undefined,
        ready,
      ),
    ).replyNeeds?.map((n) => n.kinds);
  expect(labels(true)).toEqual([["do"]]);
  expect(labels(false)).toEqual([["do"]]);
  // An older record can't say which need belongs to the held thread, so it keeps them all.
  const { paired: _, ...older } = mixed;
  expect(labels(true, older)).toHaveLength(2);
  const ownTask = "Needs you: Do · under a minute\nCheck the binding";
  const ownReport = read({ messages: [{ ...message, text: ownTask + "\n\n" + approve }] })!;
  expect(labels(false, ownReport)).toEqual([["do"]]);
  for (const earlier of [approve, "Needs you: Do · under a minute\nCheck the binding"])
    expect.soft(listed(`### Quick\n\n${earlier}\n\n### Longer\n\n${link}`)).toBeUndefined();
  expect.soft(listed(`${link}\n${proof}`)).toBeUndefined();
  expect(ownReport.listed).toEqual([["desk:proof"], []]);
  const onPage = "Needs you: answer on the page with Send: [Proof](https://example.com/proof)";
  expect(listed(link + "\n\n" + onPage)).toContainEqual([]);
  for (const own of [
    "Needs you: Please confirm the printer",
    "Needs you:\nPlease approve my plan",
    "Also, which printer do you want me to use?",
    "**Needs your input:** pick the printer",
  ])
    expect.soft(listed(link + "\n\n" + own)).toBeUndefined();
  expect(read()).toEqual({ runId, asks: true });
  expect(read({ plans: [{ ...olderPlan, runId }] })).toEqual({ runId, asks: false });
  expect(read({ messages: [{ ...message, streaming: true }] })).toBeUndefined();
  // A held message or a compaction leaves this run the shell's latest, though it isn't the last.
  expect(read({ runs: [run, { ...run, id: RunId.make("held"), ordinal: 3 }] })).toEqual({
    runId,
    asks: true,
  });
  const lost = {
    kind: "user_input",
    status: "resolved",
    responseCapability: { type: "live" },
    createdAt: run.completedAt,
    resolvedAt: run.completedAt,
    decision: "cancel",
  };
  expect(
    read({
      runs: [{ ...run, startedAt: run.completedAt }],
      messages: [{ ...message, text: "All done." }],
      runtimeRequests: [lost],
    }),
  ).toEqual({ runId, asks: true });
});
