import "~/index.css";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import {
  EventId,
  MessageId,
  NodeId,
  RuntimeRequestId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { useCommandPaletteStore } from "~/commandPaletteStore";
import { homeKeysAllowed } from "./homeKeys";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  pushThreadEvent,
  rejectPendingCommand,
  replaceFakeThreads,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { useInboxPass } from "./homeInboxPass";
import { setOverviewThread } from "./homePreferences";
import { EMPTY_PASS } from "./homeInboxPass.logic";

// The socket is the only fake layer.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the same fake as upstream's ChatView browser tests, which its config exempts by name
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

const ago = (minutes: number) => DateTime.subtract(DateTime.nowUnsafe(), { minutes });

/** The thread as an unread result that ended `minutes` ago, unless `shell` says otherwise. */
const listed = (
  thread: FakeThread,
  minutes: number,
  shell: FakeThread["shell"] = {},
): FakeThread => ({
  ...thread,
  shell: {
    latestRunCompletedAt: ago(minutes),
    updatedAt: ago(minutes),
    lastVisitedAt: ago(500),
    ...shell,
  },
});

function askingThread() {
  const thread = threadWithHistory("asking", 1);
  const ask = (name: string, minutes: number) => ({
    request: {
      id: RuntimeRequestId.make(name),
      nodeId: NodeId.make(name),
      providerTurnId: null,
      nativeRequestRef: null,
      kind: "user_input" as const,
      status: "pending" as const,
      responseCapability: { type: "message" as const },
      createdAt: ago(minutes),
      resolvedAt: null,
    },
    item: {
      id: TurnItemId.make(`item-${name}`),
      threadId: thread.id,
      runId: null,
      nodeId: NodeId.make(name),
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: 10,
      status: "waiting" as const,
      title: null,
      startedAt: ago(minutes),
      completedAt: null,
      updatedAt: ago(minutes),
      type: "user_input_request" as const,
      requestId: RuntimeRequestId.make(name),
      questions: [
        {
          id: `${name}-question`,
          header: name,
          question: `The ${name} question?`,
          options: [
            { label: "Yes", description: "Go on" },
            { label: "No", description: "Stop" },
          ],
        },
      ],
    },
  });
  const first = ask("first", 20);
  const second = ask("second", 1);
  return {
    first: first.request,
    second: second.request,
    thread: {
      ...thread,
      items: [...thread.items, first.item, second.item],
      runtimeRequests: [first.request, second.request],
    },
  };
}

/** The list outlives the page, so each test starts a pass of its own. */
function setup() {
  localStorage.removeItem("tkstang:home:kept");
  useInboxPass.setState(EMPTY_PASS, true);
}

it("never lets a key answer a question that took the place of the one shown", async () => {
  setup();
  const { first, second, thread } = askingThread();
  const result = threadWithHistory("result", 1);
  const waiting = (request: typeof first) => listed(thread, 30, { pendingRuntimeRequest: request });
  using _environment = installFakeEnvironment([listed(result, 5), waiting(first)], {
    acceptCommands: true,
  });
  await page.viewport(1400, 900);
  await using app = await openApp("/home/inbox");
  await expect.element(app.getByText("The first question?")).toBeVisible();
  await expect.element(app.getByText("2 here")).toBeVisible();
  await userEvent.keyboard("1");
  await expect
    .element(app.getByRole("button", { name: /Yes/ }))
    .toHaveAttribute("aria-pressed", "true");

  pushThreadEvent({
    id: EventId.make("first-answered-elsewhere"),
    type: "runtime-request.updated",
    threadId: thread.id,
    occurredAt: ago(0),
    payload: { ...first, status: "resolved", resolvedAt: ago(0) },
  });
  replaceFakeThreads([listed(result, 5), waiting(second)]);
  await expect.element(app.getByText(/Already answered somewhere else/)).toBeVisible();
  await expect.element(app.getByText("1 here")).toBeVisible();
  await userEvent.keyboard("2s");
  const answers = () =>
    dispatchedCommands().filter((command) => command.type === "runtime-request.respond");
  expect(answers()).toEqual([]);
  expect(app.getByText("The second question?").query()).toBeNull();

  await app.getByRole("button", { name: "1 new" }).click();
  await expect.element(app.getByText("The second question?")).toBeVisible();
  await userEvent.keyboard("2{Enter}");
  // The answer goes to the question shown, and the reader moves on to what is left.
  await expect.element(app.getByRole("article", { name: "Thread result" })).toBeVisible();
  expect(answers()).toMatchObject([{ requestId: "second", answers: { "second-question": "No" } }]);
  const worked = app.getByRole("list", { name: "Work list" });
  await expect
    .element(worked.getByRole("button", { name: /Answered\. Thread asking/ }))
    .toBeVisible();
  expect(dispatchedCommands().filter((command) => command.type === "thread.settle")).toEqual([]);
});

it("keeps a result with T3's automatic settling off, and puts that back with Mark unread", async () => {
  setup();
  const [one, two] = [threadWithHistory("one", 1), threadWithHistory("two", 1)];
  using _environment = installFakeEnvironment([listed(one, 5), listed(two, 9)], {
    acceptCommands: true,
    capabilities: { threadAutoSettleOptOut: true },
  });
  const sent = (type: string) =>
    dispatchedCommands().filter((command) => (command.type as string) === type);
  await page.viewport(1400, 900);
  await using app = await openApp("/home/inbox");
  await expect.element(app.getByRole("article", { name: "Thread one" })).toBeVisible();
  await userEvent.keyboard("e");
  await expect.element(app.getByRole("article", { name: "Thread two" })).toBeVisible();
  await vi.waitFor(() =>
    expect(sent("thread.auto-settle.set")).toMatchObject([{ threadId: one.id, enabled: false }]),
  );
  replaceFakeThreads([
    listed(one, 5, { lastVisitedAt: ago(0), autoSettleDisabledAt: ago(0) }),
    listed(two, 9),
  ]);

  const worked = app.getByRole("list", { name: "Work list" });
  await worked.getByRole("button", { name: /Kept\. Thread one/ }).click();
  const preview = app.getByRole("article", { name: "Thread one" });
  await preview.getByRole("button", { name: /Mark unread/ }).click();
  await vi.waitFor(() => expect(sent("thread.mark-unread")).toHaveLength(1));
  await vi.waitFor(() =>
    expect(sent("thread.auto-settle.set").at(-1)).toMatchObject({
      threadId: one.id,
      enabled: true,
    }),
  );
});

it("holds automatic settling until T3 confirms, and settles only the run shown", async () => {
  setup();
  const [one, two] = [threadWithHistory("one", 1), threadWithHistory("two", 1)];
  let refuse: string | null = null;
  using _environment = installFakeEnvironment([listed(one, 5), listed(two, 9)], {
    acceptCommands: true,
    capabilities: { threadAutoSettleOptOut: true },
    holdCommand: (command) => command.type === refuse,
  });
  const sent = (type: string) =>
    dispatchedCommands().filter((command) => (command.type as string) === type);
  const off = { lastVisitedAt: ago(0), autoSettleDisabledAt: ago(0) };
  const kept = () => JSON.parse(localStorage.getItem("tkstang:home:kept") ?? "{}");
  const key = `${ENVIRONMENT_ID}:${one.id}`;
  await page.viewport(1400, 900);
  await using app = await openApp("/home/inbox");
  await expect.element(app.getByRole("article", { name: "Thread one" })).toBeVisible();
  await userEvent.keyboard("e");
  await vi.waitFor(() => expect(sent("thread.auto-settle.set")).toHaveLength(1));
  replaceFakeThreads([listed(one, 5, off), listed(two, 9)]);

  // T3 refuses to turn it back on: the record stays, so the next try still can.
  refuse = "thread.auto-settle.set";
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await vi.waitFor(() => expect(sent("thread.auto-settle.set")).toHaveLength(2));
  await rejectPendingCommand("The machine is busy");
  await expect.element(page.getByText("Couldn’t turn automatic settling back on")).toBeVisible();
  expect(kept()[key]).toEqual({ off: true });

  // A newer run came up on another machine: the settle names the run on screen and is refused.
  refuse = "thread.settle";
  const worked = app.getByRole("list", { name: "Work list" });
  await worked.getByRole("button", { name: /Thread two/ }).click();
  await userEvent.keyboard("s");
  await vi.waitFor(() =>
    expect(sent("thread.settle")).toMatchObject([
      { threadId: two.id, expectedLatestRunId: two.runs[0]!.id },
    ]),
  );
  await rejectPendingCommand("The thread received another run before settlement.");
  await expect.element(page.getByText("“Thread two” has newer work")).toBeVisible();
  await expect
    .element(worked.getByRole("button", { name: /Unread result\. Thread two/ }))
    .toBeVisible();

  // Settling the kept one ends the Keep, and Undo brings back both it and its opt-out.
  refuse = null;
  await worked.getByRole("button", { name: /Thread one/ }).click();
  await app
    .getByRole("article", { name: "Thread one" })
    .getByRole("button", { name: /Settle/ })
    .click();
  await vi.waitFor(() =>
    expect(sent("thread.auto-settle.set").at(-1)).toMatchObject({ enabled: true }),
  );
  await vi.waitFor(() => expect(kept()[key]).toBeUndefined());
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await vi.waitFor(() =>
    expect(sent("thread.auto-settle.set").at(-1)).toMatchObject({ enabled: false }),
  );
  expect(kept()[key]).toEqual({ off: true });
});

it("sends nothing Thomas hasn't seen while a key is held or he is typing", async () => {
  setup();
  const { first, thread } = askingThread();
  const optional = { id: "more", header: "more", question: "Anything else?", options: [] };
  const items = thread.items.map((item) =>
    item.type === "user_input_request"
      ? { ...item, questions: [...item.questions, { ...optional, required: false }] }
      : item,
  );
  using _environment = installFakeEnvironment(
    [listed({ ...thread, items }, 30, { pendingRuntimeRequest: first })],
    { acceptCommands: true },
  );
  await page.viewport(1400, 900);
  await using app = await openApp("/home/inbox");
  await expect.element(app.getByText("The first question?")).toBeVisible();
  const box = app.getByRole("textbox", { name: "Your answer" });
  await box.fill("Yes, on Friday");
  await userEvent.keyboard("{Shift>}{ControlOrMeta>}s{/ControlOrMeta}{/Shift}");
  await userEvent.keyboard("{Enter>5/}");
  await expect.element(app.getByText("Anything else?")).toBeVisible();
  await app.getByRole("button", { name: "Back" }).click();
  app.getByRole("button", { name: "Next" }).element().focus();
  await userEvent.keyboard("{Enter>5/}");
  await expect.element(app.getByText("Anything else?")).toBeVisible();
  // Opening for the first time, the command palette is not on screen until its code has loaded.
  useCommandPaletteStore.setState({ open: true });
  expect(homeKeysAllowed(new KeyboardEvent("keydown", { key: "s" }))).toBe(false);
  useCommandPaletteStore.setState({ open: false });
  expect(
    dispatchedCommands().filter(({ type }) =>
      ["thread.settle", "runtime-request.respond"].includes(type),
    ),
  ).toEqual([]);
});

it("starts a picked snooze date at 8 AM and offers that time again as Last", async () => {
  setup();
  localStorage.removeItem("tkstang:snooze:last");
  const [one, two] = [threadWithHistory("one", 1), threadWithHistory("two", 1)];
  using _environment = installFakeEnvironment([listed(one, 5), listed(two, 9)], {
    acceptCommands: true,
  });
  const snoozes = () => dispatchedCommands().filter((command) => command.type === "thread.snooze");
  await page.viewport(1400, 900);
  await using _app = await openApp("/home/inbox");
  await expect.element(page.getByRole("article", { name: "Thread one" })).toBeVisible();
  await page.getByRole("button", { name: "Snooze Z" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Indefinitely" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: /^Last/ }).query()).toBeNull();
  await page.getByRole("menuitem", { name: "Custom…" }).click();
  await page.getByLabelText("Date", { exact: true }).click();
  await page.getByRole("button", { name: /next month/i }).click();
  await page.getByRole("gridcell").getByText("15", { exact: true }).click();
  await expect.element(page.getByLabelText("Time", { exact: true })).toHaveValue("08:00");
  await page.getByRole("button", { name: "Snooze", exact: true }).last().click();

  await vi.waitFor(() => expect(snoozes()).toMatchObject([{ threadId: one.id }]));
  const snoozedUntil = snoozes()[0]!.snoozedUntil as string;
  const wake = new Date(snoozedUntil);
  expect([wake.getDate(), wake.getHours(), wake.getMinutes()]).toEqual([15, 8, 0]);
  await expect.element(page.getByRole("article", { name: "Thread two" })).toBeVisible();
  await page.getByRole("button", { name: "Snooze Z" }).click();
  await page.getByRole("menuitem", { name: /^Last/ }).click();
  await vi.waitFor(() =>
    expect(snoozes().at(-1)).toMatchObject({ threadId: two.id, snoozedUntil }),
  );
  localStorage.removeItem("tkstang:snooze:last");
});

it("puts a suggested reply in the box without sending it, and asks before replacing words", async () => {
  setup();
  const result = threadWithHistory("result", 1);
  const ended = ago(5);
  const recap = {
    environmentId: ENVIRONMENT_ID,
    threadId: result.id,
    kind: "finished",
    since: DateTime.formatIso(ended),
    recap: {
      summary: "The export works. Two files were skipped.",
      nextSteps: ["Skip them for good", "Try them again"],
      decisions: [
        { question: "Keep the skipped files?", clarity: "needs-thought", clarityReason: "Taste." },
      ],
    },
  };
  const reader = "https://reader.example.test";
  localStorage.setItem("tkstang:home:reader", JSON.stringify({ endpoint: reader, token: "t" }));
  try {
    using _environment = installFakeEnvironment(
      [listed(result, 5, { latestRunCompletedAt: ended })],
      { acceptCommands: true },
    );
    // Over the fake environment's own stub, which answers for T3 alone.
    const realFetch = window.fetch;
    using _fetch = vi
      .spyOn(window, "fetch")
      .mockImplementation((input, init) =>
        String(input).startsWith(reader)
          ? Promise.resolve(Response.json({ v: 1, sessions: [], warnings: [], recaps: [recap] }))
          : realFetch(input, init),
      );
    await page.viewport(1400, 900);
    await using app = await openApp("/home/inbox");
    const work = app.getByRole("list", { name: "Work list" });
    await expect.element(work.getByText("The export works.", { exact: true })).toBeVisible();
    const preview = app.getByRole("article", { name: "Thread result" });
    await expect.element(preview.getByText("Might want an answer")).toBeVisible();

    const box = preview.getByRole("textbox", { name: "Reply to this result" });
    await preview.getByRole("button", { name: "Skip them for good" }).click();
    await expect.element(box).toHaveValue("Skip them for good");
    // Typed by hand it is his, though a suggestion says the same.
    await box.fill("My own words");
    await box.fill("Skip them for good");
    await preview.getByRole("button", { name: "Try them again" }).click();
    await preview.getByRole("button", { name: "Keep mine" }).click();
    await expect.element(box).toHaveValue("Skip them for good");
    await box.fill("My own words");
    await preview.getByRole("button", { name: "Try them again" }).click();
    await expect.element(box).toHaveValue("My own words");
    await preview.getByRole("button", { name: "Replace" }).click();
    await expect.element(box).toHaveValue("Try them again");
    expect(dispatchedCommands().filter(({ type }) => type === "message.dispatch")).toEqual([]);

    await app.getByRole("button", { name: "Home options" }).click();
    await page.getByRole("menuitemradio", { name: "Preview only" }).click();
    await expect
      .element(work.getByText("The export works.", { exact: true }))
      .not.toBeInTheDocument();
    await expect.element(preview.getByRole("region", { name: "Recap" })).toBeVisible();
  } finally {
    localStorage.removeItem("tkstang:home:reader");
  }
});

it("closes the inline answer when another window switches the picked report", async () => {
  const first = threadWithHistory("garden", 1);
  const second = threadWithHistory("harbor", 1);
  using _environment = installFakeEnvironment([first, second]);
  using _reads = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { threadId: string }) => {
      const thread = threadId === first.id ? first : second;
      return Effect.succeed({
        runs: thread.runs,
        plans: [],
        runtimeRequests: [],
        turnItems: [],
        messages: [
          {
            id: MessageId.make(thread.id),
            role: "assistant",
            runId: thread.runs[0]!.id,
            streaming: false,
            text: `- **A:** Choose ${thread.id}`,
            createdAt: ago(5),
            updatedAt: ago(5),
          },
        ],
      });
    },
  );
  const pick = (thread: FakeThread) =>
    setOverviewThread({ environmentId: ENVIRONMENT_ID, threadId: thread.id });
  using _reset = { [Symbol.dispose]: () => setOverviewThread(null) };
  pick(second);
  await using app = await openApp("/home");
  const open = (thread: FakeThread) =>
    app.getByRole("button", { name: `Latest reply from ${thread.title}` }).click();
  // Both replies must be cached. A loading state would unmount the answer by itself.
  await open(second);
  await expect.element(page.getByText(/Choose harbor/)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  pick(first);
  await open(first);
  const choice = page.getByText(/Choose garden/);
  await expect.element(choice).toBeVisible();
  choice.element().dispatchEvent(new MouseEvent("click", { metaKey: true, bubbles: true }));
  const answer = page.getByRole("textbox", { name: `Message to ${first.title}` }).first();
  await expect.element(answer).toHaveValue("A");
  pick(second);
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await open(second);
  await expect.element(page.getByText(/Choose harbor/)).toBeVisible();
  expect(answer.query()).toBeNull();
});
