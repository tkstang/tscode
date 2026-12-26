import "~/index.css";
import { EventId, NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  pushThreadEvent,
  rejectPendingCommand,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";

// The socket is the only fake layer.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the same fake as upstream's ChatView browser tests, which its config exempts by name
vi.mock(
  "../../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

const AT = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");

const environment = (threads: ReadonlyArray<FakeThread>) =>
  installFakeEnvironment(threads, {
    acceptCommands: true,
    holdCommand: (command) => command.type === "runtime-request.respond",
  });
const answers = () =>
  dispatchedCommands().filter((command) => command.type === "runtime-request.respond");

function waitingThread(
  question: { readonly options?: []; readonly allowCustomAnswer?: false } = {},
  // Drafts and warnings outlive a test under their thread's ID.
  id = "waiting",
) {
  const thread = threadWithHistory(id, 1);
  const ask = (name: string) => ({
    request: {
      id: RuntimeRequestId.make(name),
      nodeId: NodeId.make(name),
      providerTurnId: null,
      nativeRequestRef: null,
      kind: "user_input" as const,
      status: "pending" as const,
      responseCapability: { type: "message" as const },
      createdAt: AT,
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
      startedAt: AT,
      completedAt: null,
      updatedAt: AT,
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
          ...question,
        },
      ],
    },
  });
  const first = ask("first");
  const second = ask("second");
  return {
    first,
    thread: {
      ...thread,
      items: [...thread.items, first.item, second.item],
      runtimeRequests: [first.request, second.request],
    },
  };
}

it("answers the request it opened for once, and never the one that takes its place", async () => {
  const { first, thread } = waitingThread();
  const other = threadWithHistory("other", 1);
  using _environment = environment([other, thread]);
  await page.viewport(1400, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${other.id}`);
  await app.getByRole("button", { name: "Needs input. Answer here" }).click();
  const popover = page.getByRole("dialog", { name: "Answer the thread" });
  await expect.element(popover.getByText("The first question?")).toBeVisible();
  // Answering happens beside the row, not in the thread.
  expect(app.router.history.location.pathname).toBe(`/${ENVIRONMENT_ID}/${other.id}`);

  await userEvent.keyboard("1");
  const yes = popover.getByRole("button", { name: /Yes/ });
  await expect.element(yes).toHaveAttribute("aria-pressed", "true");
  await popover.getByRole("button", { name: "Answer", exact: true }).dblClick();
  await expect.element(popover.getByRole("button", { name: "Sending…" })).toBeDisabled();
  await vi.waitFor(() => expect(answers()).toHaveLength(1));
  expect(answers()[0]).toMatchObject({ requestId: "first", answers: { "first-question": "Yes" } });

  await rejectPendingCommand("The machine refused it");
  await expect.element(popover.getByRole("alert")).toHaveTextContent("The machine refused it");
  await expect.element(yes).toHaveAttribute("aria-pressed", "true");
  await popover.getByRole("textbox", { name: "Your answer" }).fill("Only on Fridays");

  pushThreadEvent({
    id: EventId.make("first-answered-elsewhere"),
    type: "runtime-request.updated",
    threadId: thread.id,
    occurredAt: AT,
    payload: { ...first.request, status: "resolved", resolvedAt: AT },
  });
  await expect.element(popover.getByText(/Already answered somewhere else/)).toBeVisible();
  await expect.element(popover.getByText("Only on Fridays")).toBeVisible();
  expect(popover.getByText("The second question?").query()).toBeNull();
  await userEvent.keyboard("1{Enter}");
  expect(answers()).toHaveLength(1);

  await popover.getByRole("button", { name: "Show its next request" }).click();
  await expect.element(popover.getByText("The second question?")).toBeVisible();
});

const UNCONFIRMED = "T3 didn’t confirm this response. Check the thread before you answer again.";

it("keeps warning that an answer may have arrived after a second try is refused", async () => {
  const { thread } = waitingThread({}, "unconfirmed");
  const other = threadWithHistory("other", 1);
  using _environment = environment([other, thread]);
  await page.viewport(1400, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${other.id}`);
  await app.getByRole("button", { name: "Needs input. Answer here" }).click();
  const popover = page.getByRole("dialog", { name: "Answer the thread" });
  await expect.element(popover.getByText("The first question?")).toBeVisible();
  await userEvent.keyboard("1");
  const answer = popover.getByRole("button", { name: "Answer", exact: true });
  const warning = popover.getByRole("alert");
  {
    using _lost = answerRpc(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, () =>
      Effect.die(new Error("The server stopped mid-answer")),
    );
    await answer.click();
    await expect.element(warning).toHaveTextContent(UNCONFIRMED);
  }
  await answer.click();
  await vi.waitFor(() => expect(answers()).toHaveLength(1));
  await rejectPendingCommand("The machine refused it");
  await expect.element(answer).toBeEnabled();
  await expect.element(warning).toHaveTextContent(UNCONFIRMED);
});

it("opens the thread for a question that loads with nothing to pick or type", async () => {
  const { thread } = waitingThread({ options: [], allowCustomAnswer: false });
  const other = threadWithHistory("other", 1);
  using _environment = environment([other, thread]);
  await page.viewport(1400, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${other.id}`);

  await app.getByRole("button", { name: "Needs input. Answer here" }).click();
  await vi.waitFor(() =>
    expect(app.router.history.location.pathname).toBe(`/${ENVIRONMENT_ID}/${thread.id}`),
  );
  await expect
    .element(page.getByRole("dialog", { name: "Answer the thread" }))
    .not.toBeInTheDocument();
  expect(answers()).toHaveLength(0);
});
