import "~/index.css";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import { useSuperpins } from "./superpinStore";
import { undoLatestThreadAction } from "~/hooks/showThreadUndoNotice";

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

it("keeps one stationary row outside folded groups and Working, and undoes a local unpin without pinning the group", async () => {
  localStorage.clear();
  localStorage.setItem("t3code:sidebar:working-expanded", "true");
  const key = (id: string) => `${ENVIRONMENT_ID}:${id}`;
  const group = { id: "crew", name: "Crew" };
  const busy = threadWithHistory("busy", 1);
  useSuperpins.setState({ keys: [key("solo"), key("busy")] });
  using _environment = installFakeEnvironment(
    [
      threadWithHistory("open", 1),
      threadWithHistory("solo", 1),
      { ...threadWithHistory("lead", 1), group },
      { ...threadWithHistory("member", 1), group },
      { ...busy, runs: busy.runs.map((run) => ({ ...run, status: "running", completedAt: null })) },
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const row = (id: string) => document.querySelector<HTMLElement>(`[data-sidebar-row="${id}"]`);
  const pins = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-superpin]"),
      (element) => element.dataset.superpin,
    );
  await expect.poll(pins).toEqual([key("solo"), key("busy")]);
  expect(row(key("solo"))).toBeNull();
  expect(row(key("busy"))?.closest("li")?.dataset.sidebarSection).toBe("working");
  await userEvent.click(row(key("lead"))!, { button: "right" });
  await page.getByRole("menuitem", { name: "Superpin", exact: true }).click();
  const order = [key("solo"), key("busy"), key("lead")];
  await expect.poll(pins).toEqual(order);
  expect(row(key("lead"))).not.toBeNull();
  await userEvent.click(row("group:active:crew")!);
  await expect.poll(() => row(key("lead"))).toBeNull();
  expect(pins()).toEqual(order);
  await userEvent.click(row(`:superpin:${key("lead")}`)!, { button: "right" });
  await page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
  await expect.poll(pins).toEqual(order.slice(0, 2));
  expect(undoLatestThreadAction()).toBe(true);
  await expect.poll(pins).toEqual(order);
  expect(dispatchedCommands().filter(({ type }) => type.includes("pin"))).toEqual([]);
});

it("starts a Shift-click range at the activated Working row, skipping Active above it", async () => {
  localStorage.clear();
  localStorage.setItem("t3code:sidebar:working-expanded", "true");
  const busy = ["one", "two"].map((id) => {
    const thread = threadWithHistory(id, 1);
    return {
      ...thread,
      runs: thread.runs.map((run) => ({ ...run, status: "running" as const, completedAt: null })),
    };
  });
  const keys = busy.map(({ id }) => `${ENVIRONMENT_ID}:${id}`);
  useSuperpins.setState({ keys });
  using _environment = installFakeEnvironment([threadWithHistory("open", 1), ...busy], {
    acceptCommands: true,
  });
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const working = () =>
    document.querySelectorAll<HTMLElement>('li[data-sidebar-section="working"] [data-sidebar-row]');
  await expect.poll(() => working().length).toBe(2);
  const [first, last] = working();
  first!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => first!.getAttribute("aria-current")).toBe("page");
  last!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  await expect
    .poll(() => useThreadSelectionStore.getState().selectedThreadKeys)
    .toEqual(new Set(keys));
});
