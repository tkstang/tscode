import "~/index.css";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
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
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { useGroupNestingStore } from "./groupNestingStore";
import { useThreadNestingStore } from "./threadNestingStore";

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

const row = (title: string, group?: string, startedBy?: true): FakeThread => ({
  ...threadWithHistory(startedBy ? `mcp:${title}` : title, 1),
  title,
  ...(group ? { group: { id: group.toLowerCase(), name: group } } : {}),
  ...(startedBy ? { launchedByAgent: true as const } : {}),
});

/** The sidebar as read from top to bottom, indented by the headings a row is inside. */
const listed = () =>
  [...document.querySelectorAll<HTMLElement>("[data-app-sidebar] [data-sidebar-row]")].flatMap(
    (element) => {
      const id = element.dataset.sidebarRow!;
      const name = /^group:active:(.+)$/.exec(id)?.[1] ?? id.split(":").at(-1)!;
      if (id.startsWith("shelf:")) return [];
      let depth = 0;
      for (
        let at = element.parentElement?.closest("[data-inner-groups]");
        at;
        at = at.parentElement?.closest("[data-inner-groups]")
      )
        depth += 1;
      return [`${"  ".repeat(depth)}${id.startsWith("group:") ? `[${name}]` : name}`];
    },
  );

it("puts a group inside another, folds them together, and takes it out again", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: {} });
  useThreadNestingStore.setState({
    unfolded: [`${ENVIRONMENT_ID}:lead`],
    detached: [],
    placed: {},
  });
  using _environment = installFakeEnvironment(
    [
      row("open"),
      row("lead", "Models"),
      row("started", "Models", true),
      row("disk", "Compute"),
      row("runner", "Tools"),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  using _records = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { readonly threadId: string }) =>
      Effect.succeed({
        thread: threadId === "mcp:started" ? { launchedFrom: { threadId: "lead" } } : {},
        runs: [],
        messages: [],
        turnItems: [],
      }),
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const heading = (name: string) =>
    page.elementLocator(
      document.querySelector(`[data-sidebar-row="group:active:${name.toLowerCase()}"]`)!,
    );
  const choose = async (group: string, ...items: string[]) => {
    await page.getByRole("button", { name: `Group actions for ${group}` }).click({ force: true });
    for (const name of items) await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await expect.poll(listed).toContain("started");

  await choose("Models", "Put inside", "Compute");
  await expect
    .poll(listed)
    .toEqual(expect.arrayContaining(["[compute]", "  [models]", "  lead", "  started", "disk"]));
  // Rows that left their old place fade out first.
  await expect.poll(listed).not.toContain("[models]");
  const nested = listed();
  expect(nested.indexOf("  [models]")).toBe(nested.indexOf("[compute]") + 1);
  expect(nested.indexOf("disk")).toBeGreaterThan(nested.indexOf("  started"));
  // Only this device knows; no thread changes.
  expect(dispatchedCommands().filter(({ type }) => type === "thread.group.set")).toEqual([]);

  await heading("Compute").click();
  await expect.poll(listed).not.toContain("  [models]");
  await expect.poll(listed).not.toContain("disk");
  await heading("Compute").click();
  await expect.poll(listed).toEqual(nested);

  // Shift folds everything under it, so opening it again shows its inner group folded.
  await userEvent.keyboard("{Shift>}");
  await heading("Compute").click();
  await userEvent.keyboard("{/Shift}");
  await heading("Compute").click();
  await expect.poll(listed).toContain("  [models]");
  expect(listed()).not.toContain("  lead");
  await heading("Models").click();
  await expect.poll(listed).toContain("  lead");
  expect(listed()).not.toContain("  started");

  await choose("Models", "Take out of Compute");
  await expect.poll(listed).toContain("[models]");
  expect(JSON.parse(localStorage.getItem("t3code:custom:group-nesting:v1")!)).toEqual({
    outer: {},
  });
});

it("moves an outer group from its menu with its inner groups inside, and orders inner ones", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute", disks: "compute" } });

  using _environment = installFakeEnvironment(
    [row("open"), row("a", "Models"), row("b", "Disks"), row("c", "Compute"), row("d", "Tools")],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("c");
  const headings = () => listed().filter((name) => name.includes("["));
  const before = headings();
  const move = async (group: string, name: string) => {
    // A forced click aims at where the row is, so one still sliding from the last move is missed.
    await vi.waitFor(() =>
      expect(
        document.getAnimations().filter((animation) => !(animation instanceof CSSAnimation)),
      ).toEqual([]),
    );
    await page.getByRole("button", { name: `Group actions for ${group}` }).click({ force: true });
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const outerFirst = before[0] === "[compute]";
  await move("Compute", outerFirst ? "Move down" : "Move up");
  await expect.poll(headings).not.toEqual(before);
  const moved = headings();
  expect(moved.slice(moved.indexOf("[compute]"), moved.indexOf("[compute]") + 3).sort()).toEqual([
    "  [disks]",
    "  [models]",
    "[compute]",
  ]);
  const reordered = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "thread.active.reorder" ? [String(command.threadId)] : [],
    );
  // Its inner groups keep their own order keys.
  expect(reordered()).toEqual(["c"]);

  const inner = moved.filter((name) => name.startsWith("  "));
  await move(inner[0] === "  [models]" ? "Models" : "Disks", "Move down");
  await expect
    .poll(() => headings().filter((name) => name.startsWith("  ")))
    .toEqual(inner.toReversed());
});
