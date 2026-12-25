import "~/index.css";
import { MessageId, NodeId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { closeCaptains } from "./captainsStore";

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

it("lists a report's threads with those that wait on the user first, and counts no others", async () => {
  localStorage.clear();
  const captain = { ...threadWithHistory("captain", 1), title: "[Capt] Chief" };
  const done = threadWithHistory("done", 1);
  const also = threadWithHistory("also", 1);
  const asks = {
    ...threadWithHistory("asks", 1),
    runtimeRequests: [
      {
        id: RuntimeRequestId.make("ask"),
        nodeId: NodeId.make("ask"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input" as const,
        status: "pending" as const,
        responseCapability: { type: "message" as const },
        createdAt: DateTime.makeUnsafe("2026-03-17T19:12:28.000Z"),
        resolvedAt: null,
      },
    ],
  };
  const link = (id: string) => `- [${id}](t3-thread://v2/${ENVIRONMENT_ID}/${id})`;
  using _environment = installFakeEnvironment([captain, done, also, asks]);
  using _reads = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.succeed({
      runs: captain.runs,
      plans: [],
      runtimeRequests: [],
      turnItems: [],
      messages: [
        {
          id: MessageId.make("report"),
          role: "assistant",
          runId: captain.runs[0]!.id,
          streaming: false,
          text: ["Report.", link("done"), link("also"), link("asks")].join("\n"),
          createdAt: DateTime.makeUnsafe("2026-03-17T19:12:28.000Z"),
          updatedAt: DateTime.makeUnsafe("2026-03-17T19:12:28.000Z"),
        },
      ],
    }),
  );
  using _closed = { [Symbol.dispose]: closeCaptains };
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${done.id}`);

  const needYou = page.getByText(/^1 needs /);
  await expect.element(needYou).toBeVisible();
  await page.getByRole("button", { name: /^Captains/ }).click();

  const list = page.getByRole("list", { name: "Threads in the latest report" });
  await expect.element(list.getByText(asks.title)).toBeVisible();
  const titles = [...list.element().querySelectorAll("[data-sidebar-row]")].map(
    (row) => row.getAttribute("data-sidebar-row")?.split(":")[1],
  );
  expect(titles).toEqual(["asks", "done", "also"]);
  await expect.element(page.getByText(/^Latest report: .*\d/)).toBeVisible();
  await expect.element(needYou).not.toBeInTheDocument();
});
