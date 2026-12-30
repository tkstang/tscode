import "~/index.css";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2GetThreadProjectionError,
} from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  addFakeThread,
  answerRpc,
  deleteFakeThread,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { centerOf, dragTo, mouse } from "../../../../test/mouseDrag";
import { openApp } from "../../../../test/openApp";
import {
  readThreadContextDragGhost,
  THREAD_CONTEXT_DROP_EVENT,
} from "../../chat/threadContextDrag";
import { useSpaceFollow } from "../spaces/spaceFollow";
import { setSidebarSort } from "../sort/sidebarSortStore";
import { useSuperpins } from "../superpin/superpinStore";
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
  const gone = { ...threadWithHistory("mcp:gone", 1), launchedByAgent: true as const, group };
  const later = { ...threadWithHistory("mcp:later", 1), launchedByAgent: true as const, group };
  let refusedLaunchReads = 0;
  using _environment = installFakeEnvironment([open, lead, before, created, since, gone], {
    settings: { threadGroupsEnabled: true },
  });
  using _records = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId, fields }: { threadId: ThreadId; fields?: readonly string[] }) => {
      if (threadId === gone.id) {
        // The sidebar also reads the last reply through this RPC.
        if (fields?.length === 0) refusedLaunchReads++;
        return Effect.fail(
          new OrchestrationV2GetThreadProjectionError({
            threadId,
            message: "Thread not found",
          }),
        );
      }
      return Effect.succeed({
        thread:
          threadId === since.id || threadId === later.id
            ? { launchedFrom: { threadId: lead.id } }
            : {},
        runs: [],
        messages: [],
        turnItems: [],
      });
    },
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

  // A missing record must not delay later launches on this machine.
  addFakeThread(later);
  await expect.element(page.getByRole("button", { name: "4 threads it started" })).toBeVisible();
  expect(refusedLaunchReads).toBe(1);
});

const working = (thread: FakeThread): FakeThread => ({
  ...thread,
  runs: thread.runs.map((run) => ({ ...run, status: "running", completedAt: null })),
});

it("a working thread also keeps its place while quiet ones are under it, and those stay out of Working", async () => {
  localStorage.clear();
  localStorage.setItem("t3code:sidebar:working-expanded", "true");
  const group = { id: "crew", name: "Crew" };
  const open = threadWithHistory("open", 1);
  const lead = { ...working(threadWithHistory("chief", 1)), group };
  const child = (id: string) => ({
    ...threadWithHistory(`mcp:${id}`, 1),
    launchedByAgent: true as const,
    group,
  });
  const [busy, quiet] = [working(child("busy")), child("quiet")];
  using _nesting = freshNesting([`${ENVIRONMENT_ID}:${lead.id}`]);
  using _environment = installFakeEnvironment([open, busy, quiet, lead], {
    settings: { threadGroupsEnabled: true },
    acceptCommands: true,
  });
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

  const rows = (section: string) =>
    [
      ...document.querySelectorAll(
        `li[data-sidebar-section="${section}"] [data-sidebar-row]:not([data-sidebar-row^="group:"])`,
      ),
    ].map((row) => row.getAttribute("data-sidebar-row")?.replace(`${ENVIRONMENT_ID}:`, ""));
  const inWorking = [`:away:${lead.id}`, busy.id];
  await expect.poll(() => rows("active")).toEqual([lead.id, quiet.id, open.id]);
  expect(rows("working")).toEqual(inWorking);

  // Folding its group, or the threads under it, hides nothing that works.
  const heading = document.querySelector<HTMLElement>('[data-sidebar-row="group:active:crew"]')!;
  await userEvent.click(heading);
  await expect.poll(() => rows("active")).toEqual([open.id]);
  expect(rows("working")).toEqual(inWorking);
  await userEvent.click(heading);
  await expect.poll(() => rows("active")).toEqual([lead.id, quiet.id, open.id]);

  // Either row is the thread.
  const away = () => rowOf(`:away:${ENVIRONMENT_ID}:${lead.id}`, "");
  await userEvent.click(away());
  await expect.poll(() => away().getAttribute("aria-current")).toBe("page");
  expect(rowOf(lead.id).getAttribute("aria-current")).toBe("page");

  // Dragging the heading into the chat takes both of its rows.
  const dropped: string[][] = [];
  const onDrop = (event: Event) =>
    dropped.push(
      (event as CustomEvent<ReadonlyArray<ScopedThreadRef>>).detail.map((ref) => ref.threadId),
    );
  document.addEventListener(THREAD_CONTEXT_DROP_EVENT, onDrop, { capture: true });
  const chat = { x: 800, y: 820 };
  await dragTo(centerOf(heading), chat);
  await mouse("mouseReleased", chat, false);
  await expect.poll(() => dropped.at(-1)).toEqual([lead.id, quiet.id]);
  document.removeEventListener(THREAD_CONTEXT_DROP_EVENT, onDrop, { capture: true });

  // A sweep goes by where the rows are.
  const settle = rowOf(quiet.id).querySelector('button[aria-label="Settle thread"]')!;
  await userEvent.hover(rowOf(quiet.id));
  const top = centerOf(rowOf(lead.id));
  await dragTo(centerOf(settle), top);
  await mouse("mouseReleased", top, false);
  await expect
    .poll(() =>
      dispatchedCommands().flatMap((c) => (c.type === "thread.settle" ? [c.threadId] : [])),
    )
    .toEqual([lead.id, quiet.id]);
});

const rowOf = (id: string, prefix = `${ENVIRONMENT_ID}:`) =>
  document.querySelector<HTMLElement>(`[data-sidebar-row="${CSS.escape(`${prefix}${id}`)}"]`)!;
/** The store reads storage once, when it loads, so each test starts it over. */
function freshNesting(unfolded: ReadonlyArray<string> = []): Disposable {
  const clear = { unfolded: [], detached: [], placed: {} };
  useThreadNestingStore.setState({ ...clear, unfolded });
  return { [Symbol.dispose]: () => useThreadNestingStore.setState(clear) };
}

const savedPlaces = () =>
  (
    JSON.parse(localStorage.getItem("t3code:custom:thread-nesting:v1") ?? "{}") as {
      placed?: object;
    }
  ).placed ?? {};
const sent = () =>
  dispatchedCommands().flatMap(({ type }) => (type === "thread.visit" ? [] : [type]));

it("reorders superpins independently of a nest under the usual row", async () => {
  localStorage.clear();
  const parent = `${ENVIRONMENT_ID}:parent`;
  const child = `${ENVIRONMENT_ID}:child`;
  const later = `${ENVIRONMENT_ID}:later`;
  using _nesting = freshNesting([parent]);
  useThreadNestingStore.setState({ placed: { [child]: parent } });
  useSuperpins.setState({ keys: [later, parent] });
  using _pins = { [Symbol.dispose]: () => useSuperpins.setState({ keys: [] }) };
  using _environment = installFakeEnvironment(
    [
      threadWithHistory("open", 1),
      threadWithHistory("parent", 1),
      threadWithHistory("child", 1),
      threadWithHistory("later", 1),
    ],
    { acceptCommands: true },
  );
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  const card = () => document.querySelector<HTMLElement>(`[data-superpin="${later}"]`)!;
  await vi.waitFor(() => expect(rowOf("child")?.closest("[data-nested-rows]")).toBeTruthy());
  expect(rowOf("child").closest("[data-superpin]")).toBeNull();
  const target = centerOf(document.querySelector<HTMLElement>(`[data-superpin="${parent}"]`)!);
  await dragTo(centerOf(card()), target);
  await mouse("mouseReleased", target, false);
  await expect.poll(() => useSuperpins.getState().keys).toEqual([parent, later]);
  expect(sent()).toEqual([]);
});

it("a drag held over a thread nests under it, in its group; a quick one or one moved on reorders", async () => {
  localStorage.clear();
  using _nesting = freshNesting();
  const group = { id: "crew", name: "Crew" };
  const open = threadWithHistory("open", 1);
  const lead = { ...threadWithHistory("boss", 1), group };
  const mine = threadWithHistory("mine", 1);
  using _environment = installFakeEnvironment([open, lead, mine], {
    settings: { threadGroupsEnabled: true },
    acceptCommands: true,
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);
  await vi.waitFor(() => expect(rowOf(mine.id)).not.toBeNull());
  const hint = page.getByText(`Nest under ${lead.title}`);
  const [from, target] = [centerOf(rowOf(mine.id)), centerOf(rowOf(lead.id))];
  // Rows slide back after a drag.
  const settled = () => vi.waitFor(() => expect(centerOf(rowOf(mine.id))).toEqual(from));

  // Held, then moved on: it is a drag again, and Escape ends it with nothing changed.
  await dragTo(from, target);
  await expect.element(hint).toBeVisible();
  expect(rowOf(lead.id).hasAttribute("data-nest-over")).toBe(true);
  await mouse("mouseMoved", centerOf(rowOf(open.id)), true);
  await expect.element(hint).not.toBeInTheDocument();
  expect(document.querySelector("[data-nest-over]")).toBeNull();
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", target, false);
  await settled();
  expect(sent()).toEqual([]);

  await dragTo(from, target);
  await expect.element(hint).toBeVisible();
  await mouse("mouseReleased", target, false);
  await expect.element(page.getByText(`Nested under ${lead.title}`).first()).toBeVisible();
  expect(savedPlaces()).toEqual({
    [`${ENVIRONMENT_ID}:${mine.id}`]: `${ENVIRONMENT_ID}:${lead.id}`,
  });
  expect(sent()).toEqual(["thread.group.set"]);

  // Let go at once, a drag is about the place.
  await page.getByRole("button", { name: "Undo" }).click();
  expect(savedPlaces()).toEqual({});
  await vi.waitFor(() => expect(sent()).toHaveLength(2));
  await settled();
  const below = centerOf(rowOf(open.id));
  await dragTo(from, below);
  await mouse("mouseReleased", below, false);
  await vi.waitFor(() => expect(sent()).toContain("thread.active.reorder"));
  expect(savedPlaces()).toEqual({});
});

it("a thread or group dragged in a sorted list shows its name at once, and changes no order", async () => {
  localStorage.clear();
  using _nesting = freshNesting();
  setSidebarSort({ threads: "name" });
  using _sort = { [Symbol.dispose]: () => setSidebarSort({ threads: "own" }) };
  const open = threadWithHistory("open", 1);
  const lead = { ...threadWithHistory("boss", 1), group: { id: "crew", name: "Crew" } };
  using _environment = installFakeEnvironment([open, lead], {
    settings: { threadGroupsEnabled: true },
    acceptCommands: true,
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);
  await vi.waitFor(() => expect(rowOf(open.id)).not.toBeNull());
  const heading = document.querySelector<HTMLElement>('[data-sidebar-row="group:active:crew"]')!;
  for (const [row, title] of [
    [rowOf(open.id), open.title],
    [heading, "Crew"],
  ] as const) {
    const from = centerOf(row);
    const to = { ...from, y: from.y + 24 };
    await dragTo(from, to);
    await vi.waitFor(() => expect(readThreadContextDragGhost()?.title).toBe(title));
    await mouse("mouseReleased", to, false);
    expect(readThreadContextDragGhost()).toBeNull();
  }
  expect(sent()).toEqual([]);

  // A row that moves needs no name, and the order can change while one is dragged.
  const from = centerOf(rowOf(open.id));
  await dragTo(from, { ...from, y: from.y + 24 });
  await vi.waitFor(() => expect(readThreadContextDragGhost()?.title).toBe(open.title));
  setSidebarSort({ threads: "own" });
  await vi.waitFor(async () => {
    await mouse("mouseMoved", { ...from, y: from.y + 30 }, true);
    expect(readThreadContextDragGhost()).toBeNull();
  });
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", from, false);
});

it("dragging a nested thread to its group's heading takes it out of the nest, and Undo puts it back", async () => {
  localStorage.clear();
  const group = { id: "crew", name: "Crew" };
  const open = threadWithHistory("open", 1);
  const lead = { ...threadWithHistory("boss", 1), group };
  const child = { ...threadWithHistory("mcp:child", 1), launchedByAgent: true as const, group };
  using _nesting = freshNesting([`${ENVIRONMENT_ID}:${lead.id}`]);
  using _environment = installFakeEnvironment([open, lead, child], {
    settings: { threadGroupsEnabled: true },
    acceptCommands: true,
  });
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
  const isNested = () => rowOf(child.id)?.closest("[data-nested-rows]") != null;
  await vi.waitFor(() => expect(isNested()).toBe(true));

  // Its row stays put, so its name follows the pointer while it is still in the nest.
  const parent = centerOf(rowOf(lead.id));
  await dragTo(centerOf(rowOf(child.id)), parent);
  await vi.waitFor(() => expect(readThreadContextDragGhost()?.title).toBe(child.title));
  await mouse("mouseReleased", parent, false);
  expect(readThreadContextDragGhost()).toBeNull();
  expect(isNested()).toBe(true);

  const heading = document.querySelector<HTMLElement>('[data-sidebar-row="group:active:crew"]')!;
  await dragTo(centerOf(rowOf(child.id)), centerOf(heading));
  await expect.element(page.getByText(`Take out of ${lead.title}`)).toBeVisible();
  expect(heading.hasAttribute("data-nest-over")).toBe(true);
  await mouse("mouseReleased", centerOf(heading), false);
  await vi.waitFor(() => expect(isNested()).toBe(false));
  expect(sent()).toEqual([]);
  await page.getByRole("button", { name: "Undo" }).click();
  await vi.waitFor(() => expect(isNested()).toBe(true));
});

it("a working thread nests under another in Working, but not one under what it holds", async () => {
  localStorage.clear();
  localStorage.setItem("t3code:sidebar:working-expanded", "true");
  using _nesting = freshNesting();
  const open = threadWithHistory("open", 1);
  const area = working(threadWithHistory("area", 1));
  const task = working(threadWithHistory("task", 1));
  using _environment = installFakeEnvironment([open, area, task], { acceptCommands: true });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);
  await vi.waitFor(() => expect(rowOf(task.id)).not.toBeNull());
  const isNested = (id: string) => rowOf(id)?.closest("[data-nested-rows]") != null;

  const target = centerOf(rowOf(area.id));
  await dragTo(centerOf(rowOf(task.id)), target);
  await expect.element(page.getByText(`Nest under ${area.title}`)).toBeVisible();
  await mouse("mouseReleased", target, false);
  await vi.waitFor(() => expect(isNested(task.id)).toBe(true));
  expect(sent()).toEqual([]);

  const own = centerOf(rowOf(task.id));
  await dragTo(centerOf(rowOf(area.id)), own);
  // Longer than the hold: nothing may light up.
  await expect
    .poll(() => document.querySelector("[data-nest-over]"), { timeout: 900, interval: 850 })
    .toBeNull();
  await mouse("mouseReleased", own, false);
  expect(isNested(area.id)).toBe(false);
  expect(isNested(task.id)).toBe(true);
});

it("a hold after the list scrolled keeps it there, with the lit row in sight", async () => {
  localStorage.clear();
  using _nesting = freshNesting();
  const threads = Array.from({ length: 30 }, (_, index) => threadWithHistory(`row-${index}`, 1));
  using _environment = installFakeEnvironment(threads, { acceptCommands: true });
  await page.viewport(1400, 700);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${threads[0]!.id}`);
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-sidebar-row*=":row-"]')];
  await vi.waitFor(() => expect(rows().length).toBeGreaterThan(8));
  const viewport = rows()[0]!.closest('[data-slot="scroll-area-viewport"]')!;
  const from = centerOf(rows()[1]!);
  const to = { x: from.x, y: 420 };
  await dragTo(from, to);
  viewport.scrollTop += 500;
  await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(450));
  const scrolled = viewport.scrollTop;

  await vi.waitFor(() => expect(document.querySelector("[data-nest-over]")).not.toBeNull(), {
    timeout: 4_000,
  });
  // Sorting shows section labels, whose room the list gives back.
  expect(Math.abs(viewport.scrollTop - scrolled)).toBeLessThan(80);
  const lit = document.querySelector("[data-nest-over]")!.getBoundingClientRect();
  expect(lit.bottom).toBeGreaterThan(0);
  expect(Math.abs(lit.top + lit.height / 2 - to.y)).toBeLessThan(140);
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", to, false);
  expect(savedPlaces()).toEqual({});
});

it("letting go over a thread that went away during the hold does nothing", async () => {
  localStorage.clear();
  using _nesting = freshNesting();
  const open = threadWithHistory("open", 1);
  const other = threadWithHistory("other", 1);
  const mine = threadWithHistory("mine", 1);
  using _environment = installFakeEnvironment([open, other, mine], { acceptCommands: true });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);
  await vi.waitFor(() => expect(rowOf(mine.id)).not.toBeNull());
  const target = centerOf(rowOf(other.id));
  await dragTo(centerOf(rowOf(mine.id)), target);
  await expect.element(page.getByText(`Nest under ${other.title}`)).toBeVisible();
  deleteFakeThread(other.id);
  await vi.waitFor(() => expect(rowOf(other.id)).toBeNull());
  await mouse("mouseReleased", target, false);
  await expect.element(page.getByText(/^Nest under/)).not.toBeInTheDocument();
  expect(savedPlaces()).toEqual({});
  expect(sent()).toEqual([]);
});

const pinned = (thread: FakeThread): FakeThread => ({
  ...thread,
  shell: { pinnedAt: DateTime.makeUnsafe("2026-01-01T00:00:00.000Z"), pinOrderKey: "a5" },
});

it("a pinned thread held over another says why it stays, and can be unpinned and nested", async () => {
  localStorage.clear();
  using _nesting = freshNesting();
  const open = threadWithHistory("open", 1);
  const boss = threadWithHistory("boss", 1);
  const mine = pinned(threadWithHistory("mine", 1));
  using _environment = installFakeEnvironment([open, boss, mine], { acceptCommands: true });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);
  await vi.waitFor(() => expect(rowOf(mine.id)).not.toBeNull());
  const redPin = () => rowOf(mine.id).querySelector("[data-pin-refused]");
  const why = page.getByText("Pinned threads can't be nested");

  const [from, target] = [centerOf(rowOf(mine.id)), centerOf(rowOf(boss.id))];
  await dragTo(from, target);
  await expect.element(why).toBeVisible();
  expect(redPin()).not.toBeNull();
  // Moved on, it is a plain drag again.
  await mouse("mouseMoved", centerOf(rowOf(open.id)), true);
  await expect.element(why).not.toBeInTheDocument();
  expect(redPin()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await mouse("mouseReleased", centerOf(rowOf(open.id)), false);
  await vi.waitFor(() => expect(centerOf(rowOf(mine.id))).toEqual(from));

  await dragTo(from, target);
  await expect.element(why).toBeVisible();
  await mouse("mouseReleased", target, false);
  await expect.element(page.getByRole("button", { name: "Unpin and nest" })).toBeVisible();
  expect(redPin()).not.toBeNull();
  expect(sent()).toEqual([]);
  await page.getByRole("button", { name: "Unpin and nest" }).click();
  await vi.waitFor(() => expect(sent()).toEqual(["thread.unpin"]));
  await vi.waitFor(() => expect(rowOf(mine.id)?.closest("[data-nested-rows]")).toBeTruthy());
  expect(redPin()).toBeNull();

  const key = `${ENVIRONMENT_ID}:${mine.id}`;
  using _pins = { [Symbol.dispose]: () => useSuperpins.setState({ keys: [] }) };
  useSuperpins.setState({ keys: [key] });
  await page.getByRole("button", { name: "Undo" }).click();
  await vi.waitFor(() => expect(savedPlaces()).toEqual({}));
  expect(useSuperpins.getState().keys).toEqual([key]);
  expect(sent()).toEqual(["thread.unpin"]);
});

it("Nest under… in the menu finds a thread by name, and offers a pinned one the way out", async () => {
  localStorage.clear();
  using _nesting = freshNesting();
  const open = threadWithHistory("open", 1);
  const boss = { ...threadWithHistory("boss", 1), group: { id: "crew", name: "Crew" } };
  const other = threadWithHistory("other", 1);
  const mine = pinned(threadWithHistory("mine", 1));
  using _environment = installFakeEnvironment([open, boss, other, mine], {
    settings: { threadGroupsEnabled: true },
    acceptCommands: true,
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${open.id}`);
  await vi.waitFor(() => expect(rowOf(mine.id)).not.toBeNull());
  await userEvent.click(rowOf(mine.id), { button: "right" });
  await page.getByRole("menuitem", { name: "Organize" }).click();
  await page.getByRole("menuitem", { name: "Unpin and nest under…" }).click();
  await page.getByPlaceholder("Search threads").fill("Crew");
  await expect.element(page.getByRole("option")).toHaveLength(1);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(sent()).toEqual(["thread.unpin", "thread.group.set"]));
  await vi.waitFor(() => expect(rowOf(mine.id)?.closest("[data-nested-rows]")).toBeTruthy());

  // One Undo, for all of it.
  await page.getByRole("button", { name: "Undo" }).click();
  await vi.waitFor(() =>
    expect(sent()).toEqual(["thread.unpin", "thread.group.set", "thread.group.set", "thread.pin"]),
  );
  expect(dispatchedCommands().at(-1)).toMatchObject({ orderKey: "a5" });
  expect(savedPlaces()).toEqual({});
});

it("lists both ends of a circular placement and refuses an earlier Undo after switching to Follow", async () => {
  localStorage.clear();
  const key = (id: string) => ENVIRONMENT_ID + ":" + id;
  using _nesting = freshNesting();
  useThreadNestingStore.setState({
    placed: { [key("one")]: key("two"), [key("two")]: key("one") },
  });
  using _environment = installFakeEnvironment(
    ["open", "one", "two"].map((id) => threadWithHistory(id, 1)),
    { acceptCommands: true },
  );
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await vi.waitFor(() => {
    expect(rowOf("one")).toBeTruthy();
    expect(rowOf("two")).toBeTruthy();
  });
  await userEvent.click(rowOf("one"), { button: "right" });
  await page.getByRole("menuitem", { name: "Organize" }).click();
  await page.getByRole("menuitem", { name: /Detach from/ }).click();
  try {
    useSpaceFollow.setState({ following: true });
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.element(page.getByText("This Mac only follows")).toBeVisible();
    expect(useThreadNestingStore.getState().detached).toEqual([key("one")]);
  } finally {
    useSpaceFollow.setState({ following: false });
  }
});

it("a drag in the Inbox says that nothing moves there, also with the message box in focus", async () => {
  localStorage.clear();
  localStorage.setItem("tkstang:inbox:idle", "true");
  using _nesting = freshNesting();
  using _environment = installFakeEnvironment([
    threadWithHistory("open", 1),
    threadWithHistory("other", 1),
  ]);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await page.getByRole("button", { name: /^Sidebar Inbox/ }).click();
  await vi.waitFor(() => expect(rowOf("other")).not.toBeNull());
  await userEvent.click(document.querySelector(".composer-tiptap")!);
  const from = centerOf(rowOf("other"));
  const hint = page.getByText("Nothing moves by dragging in the Inbox");
  await dragTo(from, { ...from, y: from.y + 60 });
  await expect.element(hint).toBeVisible();
  await mouse("mouseReleased", from, false);
  await expect.element(hint).not.toBeInTheDocument();
});
