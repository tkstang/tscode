import "~/index.css";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { openThreadGroupDialog } from "~/components/ThreadGroupDialog";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  rejectPendingCommand,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import { useThreadNestingStore } from "../nesting/threadNestingStore";
import { returnToThreads } from "../sidebarViewStore";
import { useSpaceFollow } from "../spaces/spaceFollow";
import { useSuperpins } from "./superpinStore";
import { undoLatestThreadAction } from "~/hooks/showThreadUndoNotice";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- spy on the real dialog request because Save re-reads the group after the sidebar checks permissions
vi.mock(import("~/components/ThreadGroupDialog"), { spy: true });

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
      {
        ...threadWithHistory("solo", 1),
        shell: { pinnedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"), pinOrderKey: "a5" },
      },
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
  expect(row(key("solo"))?.closest("li")?.dataset.sidebarSection).toBe("active");
  expect(page.getByTestId("sidebar-pinned-header").element().textContent).toBe("");
  expect(page.getByTestId("sidebar-superpinned-header").element().textContent).toContain("2");
  const shelf = page.getByTestId("sidebar-superpinned-shelf-toggle");
  await shelf.click();
  await expect.poll(pins).toEqual([]);
  await expect.element(shelf).toHaveAttribute("aria-expanded", "false");
  expect(shelf.element().textContent).toContain("2");
  expect(row(key("solo"))?.closest("li")?.dataset.sidebarSection).toBe("active");
  expect(row(key("busy"))?.closest("li")?.dataset.sidebarSection).toBe("working");
  await shelf.click();
  await expect.poll(pins).toEqual([key("solo"), key("busy")]);
  await userEvent.click(row(key("lead"))!, { button: "right" });
  await page.getByRole("menuitem", { name: "Superpin", exact: true }).click();
  const order = [key("solo"), key("busy"), key("lead")];
  await expect.poll(pins).toEqual(order);
  expect(row(key("lead"))).not.toBeNull();
  await userEvent.click(row("group:active:crew")!);
  await expect.poll(() => row(key("lead"))).toBeNull();
  expect(pins()).toEqual(order);
  // Only the member of the closed group loses its last visible row.
  for (const id of ["lead", "solo"]) {
    row(`:superpin:${key(id)}`)!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, metaKey: true, ctrlKey: true }),
    );
  }
  const selection = () => useThreadSelectionStore.getState().selectedThreadKeys;
  expect(selection()).toContain(key("lead"));
  await shelf.click();
  await expect.poll(selection).not.toContain(key("lead"));
  expect(selection()).toContain(key("solo"));
  useThreadSelectionStore.getState().clearSelection();
  await shelf.click();
  await userEvent.click(row(`:superpin:${key("lead")}`)!, { button: "right" });
  await page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
  await expect.poll(pins).toEqual(order.slice(0, 2));
  expect(undoLatestThreadAction()).toBe(true);
  await expect.poll(pins).toEqual(order);
  expect(dispatchedCommands().filter(({ type }) => type.includes("pin"))).toEqual([]);
});

it("converts pins in one Undo and keeps the previous pin on refusal", async () => {
  localStorage.clear();
  const key = (id: string) => `${ENVIRONMENT_ID}:${id}`;
  const saved = [key("first"), key("next")];
  useSuperpins.setState({ keys: saved });
  using _cleanup = {
    [Symbol.dispose]() {
      useSuperpins.setState({ keys: [] });
      useSpaceFollow.setState({ following: false });
    },
  };
  let refuse = false;
  using _environment = installFakeEnvironment(
    [
      threadWithHistory("open", 1),
      threadWithHistory("first", 1),
      threadWithHistory("next", 1),
      {
        ...threadWithHistory("regular", 1),
        shell: { pinnedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"), pinOrderKey: "a7" },
      },
    ],
    {
      acceptCommands: true,
      holdCommand: ({ type }) => refuse && (type === "thread.pin" || type === "thread.unpin"),
    },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const row = (id: string) =>
    document.querySelector<HTMLElement>(`[data-sidebar-row="${key(id)}"]`);
  const section = (id: string) => row(id)?.closest("li")?.dataset.sidebarSection;
  const choose = async (id: string, name: string) => {
    await vi.waitFor(() => expect(row(id)).not.toBeNull());
    await userEvent.click(row(id)!, { button: "right" });
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const pins = () => useSuperpins.getState().keys;
  const writes = () => dispatchedCommands().filter(({ type }) => type.includes("pin"));
  await choose("regular", "Superpin");
  await expect.poll(pins).toEqual([...saved, key("regular")]);
  await vi.waitFor(() => expect(writes().at(-1)?.type).toBe("thread.unpin"));
  expect(undoLatestThreadAction()).toBe(true);
  await expect.poll(pins).toEqual(saved);
  expect(writes().at(-1)).toMatchObject({ type: "thread.pin", orderKey: "a7" });
  // The rows move once the server answers, and a menu opened before that can miss its row.
  await expect.poll(() => section("regular")).toBe("pinned");
  await choose("first", "Pin");
  await expect.poll(pins).toEqual([key("next")]);
  expect(undoLatestThreadAction()).toBe(true);
  await expect.poll(pins).toEqual(saved);
  await vi.waitFor(() => expect(writes().at(-1)?.type).toBe("thread.unpin"));
  useSpaceFollow.setState({ following: true });
  await choose("first", "Pin");
  await choose("regular", "Superpin");
  expect(writes()).toHaveLength(4);
  expect(pins()).toEqual(saved);
  useSpaceFollow.setState({ following: false });
  refuse = true;
  await choose("regular", "Superpin");
  await expect.poll(writes).toHaveLength(5);
  await rejectPendingCommand("Keep this pin");
  await expect.element(page.getByText("Failed to unpin thread")).toBeVisible();
  expect(pins()).toEqual(saved);
  await choose("first", "Pin");
  await expect.poll(writes).toHaveLength(6);
  await rejectPendingCommand("Keep this superpin");
  await expect.element(page.getByText("Failed to pin thread")).toBeVisible();
  expect(pins()).toEqual(saved);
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

  const fixed = document.querySelector<HTMLElement>(
    `[data-superpin="${first!.dataset.sidebarRow}"]`,
  )!;
  fixed.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  expect(useThreadSelectionStore.getState().selectedThreadKeys).toContain(ENVIRONMENT_ID + ":open");
});

it("lists only superpins and their children, even with nesting off, until the last unpin", async () => {
  localStorage.clear();
  const group = { id: "garden", name: "Garden" };
  const parent = { ...threadWithHistory("plans", 1), group };
  const started = { launchedByAgent: true as const };
  const child = { ...threadWithHistory("mcp:seeds", 1), ...started, group };
  // Started by the superpin as well, but moved elsewhere since.
  const away = { ...threadWithHistory("mcp:recipes", 1), ...started };
  const other = { ...threadWithHistory("tools", 1), group };
  const key = (id: string) => `${ENVIRONMENT_ID}:${id}`;
  const nesting = useThreadNestingStore.getState();
  using _cleanup = {
    [Symbol.dispose]() {
      returnToThreads();
      useThreadNestingStore.setState(nesting);
      useSuperpins.setState({ keys: [] });
    },
  };
  useThreadNestingStore.setState({ enabled: false });
  useSuperpins.setState({ keys: [key(parent.id)] });
  using _environment = installFakeEnvironment([parent, child, away, other], {
    settings: { threadGroupsEnabled: true },
  });
  using _records = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.succeed({
      thread: { launchedFrom: { threadId: parent.id } },
      runs: [],
      messages: [],
      turnItems: [],
    }),
  );
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${other.id}`);
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>("[data-app-sidebar] li[data-thread-item]")].map(
      (row) => row.dataset.threadItem,
    );
  await page.getByRole("button", { name: "Superpins", exact: true }).click();
  await expect.element(page.getByText(child.title, { exact: true })).toBeVisible();
  expect(rows().toSorted()).toEqual([key(child.id), key(parent.id)].toSorted());
  const pin = document.querySelector<HTMLElement>(`[data-sidebar-row="${key(parent.id)}"]`)!;
  await userEvent.click(pin, { button: "right" });
  await page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
  await expect.element(page.getByText("No superpins in this Space")).toBeVisible();
  expect(rows()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.poll(rows).toContain(key(parent.id));
  expect(rows()).toContain(key(other.id));
});

it("passes the whole group to Edit group when Superpins hides a member", async () => {
  localStorage.clear();
  const group = { id: "orchard", name: "Orchard" };
  using _cleanup = {
    [Symbol.dispose]() {
      returnToThreads();
      useSuperpins.setState({ keys: [] });
    },
  };
  const hidden = { ...threadWithHistory("pears", 1), group };
  useSuperpins.setState({ keys: [`${ENVIRONMENT_ID}:apples`] });
  using _environment = installFakeEnvironment(
    [threadWithHistory("open", 1), { ...threadWithHistory("apples", 1), group }, hidden],
    { settings: { threadGroupsEnabled: true } },
  );
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await page.getByRole("button", { name: "Superpins", exact: true }).click();
  await expect.element(page.getByText(hidden.title, { exact: true })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Group actions for Orchard" }).click({ force: true });
  await page.getByRole("menuitem", { name: "Edit group" }).click();
  const request = vi.mocked(openThreadGroupDialog).mock.lastCall?.[0];
  expect(request?.kind).toBe("rename");
  expect(request?.threads.map(({ id }) => id).toSorted()).toEqual(["apples", "pears"]);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  // The view lists no drafts, so a new thread would seem to go nowhere.
  await page.getByRole("button", { name: "Group actions for Orchard" }).click({ force: true });
  await page.getByRole("menuitem", { name: /New thread/ }).click();
  await expect.element(page.getByText(hidden.title, { exact: true })).toBeVisible();
});
