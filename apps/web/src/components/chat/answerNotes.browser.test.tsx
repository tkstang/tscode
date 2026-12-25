// Custom (tkstang/answer-notes): what the thread's question card sends.
import "~/index.css";
import {
  EventId,
  NodeId,
  ProviderSessionId,
  RuntimeRequestId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  pushThreadEvent,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";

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

const AT = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
const pendingRequest = (name: string) => ({
  id: RuntimeRequestId.make(name),
  nodeId: NodeId.make(name),
  providerTurnId: null,
  nativeRequestRef: null,
  kind: "user_input" as const,
  status: "pending" as const,
  responseCapability: {
    type: "live" as const,
    providerSessionId: ProviderSessionId.make("session"),
  },
  createdAt: AT,
  resolvedAt: null,
});

// Drafts outlive a test, so each one asks in a thread of its own.
function askingThread(name: string) {
  const thread = threadWithHistory(name, 1);
  const request = pendingRequest(name);
  return {
    ...thread,
    runtimeRequests: [request],
    items: [
      ...thread.items,
      {
        id: TurnItemId.make("item-ask"),
        threadId: thread.id,
        runId: null,
        nodeId: request.nodeId,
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
        requestId: request.id,
        questions: [
          {
            id: "q",
            header: "Result",
            question: "Did it work?",
            options: [
              { label: "I have notes", description: "Tell me more" },
              { label: "All good", description: "Go on" },
            ],
          },
        ],
      },
    ],
  };
}

const sent = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "runtime-request.respond" ? [command.answers] : [],
  );

it("sends a note typed before the pick along with it, even on a double click", async () => {
  const thread = askingThread("noted");
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1200, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  await app.getByTestId("composer-editor").click();
  await userEvent.keyboard("It flickers");

  await app.getByRole("button", { name: /I have notes/ }).dblClick();

  await vi.waitFor(() => expect(sent()).toEqual([{ q: "I have notes\n\nNote: It flickers" }]));
});

it("closes a live question by asking the agent to wait, and keeps the typed text", async () => {
  const thread = askingThread("closed");
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1200, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  await app.getByTestId("composer-editor").click();
  await userEvent.keyboard("Neither, because");

  await app.getByRole("button", { name: "Close and reply in text" }).click();
  await vi.waitFor(() => expect(sent()).toHaveLength(1));
  const [answers] = sent();
  expect(answers).toEqual({ q: expect.stringContaining("wait for that message") });

  pushThreadEvent({
    id: EventId.make("answered"),
    type: "runtime-request.updated",
    threadId: thread.id,
    occurredAt: AT,
    payload: { ...pendingRequest("closed"), status: "resolved", resolvedAt: AT, answers },
  });
  await expect.element(app.getByText("Did it work?")).not.toBeInTheDocument();
  await expect.element(app.getByTestId("composer-editor")).toHaveTextContent("Neither, because");
});
