import "~/index.css";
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
  rejectPendingCommand,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { centerOf, dragTo, mouse } from "../../../../test/mouseDrag";
import { openApp } from "../../../../test/openApp";
import { useGroupNestingStore } from "./groupNestingStore";
import { useThreadNestingStore } from "./threadNestingStore";
import { useSuperpins } from "../superpin/superpinStore";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";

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
      const name = /^group:(?:active|pinned):(.+)$/.exec(id)?.[1] ?? id.split(":").at(-1)!;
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

  await choose("Models", "Organize", "Put inside", "Compute");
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

  await choose("Models", "Organize", "Take out of Compute");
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
    await page.getByRole("menuitem", { name: "Organize" }).click();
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

it("keeps inner groups inside an outer one whose own threads are settled, and moves it by them", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute", disks: "compute" } });
  const settledRow = { ...row("c", "Compute"), shell: { settledOverride: "settled" as const } };
  using _environment = installFakeEnvironment(
    [row("open"), row("a", "Models"), row("b", "Disks"), settledRow, row("d", "Tools")],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("[compute]");
  await settled();
  const block = () => {
    const names = listed().filter((name) => name.includes("["));
    return { at: names.indexOf("[compute]"), names };
  };
  expect(block().names.toSorted()).toEqual(["  [disks]", "  [models]", "[compute]", "[tools]"]);
  const reordered = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "thread.active.reorder" ? [String(command.threadId)] : [],
    );

  const move = async (name: string) => {
    await page.getByRole("button", { name: "Group actions for Compute" }).click({ force: true });
    await page.getByRole("menuitem", { name: "Organize" }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  expect(block().at).toBe(0);
  await move("Move down");
  await expect.poll(() => block().at).toBe(1);
  expect(block().names.filter((name) => name.startsWith("  "))).toHaveLength(2);
  await expect.poll(() => reordered().toSorted()).toEqual(["a", "b"]);

  await settled();
  // By its heading too, back past the other group.
  const tools = centerOf(headingOf("tools"));
  const past = { ...tools, y: tools.y - 12 };
  await dragTo(centerOf(headingOf("compute")), past);
  await mouse("mouseReleased", past, false);
  await expect.poll(() => block().at).toBe(0);
  await expect.poll(() => reordered().toSorted()).toEqual(["a", "a", "b", "b"]);
  expect(dispatchedCommands().filter(({ type }) => type === "thread.group.set")).toEqual([]);

  // It takes a thread on its heading, also unfolded. A card doesn't reach the first heading.
  await settled();
  await move("Move down");
  await expect.poll(() => block().at).toBe(1);
  await settled();
  const open = document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:open"]`)!;
  const onCompute = centerOf(headingOf("compute"));
  await dragTo(centerOf(open), onCompute);
  await mouse("mouseReleased", onCompute, false);
  await expect
    .poll(() =>
      dispatchedCommands().flatMap((command) =>
        command.type === "thread.group.set" ? [[String(command.threadId), command.group?.id]] : [],
      ),
    )
    .toEqual([["open", "compute"]]);
});

it("reorders the groups inside such an outer one in its place, and only those listed", async () => {
  localStorage.clear();
  const spaces = useSidebarSpacesStore.getState();
  using _spaces = { [Symbol.dispose]: () => useSidebarSpacesStore.setState(spaces) };
  useSidebarSpacesStore.setState({
    spaces: [{ id: "lab", name: "Lab", projectKeys: [], groupIds: ["models", "tools"] }],
  });
  useGroupNestingStore.setState({
    links: { models: "compute", disks: "compute", wires: "compute" },
  });
  const at = (thread: FakeThread, activeOrderKey: string) => ({
    ...thread,
    shell: { activeOrderKey },
  });
  using _environment = installFakeEnvironment(
    [
      row("open"),
      at(row("a", "Models"), "b"),
      at(row("d", "Tools"), "d"),
      at(row("b", "Disks"), "f"),
      at(row("e", "Wires"), "h"),
      { ...row("c", "Compute"), shell: { settledOverride: "settled" as const } },
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const headings = () => listed().filter((name) => name.includes("["));
  const reordered = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "thread.active.reorder" ? [String(command.threadId)] : [],
    );
  const moveDown = async (group: string) => {
    await settled();
    await page.getByRole("button", { name: `Group actions for ${group}` }).click({ force: true });
    await page.getByRole("menuitem", { name: "Organize" }).click();
    await page.getByRole("menuitem", { name: "Move down" }).click();
  };
  const inside = (...names: string[]) => ["[compute]", ...names.map((n) => `  [${n}]`), "[tools]"];
  await expect.poll(headings).toEqual(inside("models", "disks", "wires"));

  // Only that one gets a key, so another on a machine that is away doesn't keep it from moving.
  await moveDown("Disks");
  await expect.poll(reordered).toEqual(["b"]);
  await settled();
  await expect.poll(headings).toEqual(inside("models", "wires", "disks"));

  // Wires stands after Tools, and now becomes the first in Compute.
  await moveDown("Models");
  await expect.poll(() => reordered().slice(1).toSorted()).toEqual(["a", "b", "e"]);
  await settled();
  await expect.poll(headings).toEqual(inside("wires", "models", "disks"));

  await page.getByRole("button", { name: "Lab", exact: true }).click();
  await expect.poll(headings).toEqual(["[compute]", "  [models]", "[tools]"]);
  await moveDown("Compute");
  await expect.poll(headings).toEqual(["[tools]", "[compute]", "  [models]"]);
  await expect.poll(reordered).toHaveLength(5);
  await settled();
  expect(reordered().at(-1)).toBe("a");
});

const pinned = (thread: FakeThread, pinOrderKey: string): FakeThread => ({
  ...thread,
  shell: { pinnedAt: DateTime.makeUnsafe("2026-01-01T00:00:00.000Z"), pinOrderKey },
});
const headingOf = (id: string) =>
  document.querySelector<HTMLElement>(
    `[data-sidebar-row="group:active:${id}"], [data-sidebar-row="group:pinned:${id}"]`,
  )!;
const lit = () =>
  [...document.querySelectorAll<HTMLElement>("[data-nest-over]")].map(
    (element) => element.dataset.sidebarRow,
  );
/** A row still sliding from the last change is missed. */
const settled = () =>
  vi.waitFor(() =>
    expect(
      document.getAnimations().filter((animation) => !(animation instanceof CSSAnimation)),
    ).toEqual([]),
  );
const sent = () =>
  dispatchedCommands().flatMap(({ type }) => (type === "thread.visit" ? [] : [type]));

const rowOf = (id: string) =>
  centerOf(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!);

it.each(["snoozed", "active"])(
  "moves a superpin from %s with a second client's pin",
  async (section) => {
    localStorage.clear();
    localStorage.setItem("t3code:sidebar:snoozed-expanded", "true");
    const snoozed = section === "snoozed";
    const mine = pinned(row("mine"), "p");
    const key = `${ENVIRONMENT_ID}:mine`;
    useSuperpins.setState({ keys: [key] });
    using _pins = { [Symbol.dispose]: () => useSuperpins.setState({ keys: [] }) };
    const asleep = snoozed
      ? {
          snoozedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
          snoozedUntil: DateTime.makeUnsafe("2099-01-01T00:00:00Z"),
        }
      : {};
    using _environment = installFakeEnvironment(
      [row("open"), pinned(row("fixed"), "h"), { ...mine, shell: { ...mine.shell, ...asleep } }],
      { acceptCommands: true },
    );
    await page.viewport(1400, 900);
    await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
    await expect.poll(listed).toHaveLength(4);
    await settled();
    expect(sent()).toEqual([]);
    const target = rowOf(snoozed ? "fixed" : "open");
    await dragTo(rowOf("mine"), target);
    await mouse("mouseReleased", target, false);
    const writes = () =>
      dispatchedCommands().flatMap((c) =>
        "threadId" in c && c.threadId === mine.id ? [c.type] : [],
      );
    await expect
      .poll(writes)
      .toEqual(
        snoozed ? ["thread.pin", "thread.pin.reorder"] : ["thread.unpin", "thread.active.reorder"],
      );
    await expect.poll(() => useSuperpins.getState().keys).toEqual(snoozed ? [] : [key]);
    // A snooze left on the server would keep the drop pending and block this drag.
    if (snoozed) {
      await settled();
      const back = rowOf("open");
      await dragTo(rowOf("mine"), back);
      await mouse("mouseReleased", back, false);
      await expect.poll(writes).toContain("thread.unpin");
    }
  },
);

it("lists only pinned threads in Pinned, under a heading, and leaves the rest of their groups be", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute" } });
  using _environment = installFakeEnvironment(
    [
      row("open"),
      pinned(row("c1", "Compute"), "d"),
      row("c2", "Compute"),
      pinned(row("m1", "Models"), "h"),
      row("m2", "Models"),
      pinned(row("g1", "Gizmo"), "p"),
      pinned(row("g2", "Gizmo"), "r"),
      row("g3", "Gizmo"),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  using _pins = { [Symbol.dispose]: () => useSuperpins.setState({ keys: [] }) };
  const gizmo = ["[gizmo]", "g1", "g2"];
  const compute = ["[compute]", "  [models]", "  m2", "c2"];
  const main = () => listed().slice(listed().lastIndexOf("[compute]"));
  await expect.poll(listed).toHaveLength(12);
  expect(listed().slice(0, 5)).toEqual(["c1", "m1", ...gizmo]);
  expect(main()).toEqual(expect.arrayContaining(compute));
  expect(listed().at(-1)).toBe("open");
  const label = (name: string) =>
    document.querySelector<HTMLElement>(`[data-testid="sidebar-pinned-${name}"]`)!.innerText;
  expect(label("header").split(/\s+/)).toEqual(["Pinned", "4"]);
  expect(label("divider").split(/\s+/)).toEqual(["Active", "4"]);

  // Its heading in one section folds alone.
  await settled();
  await userEvent.click(document.querySelector('[data-sidebar-row="group:pinned:gizmo"]')!);
  await expect.poll(listed).not.toContain("g1");
  expect(listed()).toContain("g3");
  await userEvent.click(document.querySelector('[data-sidebar-row="group:pinned:gizmo"]')!);
  await expect.poll(listed).toContain("g1");

  // Pins change places, and none leaves its group.
  await settled();
  const below = { ...rowOf("m1"), y: rowOf("m1").y + 8 };
  await dragTo(rowOf("c1"), below);
  await mouse("mouseReleased", below, false);
  await expect.poll(() => listed().slice(0, 5)).toEqual(["m1", "c1", ...gizmo]);
  await expect.poll(sent).toEqual(["thread.pin.reorder"]);

  // The usual row converts a superpin on drop and keeps its group.
  useSuperpins.setState({ keys: [`${ENVIRONMENT_ID}:g3`] });
  await expect.poll(() => listed().filter((id) => id === "g3")).toHaveLength(2);
  await settled();
  const onFirst = { ...rowOf("m1"), y: rowOf("m1").y - 8 };
  await dragTo(rowOf("g3"), onFirst);
  await mouse("mouseReleased", onFirst, false);
  await expect.poll(listed).toEqual(["[gizmo]", "g3", "g1", "g2", "m1", "c1", ...compute, "open"]);
  await expect.poll(sent).toEqual(["thread.pin.reorder", "thread.pin"]);

  // Let go among the threads of no group, it is unpinned and back in its own.
  await settled();
  const onOpen = { ...rowOf("open"), y: rowOf("open").y + 8 };
  await dragTo(rowOf("c1"), onOpen);
  await mouse("mouseReleased", onOpen, false);
  await expect.poll(main).toEqual(expect.arrayContaining([...compute, "c1"]));
  expect(listed().at(-1)).toBe("open");
  await settled();
  expect(sent()).toEqual(["thread.pin.reorder", "thread.pin", "thread.unpin"]);
});

it("nests a heading in Pinned too, where the outer one moves by the pinned threads inside it", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute", disks: "compute" } });
  let holds = false;
  using _environment = installFakeEnvironment(
    [
      row("open"),
      pinned(row("m1", "Models"), "d"),
      pinned(row("m2", "Models"), "e"),
      pinned(row("t1", "Tools"), "h"),
      pinned(row("t2", "Tools"), "j"),
      pinned(row("d1", "Disks"), "p"),
      pinned(row("d2", "Disks"), "r"),
      row("c1", "Compute"),
    ],
    {
      holdCommand: ({ type }) => holds && type === "thread.pin.reorder",
      settings: { threadGroupsEnabled: true },
      acceptCommands: true,
    },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const inside = (...names: string[]) => [
    "[compute]",
    ...names.flatMap((name) => [`  [${name}]`, `  ${name[0]}1`, `  ${name[0]}2`]),
  ];
  const tools = ["[tools]", "t1", "t2"];
  const rest = ["[compute]", "c1", "open"];
  await expect.poll(listed).toEqual([...inside("models", "disks"), ...tools, ...rest]);
  const choose = async (group: string, ...items: string[]) => {
    await settled();
    await page
      .getByRole("button", { name: `Group actions for ${group}` })
      .first()
      .click({ force: true });
    for (const name of items) await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const moved = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "thread.pin.reorder" ? [String(command.threadId)] : [],
    );

  await choose("Compute", "Organize", "Move down");
  await expect.poll(listed).toEqual([...tools, ...inside("models", "disks"), ...rest]);
  await expect.poll(() => moved().toSorted()).toEqual(["d1", "d2", "m1", "m2"]);
  await settled();
  const onTools = centerOf(headingOf("tools"));
  const above = { ...onTools, y: onTools.y - 12 };
  await dragTo(centerOf(headingOf("compute")), above);
  await mouse("mouseReleased", above, false);
  await expect.poll(listed).toEqual([...inside("models", "disks"), ...tools, ...rest]);
  await expect.poll(moved).toHaveLength(8);

  await choose("Models", "Organize", "Move down");
  await expect.poll(listed).toEqual([...inside("disks", "models"), ...tools, ...rest]);
  await expect.poll(moved).toHaveLength(12);
  await settled();
  expect(new Set(sent())).toEqual(new Set(["thread.pin.reorder"]));

  // Until the server has the keys, the list stays as it was dropped.
  holds = true;
  await choose("Compute", "Organize", "Move down");
  await expect.poll(listed).toEqual([...tools, ...inside("disks", "models"), ...rest]);
  await settled();
  expect(listed().slice(0, 3)).toEqual(tools);
  holds = false;
  await rejectPendingCommand("No.");
  await expect.poll(listed).toEqual([...inside("disks", "models"), ...tools, ...rest]);

  await choose("Models", "Unpin group");
  await expect
    .poll(listed)
    .toEqual([
      ...inside("disks"),
      ...tools,
      "[compute]",
      "  [models]",
      expect.stringMatching(/ {2}m[12]/),
      expect.stringMatching(/ {2}m[12]/),
      "c1",
      "open",
    ]);
});

it("folds what is nested under a pinned thread with the heading in Pinned", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: {} });
  useThreadNestingStore.setState({
    enabled: true,
    unfolded: [`${ENVIRONMENT_ID}:g1`],
    detached: [],
    placed: { [`${ENVIRONMENT_ID}:g3`]: `${ENVIRONMENT_ID}:g1` },
  });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  using _environment = installFakeEnvironment(
    [
      row("open"),
      pinned(row("g1", "Gizmo"), "d"),
      pinned(row("g2", "Gizmo"), "h"),
      row("g3", "Gizmo"),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toEqual(["[gizmo]", "g1", "g3", "g2", "open"]);
  await settled();
  await userEvent.click(headingOf("gizmo"));
  await expect.poll(listed).toEqual(["[gizmo]", "open"]);
  await settled();
  await userEvent.click(headingOf("gizmo"));
  await expect.poll(listed).toEqual(["[gizmo]", "g1", "g3", "g2", "open"]);
  await settled();
  await userEvent.click(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:g3"]`)!);
  await userEvent.click(headingOf("gizmo"));
  // The open one keeps its row, and its heading.
  await expect.poll(listed).toEqual(["[gizmo]", "g1", "g3", "open"]);
});

it("a group held over another goes inside it, also from the main list into Pinned", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { disks: "tools" } });
  using _environment = installFakeEnvironment(
    [
      row("open"),
      pinned(row("c1", "Compute"), "a1"),
      pinned(row("c2", "Compute"), "a2"),
      row("m1", "Models"),
      row("t1", "Tools"),
      row("d1", "Disks"),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("  d1");
  await settled();
  const before = listed();
  const links = () => useGroupNestingStore.getState().links;

  // Tools holds a group. Longer than the hold, nothing may light up.
  const onPinned = centerOf(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:c1"]`)!);
  await dragTo(centerOf(headingOf("tools")), onPinned);
  await expect.poll(lit, { timeout: 900, interval: 850 }).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", onPinned, false);
  await settled();

  const hint = page.getByText("Put inside Compute", { exact: true });
  await dragTo(centerOf(headingOf("models")), onPinned);
  await expect.element(hint).toBeVisible();
  expect(lit()).toEqual(["group:pinned:compute"]);
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", onPinned, false);
  await expect.element(hint).not.toBeInTheDocument();
  expect(links()).toEqual({ disks: "tools" });
  await settled();

  // Over an inner heading it means the group around that one.
  const onInner = centerOf(headingOf("disks"));
  await dragTo(centerOf(headingOf("models")), onInner);
  await expect.poll(lit).toEqual(["group:active:tools"]);
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", onInner, false);
  await settled();

  await dragTo(centerOf(headingOf("models")), onPinned);
  await expect.element(hint).toBeVisible();
  await mouse("mouseReleased", onPinned, false);
  await expect.poll(listed).toEqual(expect.arrayContaining(["[compute]", "  [models]", "  m1"]));
  expect(links()).toEqual({ disks: "tools", models: "compute" });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(listed).toEqual(before);
  expect(sent()).toEqual([]);
});

it("dragging an inner group out takes it out, and one held over another group moves there", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute" } });
  using _environment = installFakeEnvironment(
    [row("open"), row("c1", "Compute"), row("m1", "Models"), row("t1", "Tools")],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("  m1");
  const links = () => useGroupNestingStore.getState().links;
  const hint = page.getByText("Take out of Compute", { exact: true });
  const rowAt = (id: string) =>
    centerOf(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!);
  await settled();

  // Above the first group the sorting names no row, only the section.
  const onFirst = centerOf(headingOf("compute"));
  await dragTo(centerOf(headingOf("tools")), onFirst);
  await expect.poll(lit).toEqual(["group:active:compute"]);
  await expect.element(page.elementLocator(headingOf("tools"))).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", onFirst, false);
  await settled();

  // Its outer group's own threads are still inside.
  await dragTo(centerOf(headingOf("models")), rowAt("c1"));
  await expect.poll(lit, { timeout: 900, interval: 850 }).toEqual([]);
  await expect.element(hint).not.toBeInTheDocument();
  await mouse("mouseMoved", rowAt("open"), true);
  await expect.element(hint).toBeVisible();
  await mouse("mouseReleased", rowAt("open"), false);
  await expect.poll(links).toEqual({});
  await expect.poll(listed).toContain("[models]");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(listed).toContain("  [models]");
  await settled();

  const onTools = rowAt("t1");
  await dragTo(centerOf(headingOf("models")), onTools);
  await expect.element(page.getByText("Put inside Tools", { exact: true })).toBeVisible();
  await mouse("mouseReleased", onTools, false);
  await expect.poll(links).toEqual({ models: "tools" });
  expect(sent()).toEqual([]);
});

it("a thread dropped on an inner group joins it, pinned or not, and can be dragged back out", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute" } });
  useThreadNestingStore.setState({ enabled: true, unfolded: [], detached: [], placed: {} });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ enabled: true }) };
  using _environment = installFakeEnvironment(
    [
      row("open"),
      pinned(row("c1", "Compute"), "a1"),
      pinned(row("c2", "Compute"), "a2"),
      row("m1", "Models"),
      row("m2", "Models"),
      row("t1", "Tools"),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("  m1");
  await settled();
  const rowAt = (id: string) =>
    centerOf(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!);
  const joined = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "thread.group.set"
        ? [[String(command.threadId), command.group?.id ?? null]]
        : [],
    );
  const hint = (name: string) => page.getByText(`Move to ${name}`, { exact: true });
  const verbOf = (id: string) =>
    /Pin|Unpin/.exec(
      document.querySelector<HTMLElement>(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!
        .innerText,
    );

  // Escape leaves it where it was.
  await dragTo(rowAt("c2"), centerOf(headingOf("models")));
  // The rows make room during the drag.
  await settled();
  const onModels = centerOf(headingOf("models"));
  await mouse("mouseMoved", onModels, true);
  await expect.element(hint("Models")).toBeVisible();
  expect(lit()).toEqual(["group:active:models"]);
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", onModels, false);
  await expect.element(hint("Models")).not.toBeInTheDocument();
  expect(sent()).toEqual([]);
  await settled();

  // A pinned thread nests under none, so a row of the group means the group.
  await dragTo(rowAt("c2"), rowAt("m2"));
  await settled();
  const onRow = rowAt("m2");
  await mouse("mouseMoved", onRow, true);
  await expect.element(hint("Models")).toBeVisible();
  expect(lit()).toEqual(["group:active:models"]);
  await mouse("mouseReleased", onRow, false);
  await expect.poll(joined).toEqual([["c2", "models"]]);
  // Out of Pinned it loses its pin, as with any drop in the main list.
  expect(sent()).toEqual(["thread.unpin", "thread.group.set"]);
  await expect.poll(listed).toContain("  c2");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(joined).toEqual([
    ["c2", "models"],
    ["c2", "compute"],
  ]);
  await expect.poll(listed).toContain("c2");
  await expect.poll(sent).toHaveLength(4);
  await settled();

  // From the main list, let go at once: held, it nests under the row. It takes no pin, so none shows.
  const onFirst = rowAt("m1");
  await dragTo(rowAt("t1"), onFirst);
  await expect.element(page.getByText("Nest under m1", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", onFirst, false);
  await settled();
  // With nesting off it still joins, however long it is held.
  useThreadNestingStore.setState({ enabled: false });
  await dragTo(rowAt("t1"), onFirst);
  await expect.element(hint("Models")).toBeVisible();
  expect(verbOf("t1")).toBeNull();
  await mouse("mouseReleased", onFirst, false);
  await expect.poll(() => joined().at(-1)).toEqual(["t1", "models"]);
  await expect.poll(listed).toContain("  t1");
  await settled();

  // And out again, to the group around it.
  const onOuter = rowAt("c1");
  await dragTo(rowAt("m1"), onOuter);
  await expect.element(hint("Compute")).toBeVisible();
  await mouse("mouseReleased", onOuter, false);
  await expect.poll(() => joined().at(-1)).toEqual(["m1", "compute"]);
  await expect.poll(listed).toContain("m1");
  expect(new Set(sent().slice(4))).toEqual(new Set(["thread.group.set"]));
});

it("a pinned thread dropped on an inner group of the main list joins that one, without its pin", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute" } });
  using _environment = installFakeEnvironment(
    [row("open"), pinned(row("solo"), "a5"), row("c1", "Compute"), row("m1", "Models")],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("  m1");
  await settled();
  const before = listed();
  const rowAt = (id: string) =>
    centerOf(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!);

  const hint = page.getByText("Move to Models", { exact: true });
  await dragTo(rowAt("solo"), centerOf(headingOf("models")));
  // The section labels that open during the drag move the list.
  await settled();
  const onModels = centerOf(headingOf("models"));
  await mouse("mouseMoved", onModels, true);
  await expect.element(hint).toBeVisible();
  await mouse("mouseReleased", onModels, false);
  await expect.poll(sent).toEqual(["thread.unpin", "thread.group.set"]);
  await expect.poll(listed).toContain("  solo");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(sent).toHaveLength(4);
  expect(dispatchedCommands().slice(-2)).toMatchObject([
    { type: "thread.group.set", group: null },
    { type: "thread.pin", orderKey: "a5" },
  ]);
  await expect.poll(listed).toEqual(before);
});

it("a drop after the list scrolled joins the group now under the pointer", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute" } });
  using _environment = installFakeEnvironment(
    [
      row("open"),
      row("c1", "Compute"),
      pinned(row("m1", "Models"), "d"),
      pinned(row("m2", "Models"), "e"),
      ...["Alpha", "Beta", "Gamma"].flatMap((group) =>
        Array.from({ length: 6 }, (_, index) => row(`${group}${index}`, group)),
      ),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 700);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/c1`);
  await expect.poll(listed).toContain("  m1");
  await settled();
  const groups = listed().filter((name) => /^\[(?:alpha|beta|gamma)\]$/.test(name));
  const [first, second] = groups.map((name) => name.slice(1, -1));
  const viewport = headingOf("models").closest<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  viewport.scrollTop = 0;
  const at = centerOf(headingOf(first!));
  await dragTo(centerOf(document.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:m1"]`)!), at);
  await expect.poll(lit).toEqual([`group:active:${first}`]);
  viewport.scrollTop +=
    headingOf(second!).getBoundingClientRect().top - headingOf(first!).getBoundingClientRect().top;
  await expect.poll(lit).toEqual([`group:active:${second}`]);
  await mouse("mouseReleased", at, false);
  await expect
    .poll(() =>
      dispatchedCommands().flatMap((command) =>
        command.type === "thread.group.set" ? [command.group?.id] : [],
      ),
    )
    .toEqual([second]);
});

it("an inner heading held at the list's edge scrolls it, to a group that was out of sight", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: { models: "compute" } });
  using _environment = installFakeEnvironment(
    [
      row("open"),
      row("c1", "Compute"),
      row("m1", "Models"),
      ...Array.from({ length: 16 }, (_, index) => row(`f${index}`, "Filler")),
      row("z1", "Last"),
    ],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 700);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/c1`);
  await expect.poll(listed).toContain("  m1");
  await settled();
  const viewport = headingOf("models").closest<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  const box = viewport.getBoundingClientRect();
  // The sidebar opens where the last test left it.
  viewport.scrollTop = 0;
  const from = centerOf(headingOf("models"));
  const edge = { x: from.x, y: box.bottom - 6 };
  expect(headingOf("last").getBoundingClientRect().top).toBeGreaterThan(box.bottom);

  await dragTo(from, edge);
  await expect.element(page.getByText("Take out of Compute", { exact: true })).toBeVisible();
  await vi.waitFor(
    () => expect(headingOf("last").getBoundingClientRect().bottom).toBeLessThan(box.bottom - 60),
    { timeout: 8_000 },
  );
  // Off the edge the list stands still.
  await mouse("mouseMoved", { x: from.x, y: box.top + box.height / 2 }, true);
  const target = centerOf(headingOf("last"));
  await mouse("mouseMoved", target, true);
  await expect.element(page.getByText("Put inside Last", { exact: true })).toBeVisible();
  await mouse("mouseReleased", target, false);
  await expect.poll(() => useGroupNestingStore.getState().links).toEqual({ models: "last" });
});

it("New subgroup… moves the picked threads into a group inside theirs, and Undo takes it back", async () => {
  localStorage.clear();
  useGroupNestingStore.setState({ links: {} });
  const spaces = useSidebarSpacesStore.getState().spaces;
  using _spaces = {
    [Symbol.dispose]: () => useSidebarSpacesStore.setState({ spaces }),
  };
  useSidebarSpacesStore.setState({
    spaces: [
      { id: "lab", name: "Lab", projectKeys: [], groupIds: ["compute"] },
      { id: "home", name: "Home", projectKeys: [], groupIds: ["garden"] },
    ],
  });
  const groupCounts = () =>
    useSidebarSpacesStore.getState().spaces.map(({ groupIds }) => groupIds?.length);
  using _environment = installFakeEnvironment(
    [row("open"), row("c1", "Compute"), row("c2", "Compute"), row("c3", "Compute")],
    { settings: { threadGroupsEnabled: true }, acceptCommands: true },
  );
  await page.viewport(1400, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await expect.poll(listed).toContain("c3");
  await settled();
  const before = listed();
  await page.getByRole("button", { name: "Group actions for Compute" }).click({ force: true });
  await page.getByRole("menuitem", { name: "Organize" }).click();
  await page.getByRole("menuitem", { name: "New subgroup…" }).click();
  const create = page.getByRole("button", { name: /^Create/ });
  await page.getByPlaceholder("Subgroup name").fill("Models");
  await expect.element(create).toBeDisabled();
  for (const name of ["c1", "c2", "c3"]) await page.getByRole("checkbox", { name }).click();
  // The outer group is only as long as a thread is in it.
  await expect.element(create).toBeDisabled();
  await page.getByRole("checkbox", { name: "c3" }).click();
  await create.click();
  await expect.poll(listed).toEqual(expect.arrayContaining(["[compute]", "  c1", "  c2", "c3"]));
  expect(Object.values(useGroupNestingStore.getState().links)).toEqual(["compute"]);
  // Also in the Spaces that list the outer group, or its threads would leave them.
  expect(groupCounts()).toEqual([2, 1]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(listed).toEqual(before);
  await expect.poll(() => useGroupNestingStore.getState().links).toEqual({});
  expect(groupCounts()).toEqual([1, 1]);

  // From a selection, those are picked already.
  const at = (id: string) =>
    document.querySelector<HTMLElement>(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!;
  await settled();
  for (const id of ["c1", "c3"]) await userEvent.click(at(id), { modifiers: ["ControlOrMeta"] });
  await userEvent.click(at("c1"), { button: "right" });
  await page.getByRole("menuitem", { name: "Organize" }).click();
  await page.getByRole("menuitem", { name: "New subgroup…" }).click();
  await page.getByPlaceholder("Subgroup name").fill("Models");
  await expect.element(create).toHaveTextContent("Create with 2 threads");
  await create.click();
  await expect.poll(listed).toEqual(expect.arrayContaining(["  c1", "  c3", "c2"]));
});
