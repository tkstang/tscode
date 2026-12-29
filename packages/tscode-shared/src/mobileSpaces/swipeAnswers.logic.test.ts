import { previewThreads } from "@t3tools/client-runtime/thread-row-preview-threads";
import { EnvironmentId, ThreadId, MessageId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it, vi } from "vite-plus/test";
import { readNeedsCard } from "./needsCard.logic.ts";
import { parseQuestions } from "./openQuestions.logic.ts";
import {
  batchKey,
  finishProblems,
  formAnswers,
  keyOf,
  pagesOfKind,
  waitForSends,
  sendGroups,
  swipeItems,
  updatePass,
  type SendState,
} from "./swipeAnswers.logic.ts";

const sample = previewThreads({
  environmentId: EnvironmentId.make("host"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  now: Date.parse("2026-12-29T12:00:00Z"),
  random: null,
});
const first = { ...sample[2]!.thread, id: ThreadId.make("one"), replyAsks: true as const };
const second = { ...sample[2]!.thread, id: ThreadId.make("two"), replyAsks: true as const };
const approvalRow = sample[3]!.thread;
const approval = {
  ...approvalRow,
  source: {
    ...approvalRow.source,
    pendingRuntimeRequest: {
      ...approvalRow.source.pendingRuntimeRequest!,
      kind: "command" as const,
    },
  },
};
const question = (id: string, threadId = "one", revision = 1) =>
  parseQuestions({
    v: 1,
    questions: [
      {
        id,
        threadId,
        revision,
        environmentId: "host",
        kind: "decide",
        question: id,
        askedAt: "2026-12-29T10:00:00Z",
      },
    ],
  })!.questions[0]!;
function inbox(revision = 1) {
  const byThread = new Map([
    ["host:two", [question("c", "two")]],
    ["host:one", [question("a", "one", revision), question("b")]],
  ]);
  return swipeItems(
    [first, approval, second],
    { reader: null, byThread, allByThread: byThread },
    new Map(),
  );
}
const pages = inbox();
const a = pages[0]!;
const b = pages[1]!;
const command = pages[2]!;
const c = pages[3]!;

it("keeps Inbox order through replacements, remote closes and snoozes, putting arrivals last", () => {
  expect(
    pages.map((p) => (p.source.kind === "question" ? p.source.question.id : p.source.kind)),
  ).toEqual(["a", "b", "approval", "c"]);
  const before = [a, b, c];
  const drafts = new Map([
    [keyOf(a), "Friday"],
    [keyOf(c), "Monday"],
  ]);
  const updated = updatePass(before, [command, c, inbox(2)[0]!], (p) => p === b);
  expect(updated.map((p) => [p.threadKey, p.away, drafts.get(keyOf(p))])).toEqual([
    ["host:one", undefined, undefined],
    ["host:one", "snoozed", undefined],
    ["host:two", undefined, "Monday"],
    [command.threadKey, undefined, undefined],
  ]);
  expect(updated[0]?.revision).toBe(2);
  expect(drafts.get(updated[0]!.priorKey!)).toBe("Friday");
  expect(updatePass(updated, [command], () => false)[2]?.away).toBe("closed");
});

it("holds only a thread's unfinished batch and sends an approval independently", () => {
  const staged = (p: typeof a) => (p === a || p === command ? "ready" : undefined);
  expect(sendGroups(pages, staged, { kind: "answer", item: a })).toEqual([]);
  expect(sendGroups(pages, staged, { kind: "answer", item: command })).toEqual([[command]]);
  expect(sendGroups(pages, staged, { kind: "leave", from: a, to: b })).toEqual([]);
  expect(sendGroups(pages, staged, { kind: "leave", from: b, to: command })).toEqual([[a]]);
  expect(sendGroups(pages, () => "ready", { kind: "answer", item: b })).toEqual([[a, b]]);
});

it("X includes typed words, while leaving, background and the end take finished answers only", () => {
  const answers = (p: typeof a) => (p === a ? "ready" : "draft");
  const items = [a, b, c];
  expect(sendGroups(items, answers, { kind: "leave", from: b, to: c })).toEqual([[a]]);
  expect(sendGroups(items, answers, { kind: "background" })).toEqual([[a]]);
  expect(sendGroups(items, answers, { kind: "end" })).toEqual([[a]]);
  expect(sendGroups(items, answers, { kind: "close" })).toEqual([[a, b], [c]]);
});

it("never replays a claim or an unconfirmed answer, even on retry, or sends an obsolete pick", () => {
  const states = new Map<typeof a, SendState>([
    [a, "sending"],
    [b, "unknown"],
    [c, "failed"],
    [command, "sent"],
  ]);
  const read = (p: typeof a) => states.get(p);
  expect(sendGroups(pages, read, { kind: "close" })).toEqual([]);
  expect(sendGroups(pages, read, { kind: "retry" })).toEqual([[c]]);
  expect(
    sendGroups(
      updatePass(pages, [], () => false),
      () => "ready",
      { kind: "close" },
    ),
  ).toEqual([]);
});

it("doesn't turn private requests or a snoozed question's reply into a free text field", () => {
  const input = sample[1]!.thread;
  const privateThread = {
    ...input,
    source: {
      ...input.source,
      pendingRuntimeRequest: { ...input.source.pendingRuntimeRequest!, userOnly: true },
    },
  };
  const items = swipeItems(
    [privateThread, first],
    { reader: null, byThread: new Map(), allByThread: new Map([["host:one", [question("a")]]]) },
    new Map([["host:one", { runId: first.latestRun!.runId }]]),
  );
  expect(items.map((p) => p.source.kind)).toEqual(["thread"]);
  expect(sendGroups(items, () => "draft", { kind: "close" })).toEqual([]);
});

it("groups the needs in a reply, keeps a prose fallback and leaves a linked page alone", () => {
  const reply = (text: string) => {
    const runId = first.latestRun!.runId;
    return swipeItems(
      [first],
      { reader: null, byThread: new Map(), allByThread: new Map() },
      new Map([
        [
          "host:one",
          {
            runId,
            reply: { messageId: MessageId.make("reply"), needs: readNeedsCard(text)?.needs ?? [] },
          },
        ],
      ]),
    );
  };
  const items = reply(
    'Needs you: Decide · under a minute\nD1, pick (reply "D1 A" or "D1 B")\n\nNeeds you: Do · a few minutes\nD2, check the build',
  );
  expect(items).toHaveLength(2);
  const closed = updatePass(items, [], () => false);
  expect(closed[1]?.away).toBe("closed");
  const partial = updatePass(items, [], () => false, new Set([batchKey(items[0]!)]));
  expect(
    sendGroups(partial, (p) => (p === partial[0] ? "sent" : "draft"), { kind: "close" }),
  ).toEqual([[items[1]]]);
  expect(sendGroups(items, () => "ready", { kind: "answer", item: items[1]! })).toEqual([items]);
  const prose = reply("Which day works?");
  expect(prose).toHaveLength(1);
  expect(sendGroups(prose, () => "draft", { kind: "close" })).toEqual([prose]);
  const link = reply("Needs you: answer on the page with Send: [Plan](https://example.invalid)");
  expect(sendGroups(link, () => "draft", { kind: "close" })).toEqual([]);
});

it("a selection in the panel does not become a swipe answer on background or close", () => {
  const state = (p: typeof a) => (p === a ? "panel" : "ready");
  expect(sendGroups([a, b], state, { kind: "answer", item: b })).toEqual([]);
  expect(sendGroups([a, b], state, { kind: "background" })).toEqual([[b]]);
  expect(sendGroups([a, b], state, { kind: "close" })).toEqual([[b]]);
});

it("a prefilled field has to appear before X can send the form", () => {
  const questions = ["a", "b"].map((id) => ({
    id,
    header: id,
    question: id,
    options: [],
    multiSelect: false,
    initialAnswer: "default",
  }));
  const form = {
    input: { questions },
    fields: { a: { customAnswer: "edited" }, b: { customAnswer: "default" } },
  };
  expect(formAnswers({ ...form, seen: 1 })).toBeNull();
  expect(formAnswers({ ...form, seen: 2 })).toEqual({ a: "edited", b: "default" });
});

it("X keeps an uncertain outcome if a new revision arrived during delivery and reports it once", () => {
  const old = keyOf(a);
  const current = keyOf(inbox(2)[0]!);
  const uncertain = { state: "unknown" as const };
  expect(finishProblems([[current, undefined]], [[old, uncertain]])).toEqual([uncertain]);
  expect(finishProblems([[old, uncertain]], [[old, uncertain]])).toEqual([uncertain]);
});

it("keeps a pass filtered after the Inbox returns to all rows and as new matches arrive", () => {
  const start = pagesOfKind([a, command], "decide");
  const empty = updatePass(start, pagesOfKind([command], "decide"), () => false);
  expect(empty.map((p) => p.away)).toEqual(["closed"]);
  expect(updatePass(empty, pagesOfKind([command, c], "decide"), () => false)).toEqual([
    ...empty,
    c,
  ]);
});

it("lets X report only unfinished sends as unconfirmed and a late result still settle", async () => {
  vi.useFakeTimers();
  try {
    const pending = { state: "sending" as SendState };
    const sent = { state: "sent" as SendState };
    type Result = [string, typeof pending][];
    const late = Promise.withResolvers<Result>();
    const closing = waitForSends(
      new Map<Promise<Result>, Result>([
        [late.promise, [["a", pending]]],
        [Promise.resolve<Result>([["b", sent]]), [["b", pending]]],
      ]),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    const snapshot = await closing;
    expect(finishProblems([], snapshot)).toEqual([{ state: "unknown" }]);
    expect(pending.state).toBe("sending");
    late.resolve([["a", sent]]);
    expect(await late.promise).toEqual([["a", sent]]);
    expect(new Map(snapshot).get("a")?.state).toBe("unknown");
  } finally {
    vi.useRealTimers();
  }
});
