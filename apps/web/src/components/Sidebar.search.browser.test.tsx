import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { MessageId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as primaryAuth from "~/environments/primary/auth";
import { useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { useSearchQueryHistoryStore } from "~/searchQueryHistoryStore";
import { setSidebarSort } from "./sidebar/sort/sidebarSortStore";
import { useSidebarSpacesStore } from "./sidebar/spaces/sidebarSpacesStore";
import {
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const first = threadWithHistory("search-first", 1);
const second = threadWithHistory("search-second", 1);
const storageKey = "t3code:thread-search-history:v1";

// Mounts the whole app on the second thread with `history` as the saved recent searches.
// Each test mounts its own app: one long flow overran the per-test timeout on slow CI runners.
async function openSearchApp(
  history: ReadonlyArray<string> = [],
  options?: Parameters<typeof installFakeEnvironment>[1],
) {
  await using stack = new AsyncDisposableStack();
  const searchHistory = useSearchQueryHistoryStore.getState();
  searchHistory.clear();
  for (const query of history) searchHistory.remember(query);
  stack.use(installFakeEnvironment([first, second], options));
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await page.viewport(1400, 900);
  const screen = stack.use(await openApp(`/${ENVIRONMENT_ID}/${second.id}`));
  await vi.waitFor(() => {
    expect(screen.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  return {
    app: stack.move(),
    router: screen.router,
    search: screen.getByRole("combobox", { name: "Search threads" }),
    results: screen.getByRole("listbox", { name: "Thread search results" }),
    recent: screen.getByRole("listbox", { name: "Recent searches" }),
    clearHistory: screen.getByRole("button", { name: "Clear search history" }),
    clearSearch: screen.getByRole("button", { name: "Clear thread search" }),
  };
}

it("keeps the search query and results after opening a result", async () => {
  const { app, router, search, results } = await openSearchApp();
  await using _app = app;
  await userEvent.fill(search, "search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);

  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  await expect.element(search).toHaveValue("search-");
  await expect.element(results.getByRole("option")).toHaveLength(2);

  // The mounted second row moves up, and a click on it must use its new place and query.
  await userEvent.fill(search, "search-second");
  await expect.element(results.getByRole("option")).toHaveLength(1);
  await results.getByRole("option", { name: new RegExp(second.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${second.id}`);
  });
  expect(useSearchQueryHistoryStore.getState().queries[0]).toBe("search-second");
});

it("finds threads by the project group's name their rows show", async () => {
  const repositoryIdentity = {
    canonicalKey: "github.com/acme/render",
    locator: {
      source: "git-remote" as const,
      remoteName: "origin",
      remoteUrl: "https://github.com/acme/render.git",
    },
    name: "render",
    displayName: "acme/render",
  };
  // A group takes the repository's name only once it holds a second copy.
  const { app, search, results } = await openSearchApp([], {
    repositoryIdentity,
    extraProjects: [
      { id: ProjectId.make("project-render-copy"), title: "render-copy", repositoryIdentity },
    ],
  });
  await using _app = app;
  await userEvent.fill(search, "acme");
  await expect.element(results.getByRole("option")).toHaveLength(2);
});

it("reopens and clears recent searches", async () => {
  const { app, search, results, recent, clearSearch, clearHistory } = await openSearchApp([
    "search-",
  ]);
  await using _app = app;
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  const saved = recent.getByRole("option", { name: "search-", exact: true });
  await expect.element(saved).toBeVisible();
  await userEvent.fill(search, "no matching thread");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(recent.getByRole("option", { name: "no matching thread" })).toBeVisible();
  await saved.click();
  await expect.element(search).toHaveValue("search-");
  await expect.element(search).toHaveFocus();
  await expect.element(results.getByRole("option")).toHaveLength(2);
  await clearSearch.click();
  await expect.element(saved).toHaveLength(1);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(search).toHaveValue("search-");
  await userEvent.keyboard("{Escape}{Escape}");
  await expect.element(recent).not.toBeInTheDocument();
  await search.click();
  await clearHistory.click();
  await expect.element(search).toHaveFocus();
  await expect.element(search).toHaveValue("");
  await expect.element(recent).not.toBeInTheDocument();
});

it("shares recent searches across tabs and keeps them for the session when storage is full", async () => {
  const { app, router, search, results, recent, clearHistory } = await openSearchApp();
  await using _app = app;
  localStorage.setItem(
    storageKey,
    JSON.stringify({ state: { queries: ["other tab"] }, version: 0 }),
  );
  await userEvent.fill(search, "current tab");
  await userEvent.keyboard("{Escape}");
  await expect.element(recent.getByRole("option", { name: "other tab" })).toBeVisible();
  localStorage.removeItem(storageKey);
  window.dispatchEvent(new StorageEvent("storage", { key: storageKey, storageArea: localStorage }));
  await expect.element(recent).not.toBeInTheDocument();

  const setItem = Storage.prototype.setItem;
  using _quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === storageKey) throw new DOMException("Storage is full", "QuotaExceededError");
    setItem.call(this, key, value);
  });
  await userEvent.fill(search, "search-");
  await results.getByRole("option", { name: new RegExp(first.title) }).click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${first.id}`);
  });
  await userEvent.fill(search, "session only");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(recent.getByRole("option", { name: "search-" })).toBeVisible();
  await expect.element(recent.getByRole("option", { name: "session only" })).toBeVisible();
  await clearHistory.click();
  await expect.element(recent).not.toBeInTheDocument();
});

it("widens the header icon buttons' touch targets without covering each other", async () => {
  const touch = async (enabled: boolean) => {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: 1 });
  };
  await touch(true);
  await using _touch = { [Symbol.asyncDispose]: () => touch(false) };
  const { app } = await openSearchApp();
  await using _app = app;
  const projectsLocator = page.getByRole("combobox", { name: "Projects" });
  await expect.element(projectsLocator).toBeVisible();
  const projects = projectsLocator.element();
  const newThread = page.getByRole("button", { name: "New thread" }).element();
  const hit = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("button");
  const box = newThread.getBoundingClientRect();
  expect(hit(box.left + box.width / 2, box.bottom + 8)).toBe(newThread);
  const edge = projects.getBoundingClientRect();
  expect(hit(edge.right - 2, edge.top + edge.height / 2)).toBe(projects);
});

// Custom (tkstang/reply-asks): guards the seams a nightly port can drop: the reader, the sidebar's list, its row and its menu.
it("lists a thread whose last reply asks something as Blocked, until it is dismissed", async () => {
  localStorage.clear();
  useReplyAsksStore.setState({ records: {}, shown: false });
  const asks = { ...threadWithHistory("asks", 1), group: { id: "crew", name: "Crew" } };
  const done = threadWithHistory("done", 1);
  const spaces = useSidebarSpacesStore.getState();
  using _spaces = { [Symbol.dispose]: () => useSidebarSpacesStore.setState(spaces) };
  useSidebarSpacesStore.setState({
    spaces: [
      {
        id: "done",
        name: "Just done",
        projectKeys: [],
        threadKeys: [`${ENVIRONMENT_ID}:${done.id}`],
      },
    ],
  });
  const replies: Record<string, string> = {
    asks: "The PR is green.\n\n**Needs you:** can it merge?",
    done: "Merged.\n\n**Needs you:** nothing.",
  };
  const reads: string[] = [];
  using _environment = installFakeEnvironment([asks, done], {
    settings: { threadGroupsEnabled: true },
  });
  using _reads = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { readonly threadId: string }) => {
      reads.push(threadId);
      const thread = [asks, done].find((candidate) => candidate.id === threadId)!;
      return Effect.succeed({
        runs: thread.runs,
        plans: [],
        runtimeRequests: [],
        turnItems: [],
        messages: [
          {
            id: MessageId.make(`${threadId}-reply`),
            role: "assistant",
            runId: thread.runs[0]!.id,
            streaming: false,
            text: replies[threadId],
          },
        ],
      });
    },
  );
  using _auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${done.id}`);

  const heading = page.getByTestId("sidebar-needs-input-shelf-toggle");
  // Kept out of Needs you, replies are still read and the row says so in its place. Its name does
  // too, where hovering swaps the label for buttons.
  const blockedRow = page.getByRole("button", { name: /^Thread asks, Blocked/ });
  await expect.element(blockedRow).toBeVisible();
  await expect.element(heading).not.toBeInTheDocument();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show blocked in Needs you" }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(heading).toBeVisible();
  await expect.element(blockedRow).toBeVisible();
  // Each finished run is read once.
  expect(reads.toSorted()).toEqual(["asks", "done"]);

  // Hidden from the heading, shown again from Filters: the heading left with its last row.
  const choice = page.getByRole("menuitemradio", { name: "Show blocked in Needs you" });
  // The sidebar ignores presses on a row it just moved.
  await vi.waitFor(
    async () => {
      await heading.click({ button: "right" });
      expect(choice.query()).not.toBeNull();
    },
    { timeout: 5_000 },
  );
  await choice.click();
  await expect.element(heading).not.toBeInTheDocument();
  // Back in its place it still says so, and so does its group once that is closed.
  await expect.element(blockedRow).toBeVisible();
  const group = page.getByRole("button", { name: /^Crew/ });
  await group.click();
  await expect.element(blockedRow).not.toBeInTheDocument();
  await expect.element(group).toHaveAccessibleName(/Needs you/);
  await group.click();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show blocked in Needs you" }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(heading).toBeVisible();
  heading.element().focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(choice).toBeVisible();
  await userEvent.keyboard("{Escape}");

  // From a Space that leaves it out, only its own switch brings it in.
  await page.getByRole("button", { name: "Just done" }).click();
  await expect.element(heading).not.toBeInTheDocument();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Needs you from all Spaces" }).click();
  await expect.element(heading).not.toBeInTheDocument();
  await page.getByRole("menuitemcheckbox", { name: "Blocked from all Spaces" }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(heading).toBeVisible();

  const row = page.getByRole("navigation").getByText("Thread asks").first();
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Not blocked on me" }).click();
  await expect.element(heading).not.toBeInTheDocument();
});

it("lists threads without their groups, and idle ones in the Inbox, by name", async () => {
  localStorage.clear();
  const group = { id: "crew", name: "Crew" };
  const threads = [
    { ...threadWithHistory("b", 1), group },
    threadWithHistory("c", 1),
    { ...threadWithHistory("a", 1), group },
  ];
  using _sort = {
    [Symbol.dispose]: () => setSidebarSort({ threads: "own", groups: "own", hideGroups: false }),
  };
  using _environment = installFakeEnvironment(threads, {
    settings: { threadGroupsEnabled: true },
  });
  using _auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${threads[1]!.id}`);
  const rows = page.getByRole("button", { name: /^Thread [abc]\b/ });
  const names = () => rows.elements().map((row) => row.getAttribute("aria-label")?.slice(0, 8));
  const heading = page.getByRole("button", { name: /^Crew/ });
  await expect.element(heading).toBeVisible();

  await page.getByRole("button", { name: /^Sort and fold/ }).click();
  await page.getByRole("menuitemradio", { name: "Name" }).first().click();
  await page.getByRole("menuitemcheckbox", { name: "Show groups" }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(heading).not.toBeInTheDocument();
  await vi.waitFor(() => expect(names()).toEqual(["Thread a", "Thread b", "Thread c"]));
  // Its menu still knows the group.
  await rows.first().click({ button: "right" });
  const addToSpace = page.getByRole("menuitem", { name: "Add to Space" });
  await expect.element(page.getByRole("menuitem", { name: "Organize" })).toBeVisible();
  await expect.element(addToSpace).not.toBeInTheDocument();
  await page.getByRole("menuitem", { name: "Organize" }).hover();
  await expect.element(addToSpace).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: /Remove from group/i })).toBeVisible();
  await userEvent.keyboard("{Escape}{Escape}");

  await page.getByRole("button", { name: /^Sidebar Inbox/ }).click();
  await expect.element(page.getByText("Nothing needs you")).toBeVisible();
  await page.getByRole("button", { name: "Inbox filters" }).click();
  await page.getByRole("checkbox", { name: "Show idle threads" }).click();
  await userEvent.keyboard("{Escape}");
  const idle = page.getByRole("button", { name: "Idle · 3" });
  await expect.element(idle).toHaveAttribute("aria-expanded", "true");
  await idle.click();
  await expect.element(idle).toHaveAttribute("aria-expanded", "false");
  expect(names()).toEqual([]);
  await page.getByRole("button", { name: "Inbox filters" }).click();
  await expect.element(page.getByRole("checkbox", { name: "Show idle threads" })).toBeChecked();
  await userEvent.keyboard("{Escape}");
  await idle.click();
  await page.getByRole("button", { name: /^Sort Inbox by/ }).click();
  await page.getByRole("menuitemradio", { name: "Name" }).click();
  await vi.waitFor(() => expect(names()).toEqual(["Thread a", "Thread b", "Thread c"]));
});
