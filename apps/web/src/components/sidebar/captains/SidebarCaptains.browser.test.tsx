import "~/index.css";
import { MessageId, NodeId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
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
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { returnToThreads, useSidebarViewStore } from "../sidebarViewStore";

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

const askingThread = (id = "asks") => ({
  ...threadWithHistory(id, 1),
  runtimeRequests: [
    {
      id: RuntimeRequestId.make(id),
      nodeId: NodeId.make(id),
      providerTurnId: null,
      nativeRequestRef: null,
      kind: "user_input" as const,
      status: "pending" as const,
      responseCapability: { type: "message" as const },
      createdAt: DateTime.makeUnsafe("2026-03-17T19:12:28.000Z"),
      resolvedAt: null,
    },
  ],
});

it("lists a report's threads with those that wait on the user first, and counts no others", async () => {
  localStorage.clear();
  const captain = { ...threadWithHistory("captain", 1), title: "[Capt] Chief" };
  const done = threadWithHistory("done", 1);
  const also = threadWithHistory("also", 1);
  const asks = askingThread();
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
  using _closed = { [Symbol.dispose]: returnToThreads };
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

it("shares one Space between the list and Inbox and counts only real requests", async () => {
  localStorage.clear();
  const asks = askingThread();
  const blocked = threadWithHistory("blocked", 1);
  const done = threadWithHistory("done", 1);
  const captain = { ...threadWithHistory("lead", 1), title: "[Capt] Lead" };
  const child = { ...askingThread("child"), sideChatOf: asks.id };
  const guess = threadWithHistory("guess", 1);
  using _environment = installFakeEnvironment([asks, child, blocked, done, captain, guess]);
  const previous = useSidebarSpacesStore.getState();
  const replies = useReplyAsksStore.getState();
  const view = useSidebarViewStore.getState();
  using _cleanup = {
    [Symbol.dispose]() {
      returnToThreads();
      useSidebarViewStore.setState(view);
      useSidebarSpacesStore.setState(previous);
      useReplyAsksStore.setState(replies);
    },
  };
  const key = (id: string) => ENVIRONMENT_ID + ":" + id;
  useSidebarSpacesStore.setState({
    spaces: [
      {
        id: "design",
        name: "Design",
        projectKeys: [],
        threadKeys: [key(blocked.id), key(done.id)],
      },
      { id: "garden", name: "Garden", projectKeys: [], threadKeys: [key(asks.id)] },
    ],
    hiddenThreadKeys: [key(asks.id), key(blocked.id)],
    needsInputEverySpace: true,
    blockedEverySpace: true,
  });
  useReplyAsksStore.setState({
    shown: true,
    records: {
      [key(blocked.id)]: {
        runId: blocked.runs[0]!.id,
        asks: true,
        needs: [{ kinds: ["do"], time: "a few minutes", noRush: false, what: "Sign in" }],
      },
      [key(guess.id)]: { runId: guess.runs[0]!.id, asks: true },
    },
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${done.id}`);
  const dot = (name: RegExp) => page.getByRole("button", { name });
  await dot(/^Garden, 1 needs you/).click();
  const inbox = dot(/^Sidebar Inbox, 1 request/);
  await inbox.click();
  const rows = () =>
    [...document.querySelectorAll('[data-sidebar-row]:not([data-sidebar-row^="shelf:"])')].map(
      (row) => row.getAttribute("data-sidebar-row"),
    );
  await expect
    .element(page.getByRole("heading", { name: "Questions and approvals · 1" }))
    .toBeVisible();
  expect(rows()).toEqual([key(asks.id)]);
  await expect.element(dot(/^Garden, 1 needs you/)).toHaveAttribute("aria-pressed", "true");
  // All leaves out a thread that is only blocked by a guess.
  await dot(/^All/).click();
  await expect.element(page.getByRole("heading", { name: "A few minutes · 1" })).toBeVisible();
  expect(rows()).toEqual([key(asks.id), key(blocked.id)]);
  // It lists with the idle ones instead, unless it is hidden.
  await dot(/^Inbox filters/).click();
  await page.getByRole("checkbox", { name: "Show idle threads" }).click();
  await expect.element(page.getByRole("heading", { name: "Idle · 3" })).toBeVisible();
  expect(rows()).toContain(key(guess.id));
  useSidebarSpacesStore.setState({
    hiddenThreadKeys: [key(asks.id), key(blocked.id), key(guess.id)],
  });
  await expect.element(page.getByRole("heading", { name: "Idle · 2" })).toBeVisible();
  expect(rows()).not.toContain(key(guess.id));
  await page.getByRole("checkbox", { name: "Show idle threads" }).click();
  await userEvent.keyboard("{Escape}");
  await dot(/^Design$/).click();
  await expect.element(page.getByRole("heading", { name: "A few minutes · 1" })).toBeVisible();
  await expect.element(page.getByText("Do · Sign in")).toBeVisible();
  await expect.element(dot(/^Do 1$/)).toBeVisible();
  // The other orders say who is blocked, not for how long.
  await dot(/^Sort Inbox by: Quickest first/).click();
  await page.getByRole("menuitemradio", { name: "Your last message" }).click();
  await expect.element(page.getByRole("heading", { name: "Blocked · 1" })).toBeVisible();
  await dot(/^Sort Inbox by: Your last message/).click();
  await page.getByRole("menuitemradio", { name: "Quickest first" }).click();
  expect(rows()).toEqual([key(blocked.id)]);
  useSidebarViewStore.setState({ inboxExcluded: [ENVIRONMENT_ID] });
  await expect.element(page.getByText("Nothing needs you in this Space")).toBeVisible();
  await expect.element(inbox).toBeVisible();
  await dot(/^Captains/).click();
  await expect.element(inbox).toHaveAttribute("aria-pressed", "false");
  await inbox.click();
  await expect.element(dot(/^Design$/)).toHaveAttribute("aria-pressed", "true");
  await inbox.click();
  await expect.element(inbox).toHaveAttribute("aria-pressed", "false");
  await expect.element(dot(/^Design, 1 needs you/)).toHaveAttribute("aria-pressed", "true");
});
