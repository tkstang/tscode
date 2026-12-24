import "~/index.css";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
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

// Guards the read of who started a thread, which no type ties to the list.
it("nests a thread under the one that sent its first message, also from before T3 kept launch links", async () => {
  localStorage.clear();
  const group = { id: "crew", name: "Crew" };
  const open = threadWithHistory("open", 1);
  const lead = { ...threadWithHistory("lead", 1), group };
  const before = { ...threadWithHistory("mcp:before", 1), launchedByAgent: true as const, group };
  const created = {
    ...threadWithHistory("thread:mcp:batch:0", 1),
    launchedByAgent: true as const,
    group,
  };
  const since = { ...threadWithHistory("mcp:since", 1), launchedByAgent: true as const, group };
  using _environment = installFakeEnvironment([open, lead, before, created, since], {
    settings: { threadGroupsEnabled: true },
  });
  using _records = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { readonly threadId: string }) =>
      Effect.succeed({
        thread: threadId === since.id ? { launchedFrom: { threadId: lead.id } } : {},
        runs: [],
        messages: [],
        turnItems: [],
      }),
  );
  using _items = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getTurnItem,
    ({ itemId }: { readonly itemId: string }) =>
      Effect.succeed({
        item:
          itemId === "turn-item:message:mcp%3Abefore" ||
          itemId === "turn-item:message:message%3Amcp%3Abatch%3A0"
            ? { type: "user_message", senderThreadId: lead.id }
            : null,
      }),
  );
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);

  const nest = page.getByRole("button", { name: "3 threads it started" });
  await expect.element(nest).toHaveAttribute("aria-expanded", "false");
  await expect.element(page.getByText(before.title, { exact: true })).not.toBeInTheDocument();
  await nest.click();
  await expect.element(page.getByText(before.title, { exact: true })).toBeVisible();
  await expect.element(page.getByText(since.title, { exact: true })).toBeVisible();

  // Expanding them all leaves a collapsed group closed, and shows once it opens.
  const chooseFold = async (name: string) => {
    await page.getByRole("button", { name: /^Sort and fold/ }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await chooseFold("Collapse all nested threads");
  await expect.element(nest).toHaveAttribute("aria-expanded", "false");
  await chooseFold("Collapse all groups");
  await expect.element(nest).not.toBeInTheDocument();
  await chooseFold("Expand all nested threads");
  await expect.element(nest).not.toBeInTheDocument();
  await chooseFold("Expand all groups");
  await expect.element(nest).toHaveAttribute("aria-expanded", "true");
  await expect.element(page.getByText(before.title, { exact: true })).toBeVisible();
});

it("keeps a working thread in sight under its working starter, whether that is folded or not", async () => {
  localStorage.clear();
  localStorage.setItem("t3code:sidebar:working-expanded", "true");
  const working = (thread: FakeThread): FakeThread => ({
    ...thread,
    runs: thread.runs.map((run) => ({ ...run, status: "running", completedAt: null })),
  });
  const open = threadWithHistory("open", 1);
  const lead = working(threadWithHistory("chief", 1));
  const busy = { ...working(threadWithHistory("mcp:busy", 1)), launchedByAgent: true as const };
  const quiet = { ...threadWithHistory("mcp:quiet", 1), launchedByAgent: true as const };
  using _environment = installFakeEnvironment([open, busy, quiet, lead]);
  using _records = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.succeed({
      thread: { launchedFrom: { threadId: lead.id } },
      runs: [],
      messages: [],
      turnItems: [],
    }),
  );
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);

  const under = () =>
    [...document.querySelectorAll("[data-nested-rows] [data-sidebar-row]")].map((row) =>
      row.getAttribute("data-sidebar-row")?.slice(`${ENVIRONMENT_ID}:`.length),
    );
  const nest = page.getByRole("button", { name: "1 thread it started" });
  await expect.element(nest).toHaveAttribute("aria-expanded", "false");
  expect(under()).toEqual([busy.id]);
  // The sidebar ignores presses on a row it just moved.
  await vi.waitFor(
    async () => {
      if (nest.element().getAttribute("aria-expanded") === "false") await nest.click();
      expect(nest.element().getAttribute("aria-expanded")).toBe("true");
    },
    { timeout: 5_000 },
  );
  await vi.waitFor(() => expect(under()).toEqual([busy.id, quiet.id]));
});
