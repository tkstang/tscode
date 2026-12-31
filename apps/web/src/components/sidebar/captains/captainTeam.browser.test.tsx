import "~/index.css";
import { useNeedSnoozes } from "../spaces/needSnoozeStore";
import { runBulkSnooze } from "../bulk/bulkSnooze";
import { scopeThreads } from "../bulk/snoozeScope";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { refreshArchivedThreadsForEnvironment } from "~/lib/archivedThreadsState";
import { readThreadShells } from "~/state/entities";
import { environmentShell } from "~/state/shell";
import { serverEnvironment } from "~/state/server";
import { environmentCatalog } from "~/connection/catalog";
import {
  BearerConnectionCredential,
  BearerConnectionProfile,
  BearerConnectionRegistration,
  BearerConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { ScheduledTaskError } from "@t3tools/contracts/scheduledTask";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  PROJECT_ID,
  replaceFakeThreads,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { centerOf, dragTo, mouse } from "../../../../test/mouseDrag";
import { openApp } from "../../../../test/openApp";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { writeHomeReaderSettings } from "../../home/homeReader";
import { startCaptainTeamReads } from "~/needsYou/captainTeams";
import { readQuestionsNow } from "~/needsYou/openQuestions";
import { useQuestionSources } from "~/needsYou/questionSources";
import { closeSpaceWindow, openSpaceWindow } from "~/spaceWindowStore";
import { useLaunchLinksStore } from "../nesting/launchLinks";
import { useThreadNestingStore } from "../nesting/threadNestingStore";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { returnToThreads } from "../sidebarViewStore";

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

const HOST = "https://switchboard.invalid";
const AT = "2026-03-17T19:12:28.000Z";
const wire = (id: string) => `t3code/${ENVIRONMENT_ID}/${id}`;
const team = (captain: string, mates: readonly string[], more: object = {}) => ({
  captain: wire(captain),
  revision: 1,
  mates: mates.map((id) => ({ key: wire(id), addedAt: AT, by: "operator" })),
  ...more,
});
const question = (id: string, more: object = {}) => ({
  id,
  revision: 1,
  environmentId: ENVIRONMENT_ID,
  threadId: id,
  kind: "approve",
  time: "under a minute",
  question: `May ${id} go live?`,
  options: [{ name: "Go live" }, { name: "Wait" }],
  askedAt: AT,
  ...more,
});

/** A stand-in for Switchboard. Install it after the fake environment, whose fetch it wraps. */
function standIn(teams: readonly object[], questions: readonly object[] = []) {
  localStorage.clear();
  const inner = globalThis.fetch;
  const server = {
    teams,
    refuses: false,
    posts: [] as object[],
    async [Symbol.asyncDispose]() {
      globalThis.fetch = inner;
      writeHomeReaderSettings({ endpoint: "", token: "" });
      // The app already unmounted. Let both readers drop this stand-in's address.
      startCaptainTeamReads()();
      await readQuestionsNow();
      useThreadNestingStore.setState({ placed: {} });
      returnToThreads();
    },
  };
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(HOST)) return inner(input, init);
    if (url === `${HOST}/reader/needs-you`)
      return Response.json(init?.method === "POST" ? {} : { v: 1, questions });
    if (url !== `${HOST}/reader/captains`) return Response.json({}, { status: 404 });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer made-up");
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      server.posts.push(body);
      if (server.refuses) return Response.json({ code: "captains-store-failed" }, { status: 500 });
      if ("isCaptain" in body) {
        server.teams = server.teams.filter(
          (entry) => !("captain" in entry) || entry.captain !== body.captain,
        );
        if (body.isCaptain)
          server.teams = [...server.teams, team("capt", [], { captain: body.captain })];
      } else if ("rest" in body) {
        if (body.captain === wire("next")) return Response.json({}, { status: 400 });
        server.teams = [team("capt", [], { rest: body.rest }), team("next", [])];
      } else server.teams = body.captain === null ? [] : [team("capt", ["mine"])];
    }
    return Response.json({ v: 1, teams: server.teams });
  };
  writeHomeReaderSettings({ endpoint: HOST, token: "made-up" });
  return server;
}

const rowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`)!;

function restoreSpacesAfterTest() {
  const previous = useSidebarSpacesStore.getState();
  return {
    [Symbol.dispose]() {
      useSidebarSpacesStore.setState(previous);
    },
  };
}

const captain = { ...threadWithHistory("capt", 1), title: "[Capt] Harbor" };

it("keeps a captain and its waiting first mate out of the project folder's preview and count", async () => {
  using _environment = installFakeEnvironment([
    captain,
    threadWithHistory("first", 1),
    ...Array.from({ length: 7 }, (_, i) => threadWithHistory(`boat-${i}`, 1)),
  ]);
  await using _server = standIn(
    [team("capt", ["first"], { firstMate: wire("first") })],
    [question("first")],
  );
  await page.viewport(1400, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/capt`, () => {
    __setClientSettingsForTests({ ...getClientSettings(), boringSidebarEnabled: true });
  });
  const folder = page.getByTestId("sidebar-project-folder");
  await expect.element(folder).toBeVisible();
  await vi.waitFor(() =>
    expect(rowOf("capt")?.closest("li")?.dataset.sidebarSection).toBe("captains"),
  );
  await vi.waitFor(() =>
    expect(rowOf("capt").getAttribute("aria-label")).toContain("1 needs you · 1 mate"),
  );
  expect(rowOf("first")).toBeNull();
  await page.getByText("Show 1 more", { exact: true }).click();
  expect(document.querySelectorAll(`[data-sidebar-row="${ENVIRONMENT_ID}:capt"]`)).toHaveLength(1);
  expect(rowOf("first")).toBeNull();
  await folder.getByRole("button", { name: "render", exact: true }).click();
  await expect.element(folder.getByText("7")).toBeInTheDocument();
  await app.router.navigate({ href: `/${ENVIRONMENT_ID}/first` });
  await vi.waitFor(() => expect(rowOf("first")?.getAttribute("aria-current")).toBe("page"));
});

it("a drop on a captain joins its team instead of nesting, with Undo, and a refusal puts it back", async () => {
  using _environment = installFakeEnvironment(
    [threadWithHistory("open", 1), captain, threadWithHistory("mine", 1)],
    { acceptCommands: true },
  );
  await using server = standIn([]);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/open`);
  await vi.waitFor(() => expect(rowOf("mine")).not.toBeNull());
  const drop = async () => {
    const target = centerOf(rowOf("capt"));
    await dragTo(centerOf(rowOf("mine")), target);
    await expect.element(page.getByText("Add to Harbor’s crew")).toBeVisible();
    await mouse("mouseReleased", target, false);
  };
  await drop();
  await expect.element(page.getByText("Added to Harbor’s crew")).toBeVisible();
  expect(server.posts).toEqual([{ v: 1, thread: wire("mine"), captain: wire("capt") }]);
  expect(useThreadNestingStore.getState().placed).toEqual({});
  await page.getByRole("button", { name: "Undo" }).click();
  await vi.waitFor(() =>
    expect(server.posts.at(-1)).toEqual({ v: 1, thread: wire("mine"), captain: null }),
  );

  server.refuses = true;
  await drop();
  await expect.element(page.getByText("Couldn’t change the crew")).toBeVisible();
  await userEvent.click(rowOf("mine"), { button: "right" });
  await page.getByRole("menuitem", { name: "Organize" }).click();
  await expect
    .element(page.getByRole("menuitem", { name: "Add to a captain’s crew" }))
    .toBeVisible();
  expect(page.getByRole("menuitem", { name: /^Leave/ }).elements()).toEqual([]);
});

// custom: the global count must survive a live move out of Needs you (tkstang/captains-section)
it("moves a waiting thread on promotion and demotion, and opens folded Needs you from the status line", async () => {
  using _environment = installFakeEnvironment(
    [
      { ...captain, title: "Harbor" },
      threadWithHistory("asks", 1),
      {
        ...threadWithHistory("pin", 1),
        shell: { pinnedAt: DateTime.makeUnsafe(AT), pinOrderKey: "a5" },
      },
    ],
    { acceptCommands: true },
  );
  await using _server = standIn([], [question("capt"), question("asks")]);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/capt`);
  const waiting = page.getByTestId("sidebar-needs-input-shelf-toggle");
  const section = page.getByTestId("sidebar-captains-section");
  const organize = async (action: string) => {
    // A newly arrived request can move this row under the pointer (tkstang/superpinned-section).
    rowOf("capt").focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await page.getByRole("menuitem", { name: "Organize" }).click();
    await page.getByRole("menuitem", { name: action }).click();
  };
  await vi.waitFor(() => expect(waiting.element().textContent).toContain("2"));
  await organize("Promote to captain");
  await vi.waitFor(() => expect(waiting.element().textContent).toContain("1"));
  await expect.element(section.getByText("Harbor")).toBeVisible();
  rowOf("capt").focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(waiting).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  const pinned = page.getByTestId("sidebar-pinned-shelf-toggle");
  await expect.element(pinned).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(rowOf("pin"));
  await waiting.click();
  await expect.element(waiting).toHaveAttribute("aria-expanded", "false");
  const status = page.getByRole("button", { name: "2 need you", exact: true });
  (status.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(waiting).toHaveAttribute("aria-expanded", "true");
  await expect.element(waiting).toHaveFocus();
  expect(rowOf("capt").getAttribute("aria-current")).toBe("page");
  expect(rowOf("capt").closest("li")?.dataset.sidebarSection).toBe("captains");
  expect(document.querySelector('[data-custom="sidebar-status-strip"]')?.textContent).toContain(
    "2 need you",
  );
  await organize("Demote captain");
  await expect.element(section).not.toBeInTheDocument();
  await vi.waitFor(() => expect(waiting.element().textContent).toContain("2"));
  expect(rowOf("capt").closest("li")?.dataset.sidebarSection).toBe("needsInput");
});

// custom: the Space can bring a request back without bringing a tile back (tkstang/captains-section)
it("keeps a settled captain's open question in Needs you across Spaces", async () => {
  using _environment = installFakeEnvironment([
    { ...captain, shell: { settledOverride: "settled", settledAt: DateTime.makeUnsafe(AT) } },
    threadWithHistory("here", 1),
  ]);
  await using _server = standIn([], [question("capt")]);
  using _cleanup = restoreSpacesAfterTest();
  useSidebarSpacesStore.setState({
    spaces: [
      { id: "garden", name: "Garden", projectKeys: [], threadKeys: [ENVIRONMENT_ID + ":here"] },
    ],
    needsInputEverySpace: true,
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/here`);
  await expect.element(page.getByTestId("sidebar-needs-input-shelf-toggle")).toBeVisible();
  await page.getByRole("button", { name: /^Garden/ }).click();
  await vi.waitFor(() =>
    expect(useSidebarSpacesStore.getState().selection?.spaceId).toBe("garden"),
  );
  await vi.waitFor(() =>
    expect(rowOf("capt")?.closest("li")?.dataset.sidebarSection).toBe("needsInput"),
  );
  expect(page.getByTestId("sidebar-captains-section").elements()).toHaveLength(0);
});

it("keeps guests above an empty Space without counting them or repeating the open captain", async () => {
  using _environment = installFakeEnvironment([captain, threadWithHistory("watch", 1)]);
  await using _server = standIn([team("watch", [], { rest: true })], [question("capt")]);
  using _cleanup = restoreSpacesAfterTest();
  useSidebarSpacesStore.setState({
    spaces: [{ id: "garden", name: "Garden", projectKeys: [] }],
    needsInputEverySpace: false,
  });
  await page.viewport(1400, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/watch`);
  await vi.waitFor(() =>
    expect(rowOf("watch")?.closest("li")?.dataset.sidebarSection).toBe("captains"),
  );
  await page.getByRole("button", { name: "Garden", exact: true }).click();
  await vi.waitFor(() => expect(rowOf("capt")).toBeNull());
  expect(rowOf("watch").closest("li")?.dataset.sidebarSection).toBe("captains");
  await app.router.navigate({ href: "/settings/captains" });
  await expect.element(page.getByRole("radio", { name: "Only in their Space" })).toBeChecked();
  await page.getByRole("radio", { name: "In every Space" }).click();
  await app.router.navigate({ href: `/${ENVIRONMENT_ID}/capt` });
  await vi.waitFor(() =>
    expect(rowOf("capt")?.closest("li")?.dataset.sidebarSection).toBe("captains"),
  );
  expect(document.querySelectorAll(`[data-sidebar-row="${ENVIRONMENT_ID}:capt"]`)).toHaveLength(1);
  const empty = page.getByText("No threads yet", { exact: true });
  await expect.element(empty).toBeVisible();
  expect(empty.element().getBoundingClientRect().top).toBeGreaterThan(
    rowOf("capt").getBoundingClientRect().bottom,
  );
  expect(document.querySelector('[data-space-id="garden"]')?.getAttribute("aria-label")).toBe(
    "Garden",
  );
  expect(document.querySelector('[data-custom="sidebar-status-strip"]')?.textContent).toContain(
    "1 needs you",
  );
  useSidebarSpacesStore.setState({ needsInputEverySpace: true });
  await app.router.navigate({ href: `/${ENVIRONMENT_ID}/watch` });
  await vi.waitFor(() => expect(rowOf("watch")?.getAttribute("aria-current")).toBe("page"));
  expect(document.querySelectorAll(`[data-sidebar-row="${ENVIRONMENT_ID}:capt"]`)).toHaveLength(1);
  expect(
    rowOf("watch").compareDocumentPosition(rowOf("capt")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

// custom: borrowing a captain's tile never gives its crew another membership (tkstang/snooze-needs)
it("keeps a guest captain’s tile and counts its crew from the open Space", async () => {
  using _environment = installFakeEnvironment([
    captain,
    threadWithHistory("first", 1),
    threadWithHistory("other", 1),
  ]);
  await using _server = standIn(
    [team("capt", ["first"], { rest: true, firstMate: wire("first") })],
    [question("capt"), question("first")],
  );
  using _cleanup = restoreSpacesAfterTest();
  useSidebarSpacesStore.setState({
    spaces: [
      {
        id: "garden",
        name: "Garden",
        projectKeys: [],
        threadKeys: [ENVIRONMENT_ID + ":capt", ENVIRONMENT_ID + ":first"],
      },
      { id: "studio", name: "Studio", projectKeys: [], threadKeys: [ENVIRONMENT_ID + ":other"] },
    ],
    needsInputEverySpace: true,
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/other`, () => {
    __setClientSettingsForTests({ ...getClientSettings(), timestampFormat: "24-hour" });
  });
  const tile = (count: number) =>
    vi.waitFor(() =>
      expect(rowOf("capt")?.getAttribute("aria-label")).toContain(count + " need you"),
    );
  await page.getByRole("button", { name: /^Studio/ }).click();
  await tile(2);
  const garden = page.getByRole("button", { name: /^Garden/ });
  await userEvent.click(garden, { button: "right" });
  await page.getByText("Snooze Space", { exact: true }).click();
  await page.getByRole("menuitem", { name: /Tomorrow/ }).click();
  await tile(0);
  expect(garden.element().getAttribute("aria-label")).toContain("09:00");
  await userEvent.click(garden, { button: "right" });
  page.getByRole("button", { name: "More icons…" }).element().focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement?.textContent).toBe("Wake");
  await userEvent.keyboard("{Escape}");
  await garden.click();
  await tile(2);
  await page.getByRole("button", { name: "Wake", exact: true }).first().click();
  await page.getByRole("button", { name: /^Studio/ }).click();
  await tile(2);
});

it("holds only the current approval under a captain and leaves its thread awake", async () => {
  const mate = (id: string) => ({
    ...threadWithHistory("mate", 1),
    shell: {
      pendingRuntimeRequest: {
        id: RuntimeRequestId.make(id),
        kind: "command" as const,
        createdAt: DateTime.makeUnsafe(AT),
      },
    },
  });
  using _environment = installFakeEnvironment([captain, mate("first")]);
  await using _server = standIn([team("capt", ["mate"], { firstMate: wire("mate") })]);
  const before = useNeedSnoozes.getState();
  using _restore = {
    [Symbol.dispose]() {
      useNeedSnoozes.setState(before);
    },
  };
  await page.viewport(1400, 980);
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/capt");
  const hat = page.getByRole("button", { name: "Captains, 1 needs approval" });
  await expect.element(hat).toBeVisible();
  await userEvent.click(rowOf("capt"), { button: "right" });
  await expect
    .element(page.getByRole("menuitem", { name: "Snooze all threads" }))
    .toHaveAttribute("aria-disabled", "true");
  await page.getByRole("menuitem", { name: "Snooze all needs you" }).click();
  await page.getByRole("menuitem", { name: /Tomorrow/ }).click();
  await expect.element(hat).not.toBeInTheDocument();
  expect(rowOf("capt").querySelector(".bg-warning")).toBeNull();
  expect(dispatchedCommands().some((command) => command.type === "thread.snooze")).toBe(false);
  replaceFakeThreads([captain, mate("second")]);
  await expect.element(hat).toBeVisible();
});

it("ends a captain's snooze where another crew begins", async () => {
  const key = (id: string) => ENVIRONMENT_ID + ":" + id;
  using _environment = installFakeEnvironment([
    captain,
    { ...threadWithHistory("reef", 1), title: "[Capt] Reef" },
    ...["mate", "below", "reefs", "theirs"].map((id) => threadWithHistory(id, 1)),
  ]);
  await using _server = standIn([team("capt", ["mate"]), team("reef", ["theirs"])]);
  const before = useThreadNestingStore.getState();
  using _restore = {
    [Symbol.dispose]() {
      useThreadNestingStore.setState(before);
    },
  };
  useThreadNestingStore.setState({
    placed: {
      [key("below")]: key("mate"),
      [key("reef")]: key("mate"),
      [key("reefs")]: key("reef"),
      [key("theirs")]: key("below"),
    },
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/capt");
  const ids = () =>
    scopeThreads({ kind: "captain", id: key("capt") })
      .threads.map((thread) => String(thread.id))
      .sort();
  await expect.poll(ids).toEqual(["below", "capt", "mate"]);
});

it("still reaches the threads without a captain once they are snoozed", async () => {
  const snoozed = {
    snoozedAt: DateTime.makeUnsafe(AT),
    snoozedUntil: DateTime.makeUnsafe("2099-01-01T00:00:00Z"),
  };
  using _environment = installFakeEnvironment([
    captain,
    threadWithHistory("awake", 1),
    { ...threadWithHistory("asleep", 1), shell: snoozed },
  ]);
  await using _server = standIn([team("capt", [], { rest: true })]);
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/capt");
  const ids = () =>
    scopeThreads({ kind: "captain", id: ENVIRONMENT_ID + ":capt" })
      .threads.map((thread) => String(thread.id))
      .sort();
  await expect.poll(ids).toEqual(["asleep", "awake", "capt"]);
  // Lists and numbers still leave it out.
  expect(useQuestionSources.getState().rest?.get(ENVIRONMENT_ID + ":asleep")).toBe(false);
});

it("leaves alone and names threads that can still be another captain's, and learns whose they are", async () => {
  const key = (id: string) => ENVIRONMENT_ID + ":" + id;
  const until = "2099-01-01T00:00:00.000Z";
  // The list lacks `gone`, which started one of these. Nested under that one is a settled thread,
  // which has no place of its own. A settled captain ends the way up.
  const settled = { settledOverride: "settled" as const };
  using _environment = installFakeEnvironment(
    [
      captain,
      { ...threadWithHistory("reef", 1), title: "[Capt] Reef" },
      { ...threadWithHistory("old", 1), title: "[Capt] Old", shell: settled },
      { ...threadWithHistory("under", 1), shell: settled },
      ...["loose", "started", "olds"].map((id) => threadWithHistory(id, 1)),
    ],
    { acceptCommands: true },
  );
  const asked: string[] = [];
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  using _record = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { threadId: string }) => {
      // The app also reads the threads it knows.
      if (threadId !== "gone" && threadId !== "lost") return Effect.never;
      asked.push(threadId);
      const launchedFrom = { threadId: ThreadId.make("reef") };
      return Effect.promise(() => answered).pipe(Effect.as({ thread: { launchedFrom } }));
    },
  );
  await using _server = standIn([team("capt", [], { rest: true }), team("reef", [])]);
  const before = { links: useLaunchLinksStore.getState(), nests: useThreadNestingStore.getState() };
  using _restore = {
    [Symbol.dispose]() {
      useLaunchLinksStore.setState(before.links);
      useThreadNestingStore.setState(before.nests);
    },
  };
  useThreadNestingStore.setState({ placed: { [key("under")]: key("started") } });
  useLaunchLinksStore.setState({
    links: { [key("started")]: key("gone"), [key("olds")]: key("old"), [key("old")]: key("lost") },
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/capt");
  const scope = { kind: "captain" as const, id: key("capt") };
  const crew = () => {
    const { threads, unsure } = scopeThreads(scope);
    return [threads, unsure].map((list) => list.map(({ id }) => String(id)).sort());
  };
  await expect.poll(crew).toEqual([
    ["capt", "loose", "olds"],
    ["started", "under"],
  ]);
  await runBulkSnooze(scope, "sleep", until);
  const slept = () =>
    dispatchedCommands()
      .flatMap((command) => (command.type === "thread.snooze" ? [String(command.threadId)] : []))
      .sort();
  expect(slept()).toEqual(["loose", "olds"]);
  await expect
    .element(page.getByText("Skipped or incomplete: Thread started", { exact: true }))
    .toBeVisible();
  expect(asked).toEqual(["gone"]);
  answer();
  await expect.poll(crew).toEqual([["capt", "loose", "olds"], []]);
});

it("keeps a first mate and its branch with their captain even outside its Space", async () => {
  using _environment = installFakeEnvironment([
    captain,
    ...["first", "helper", "other"].map((id) => threadWithHistory(id, 1)),
  ]);
  await using _server = standIn(
    [team("capt", ["first", "other"], { firstMate: wire("first") })],
    [question("first"), question("helper")],
  );
  using _cleanup = restoreSpacesAfterTest();
  useSidebarSpacesStore.setState({
    spaces: [
      {
        id: "garden",
        name: "Garden",
        projectKeys: [],
        threadKeys: ["first", "helper", "other"].map((id) => ENVIRONMENT_ID + ":" + id),
      },
    ],
    needsInputEverySpace: false,
  });
  useThreadNestingStore.setState({
    placed: { [ENVIRONMENT_ID + ":helper"]: ENVIRONMENT_ID + ":first" },
  });
  await page.viewport(1400, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/other`);
  await vi.waitFor(() =>
    expect(rowOf("capt")?.getAttribute("aria-label")).toContain("2 need you · 2 mates"),
  );
  expect(rowOf("first")).toBeNull();
  expect(rowOf("helper")).toBeNull();
  expect(rowOf("other")).not.toBeNull();
  await app.router.navigate({ href: `/${ENVIRONMENT_ID}/first` });
  await vi.waitFor(() => expect(rowOf("first")?.getAttribute("aria-current")).toBe("page"));
  expect(rowOf("helper")).toBeNull();
  await app.router.navigate({ href: `/${ENVIRONMENT_ID}/other` });
  await page.getByRole("button", { name: /^Garden/ }).click();
  await vi.waitFor(() => expect(rowOf("capt")).toBeNull());
  expect(rowOf("first")).toBeNull();
  expect(rowOf("helper")).toBeNull();
  await expect.element(page.getByRole("button", { name: "Captains, 1 needs you" })).toBeVisible();

  // The Space window has no hat to carry the requests when the captain is elsewhere.
  const frame = document.createElement("iframe");
  document.body.append(frame);
  using _popup = vi.spyOn(window, "open").mockReturnValue(frame.contentWindow);
  using _window = {
    [Symbol.dispose]() {
      closeSpaceWindow("garden");
      frame.remove();
    },
  };
  await openSpaceWindow("garden", () => import("../../threadPopoutChat"));
  const inGarden = (id: string) =>
    frame.contentDocument!.querySelector(`[data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`);
  await vi.waitFor(() => expect(inGarden("first")).not.toBeNull());
  expect(inGarden("helper")).not.toBeNull();
  expect(inGarden("capt")).toBeNull();
  expect(rowOf("first")).toBeNull();
  useSidebarSpacesStore.getState().toggleMember("garden", "threadKeys", ENVIRONMENT_ID + ":capt");
  await vi.waitFor(() =>
    expect(inGarden("capt")?.getAttribute("aria-label")).toContain("2 need you"),
  );
  expect(inGarden("first")).toBeNull();
  expect(inGarden("helper")).toBeNull();
  useSidebarSpacesStore.getState().toggleMember("garden", "threadKeys", ENVIRONMENT_ID + ":capt");
  useSidebarSpacesStore.setState({ hiddenThreadKeys: [ENVIRONMENT_ID + ":capt"] });
  await vi.waitFor(() => expect(rowOf("first")).not.toBeNull());
  expect(rowOf("helper")).not.toBeNull();
});

it.each([
  { who: "a mate’s with mates hidden", more: {}, hides: "true" },
  { who: "a first mate’s", more: { firstMate: wire("mate") }, hides: "false" },
])("shows $who approval on the tile and the footer hat", async ({ more, hides }) => {
  using _environment = installFakeEnvironment([
    captain,
    {
      ...threadWithHistory("mate", 1),
      shell: {
        pendingRuntimeRequest: {
          id: RuntimeRequestId.make("approval"),
          kind: "command",
          createdAt: DateTime.makeUnsafe(AT),
        },
      },
    },
  ]);
  await using _server = standIn([team("capt", ["mate"], more)]);
  localStorage.setItem("tkstang:captain-team:hide-mates", hides);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/capt`);
  await expect
    .element(page.getByRole("button", { name: "Captains, 1 needs approval" }))
    .toBeVisible();
  expect(rowOf("mate")).toBeNull();
  expect(rowOf("capt").querySelector(".bg-warning")).not.toBeNull();
});

it("a captain answers for its team and keeps its place while it speaks for hidden mates", async () => {
  using _environment = installFakeEnvironment(
    [
      { ...captain, title: "Harbor" },
      { ...threadWithHistory("asks", 1), title: "Boats" },
      { ...threadWithHistory("helper", 1), title: "Sails" },
      { ...threadWithHistory("other", 1), title: "Paint" },
    ],
    { acceptCommands: true },
  );
  await using _server = standIn(
    [team("capt", ["asks", "other"])],
    [question("asks"), question("helper", { kind: "review", time: "5-15 minutes" })],
  );
  // The first is also nested under the captain by hand, which must not show its question again.
  useThreadNestingStore.setState({
    placed: {
      [`${ENVIRONMENT_ID}:asks`]: `${ENVIRONMENT_ID}:capt`,
      [`${ENVIRONMENT_ID}:helper`]: `${ENVIRONMENT_ID}:other`,
    },
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/capt`);
  const panel = page.getByRole("region", { name: "Needs you" });
  await expect.element(panel.getByText("May asks go live?")).toBeVisible();
  await expect.element(panel.getByText("May helper go live?")).toBeVisible();
  expect(panel.getByText("May asks go live?").elements()).toHaveLength(1);

  const heading = page.getByTestId("sidebar-needs-input-shelf-toggle");
  await expect.element(heading).toBeVisible();
  expect(rowOf("asks").closest("li")?.dataset.sidebarSection).toBe("needsInput");
  await vi.waitFor(() => expect(rowOf("other")).not.toBeNull());
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Hide captains’ mates" }).click();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => {
    for (const id of ["asks", "helper", "other"]) expect(rowOf(id)).toBeNull();
  });
  await vi.waitFor(() =>
    expect(rowOf("capt").getAttribute("aria-label")).toContain("2 need you · 2 mates"),
  );
  await expect.element(page.getByText("1 needs you")).toBeVisible();
  const section = page.getByTestId("sidebar-captains-section");
  await expect.element(section.getByText("Harbor", { exact: true })).toBeVisible();
  await expect.element(heading).not.toBeInTheDocument();

  await panel.getByRole("button", { name: "Go live" }).first().click();
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().flatMap((command) =>
        command.type === "message.dispatch" ? [[String(command.threadId), command.text]] : [],
      ),
    ).toEqual([["asks", "> May asks go live?\n\nGo live"]]),
  );
});

it("keeps unassigned needs visible and restores the previous captain when moving them fails", async () => {
  using _environment = installFakeEnvironment(
    [
      { ...captain, title: "Harbor" },
      { ...threadWithHistory("next", 1), title: "Dock" },
      { ...threadWithHistory("other", 1), title: "Sails" },
      { ...threadWithHistory("job", 1), title: "Check tides", shell: { tags: ["automation"] } },
    ],
    { acceptCommands: true },
  );
  await using server = standIn(
    [team("capt", [], { rest: true }), team("next", [])],
    [question("other"), question("job")],
  );
  localStorage.setItem("tkstang:captain-team:hide-mates", "true");
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/capt`);
  const panel = page.getByRole("region", { name: "Needs you" });
  await expect.element(panel.getByText("May other go live?")).toBeVisible();
  expect(panel.getByText("May job go live?").elements()).toHaveLength(0);
  expect(rowOf("other")).not.toBeNull();
  const section = page.getByTestId("sidebar-captains-section");
  const listed = () =>
    Array.from(section.element().querySelectorAll("[data-thread-item]"), (item) =>
      item.getAttribute("data-thread-item"),
    );
  await vi.waitFor(() =>
    expect(listed()).toEqual([`${ENVIRONMENT_ID}:capt`, `${ENVIRONMENT_ID}:next`]),
  );
  rowOf("capt").focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(rowOf("next"));
  await userEvent.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(rowOf("capt"));
  await page.getByRole("button", { name: /^Captains/ }).click();
  await expect.element(page.getByText("0 mates and 1 other")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(rowOf("next")).not.toBeNull());
  await userEvent.click(rowOf("next"), { button: "right" });
  await page.getByRole("menuitem", { name: "Organize" }).click();
  await page.getByText("Look after threads without a captain").click();
  await expect.element(page.getByText("Couldn’t change the crew")).toBeVisible();
  expect(server.posts).toEqual([
    { v: 1, captain: wire("capt"), rest: false },
    { v: 1, captain: wire("next"), rest: true },
    { v: 1, captain: wire("capt"), rest: true },
  ]);
  await expect.element(panel.getByText("May other go live?")).toBeVisible();
});

it("groups schedules on the first mate, opens its captain’s list and rolls back a refused pause", async () => {
  const first = { ...threadWithHistory("first", 1), title: "Harbor watch" };
  using _environment = installFakeEnvironment([
    captain,
    first,
    threadWithHistory("dock", 1),
    threadWithHistory("sails", 1),
  ]);
  await using _server = standIn([
    team("capt", ["first", "dock", "sails"], { firstMate: wire("first") }),
  ]);
  const task = {
    id: "tides",
    title: "Check tides",
    prompt: "Read the tide tables.",
    enabled: true,
    createdFrom: { threadId: captain.id },
    projectId: PROJECT_ID,
    threadId: first.id,
    schedule: { type: "interval", everyMs: 1_800_000 },
    nextRunAt: AT,
    lastRunAt: null,
    lastRunStatus: "never",
    updatedAt: AT,
  };
  const tasks = [
    task,
    { ...task, id: "winds", title: "Check winds", createdFrom: { threadId: first.id } },
    { ...task, id: "flags", title: "Raise flags", threadId: "dock", lastRunStatus: "failed" },
    {
      ...task,
      id: "private",
      title: "Other schedule",
      threadId: null,
      createdFrom: { threadId: "dock" },
    },
  ];
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.concat(Stream.succeed({ tasks }), Stream.never),
  );
  // The sidebar's task stream survives earlier app mounts in this file.
  appAtomRegistry.refresh(
    serverEnvironment.scheduledTasksLive({ environmentId: ENVIRONMENT_ID, input: {} }),
  );
  const reply = Deferred.makeUnsafe<never, ScheduledTaskError>();
  using _toggle = answerRpc(WS_METHODS.scheduledTasksSetEnabled, () => Deferred.await(reply));
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/capt`);
  await page.getByRole("button", { name: /^Captains/ }).click();
  const crew = page.getByRole("list", { name: "Captains" });
  const link = crew.getByRole("link", { name: /^2 automations · next/ });
  await expect.element(link).toBeVisible();
  expect(rowOf("first").contains(link.element())).toBe(true);
  expect(crew.getByRole("switch").elements()).toHaveLength(0);
  await expect.element(crew.getByRole("button", { name: "Quiet 1" })).toBeVisible();
  const fold = crew.getByRole("button", { name: "Automations 1" });
  await fold.click();
  await expect
    .element(crew.getByRole("button", { name: "Automations Failed 1" }))
    .toHaveAttribute("aria-expanded", "false");
  expect(rowOf("dock")).toBeNull();
  await link.click();
  await expect.element(page.getByRole("button", { name: "Captain · Harbor" })).toBeVisible();
  expect(page.getByRole("switch", { name: "Other schedule" }).elements()).toHaveLength(0);
  const control = page.getByRole("switch", { name: "Check tides" });
  await expect.element(control).toBeChecked();
  await control.click();
  await expect.element(control).not.toBeChecked();
  Deferred.doneUnsafe(reply, Effect.fail(new ScheduledTaskError({ message: "Refused" })));
  await expect.element(page.getByText("Could not update automation")).toBeVisible();
  await expect.element(control).toBeChecked();
  await expect.element(control).toBeEnabled();
});

// custom: use the real file picker input, crop encoder and row menu (tkstang/thread-icons)
it("applies a cropped captain picture, resets to the hat and undoes the reset", async () => {
  using _environment = installFakeEnvironment([captain, threadWithHistory("other", 1)]);
  await using _server = standIn([]);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/capt`);
  const change = async () => {
    await userEvent.click(rowOf("capt"), { button: "right" });
    await page.getByRole("menuitem", { name: "Organize" }).click();
    await page.getByRole("menuitem", { name: "Change icon…" }).click();
  };
  await expect.element(page.getByTestId("sidebar-captains-section")).toBeVisible();
  await change();
  await page.getByRole("button", { name: "Picture", exact: true }).click();
  const canvas = document.createElement("canvas");
  canvas.width = 300;
  canvas.height = 200;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#37bba2";
  context.fillRect(0, 0, 150, 200);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!)));
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input[type="file"]')!;
  await userEvent.upload(input, new File([blob], "leaf.png", { type: "image/png" }));
  const zoom = page.getByRole("slider", { name: "Zoom" });
  await expect.element(zoom).toBeVisible();
  (zoom.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  const square = page.getByRole("group", { name: "Move picture with arrow keys" });
  (square.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  await page.getByRole("button", { name: "Save icon" }).click();
  const image = () => rowOf("capt").querySelector("img");
  await vi.waitFor(() => expect(image()?.naturalWidth).toBe(192));
  expect(image()?.naturalHeight).toBe(192);
  const src = image()!.src;
  await change();
  await page.getByRole("button", { name: "Use the hat" }).click();
  await vi.waitFor(() => expect(image()).toBeNull());
  await page.getByRole("button", { name: "Undo" }).first().click();
  await vi.waitFor(() => expect(image()?.src).toBe(src));
});

it("keeps another device’s later icon when the earlier change is undone", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("bay", 1)]);
  await using _server = standIn([team("bay", [])]);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/bay`);
  const { openThreadIcon } = await import("../../threadIcons/dialog");
  const { mergeStoredIcons, useThreadIcons } = await import("../../threadIcons/store");
  const key = `${ENVIRONMENT_ID}:bay`;
  openThreadIcon(key, "Bay");
  await page.getByRole("button", { name: "Save icon" }).click();
  const written = useThreadIcons.getState().document.entries[key]!;
  const later = {
    ...written,
    by: "other-device",
    at: written.at + 1,
  };
  mergeStoredIcons({ version: 1, entries: { [key]: later } });
  await page.getByRole("button", { name: "Undo" }).first().click();
  expect(useThreadIcons.getState().document.entries[key]).toEqual(later);
});

it("opens the old Sidebar link and demotes the right captain from Settings, with Undo", async () => {
  using _environment = installFakeEnvironment([
    { ...captain, title: "Harbor" },
    threadWithHistory("mine", 1),
  ]);
  const other = EnvironmentId.make("other");
  const remote = `t3code/${other}/capt`;
  await using server = standIn([
    team("capt", []),
    team("capt", ["mine"], { captain: remote, firstMate: wire("mine"), rest: true }),
  ]);
  await page.viewport(1280, 900);
  await using cleanup = new AsyncDisposableStack();
  cleanup.defer(async () => {
    await runAtomCommand(appAtomRegistry, environmentCatalog.remove, other);
  });
  await using app = await openApp("/settings/sidebar#sidebar-captains");
  const target = { environmentId: other, label: "North Pier", connectionId: "bearer:other" };
  await runAtomCommand(
    appAtomRegistry,
    environmentCatalog.register,
    new BearerConnectionRegistration({
      target: new BearerConnectionTarget(target),
      profile: new BearerConnectionProfile({
        ...target,
        httpBaseUrl: "http://other.test",
        wsBaseUrl: "ws://other.test",
      }),
      credential: new BearerConnectionCredential({ token: "made-up" }),
    }),
  );
  const actions = page.getByRole("button", { name: "Actions for Harbor" });
  await expect.element(actions.nth(1)).toBeVisible();
  expect(app.router.state.location.pathname).toBe("/settings/captains");
  const pier = page.getByRole("listitem").filter({ hasText: "North Pier" });
  const menu = actions.first();
  await expect.element(menu).toHaveAccessibleDescription("North Pier");
  await expect
    .element(pier.getByRole("link", { name: "Harbor" }))
    .toHaveAccessibleDescription("North Pier");
  await expect
    .element(pier.getByRole("button", { name: "Change icon for Harbor" }))
    .toHaveAccessibleDescription("North Pier");
  await menu.click();
  await page.getByRole("menuitem", { name: "Demote captain" }).click();
  await expect.element(pier).not.toBeInTheDocument();
  await expect.element(actions).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await vi.waitFor(() =>
    expect(server.posts).toEqual([
      { v: 1, captain: remote, isCaptain: false },
      { v: 1, captain: remote, isCaptain: true },
      { v: 1, thread: wire("mine"), captain: remote },
      { v: 1, captain: remote, firstMate: wire("mine") },
      { v: 1, captain: remote, rest: true },
    ]),
  );
});

it.each([
  { role: "first mate", reassigned: team("other", ["mine"], { firstMate: wire("mine") }) },
  { role: "responsibility for unassigned threads", reassigned: team("other", [], { rest: true }) },
])("refuses the entire Undo after another captain gets the $role", async ({ reassigned }) => {
  using _environment = installFakeEnvironment([
    { ...captain, title: "Harbor" },
    { ...threadWithHistory("other", 1), title: "Cove" },
    threadWithHistory("mine", 1),
  ]);
  await using server = standIn([
    team("capt", ["mine"], { firstMate: wire("mine"), rest: true }),
    team("other", []),
  ]);
  await using _app = await openApp("/settings/captains");
  await page.getByRole("button", { name: "Actions for Harbor" }).click();
  // The reply to the demotion includes a later assignment from another device.
  server.teams = [reassigned];
  await page.getByRole("menuitem", { name: "Demote captain" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.element(page.getByText("Couldn’t undo the crew change")).toBeVisible();
  expect(server.posts).toEqual([{ v: 1, captain: wire("capt"), isCaptain: false }]);
});

it("names missing captains and allows demoting an unloaded first mate", async () => {
  using _environment = installFakeEnvironment(
    [captain, { ...threadWithHistory("past", 1), title: "Old Wharf", olderSettled: true }],
    { settings: { hiddenThreadTags: ["quiet"] } },
  );
  const reads: string[] = [];
  using _archive = answerRpc(ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot, (_, id) => {
    reads.push(appAtomRegistry.get(environmentShell.statusAtom(id)));
    const archived = {
      ...readThreadShells()[0]!.source,
      id: ThreadId.make("closed"),
      title: "Boathouse",
      tags: ["quiet"],
      archivedAt: DateTime.makeUnsafe(AT),
    };
    return Effect.succeed({
      schemaVersion: 1,
      snapshotSequence: 1,
      projects: [],
      threads: [archived],
    });
  });
  // Earlier mounts can leave the shared archive query waiting on the fake socket.
  refreshArchivedThreadsForEnvironment(ENVIRONMENT_ID);
  await using server = standIn([
    team("capt", ["away"], { firstMate: wire("away") }),
    team("past", []),
    team("closed", []),
  ]);
  await using _app = await openApp("/settings/captains");
  const archived = page.getByRole("listitem").filter({ hasText: "Boathouse" });
  await expect.element(archived.getByText("Archived")).toBeVisible();
  expect(reads).toEqual(["live"]);
  const past = page.getByRole("listitem").filter({ hasText: "Old Wharf" });
  await expect.element(past.getByText("Settled")).toBeVisible();
  expect(past.getByRole("button").elements()).toHaveLength(0);
  await page.getByRole("button", { name: "Actions for Harbor" }).click();
  expect(page.getByRole("menuitem", { name: "Open first mate" }).elements()).toHaveLength(0);
  await page.getByRole("menuitem", { name: "Demote first mate" }).click();
  await expect.element(page.getByText("Demoted first mate")).toBeVisible();
  expect(server.posts).toEqual([{ v: 1, captain: wire("capt"), firstMate: null }]);
});

it("keeps title-marked captains and icon editing in Settings without Switchboard", async () => {
  using _environment = installFakeEnvironment(
    [
      { ...captain, group: { id: "boats", name: "Boats" } },
      { ...threadWithHistory("fern", 1), title: "[Capt] Fern" },
    ],
    { settings: { threadGroupsEnabled: true } },
  );
  localStorage.clear();
  writeHomeReaderSettings({ endpoint: "", token: "" });
  using _cleanup = restoreSpacesAfterTest();
  useSidebarSpacesStore.setState({
    spaces: [
      { id: "dock", name: "Dock", projectKeys: [], groupIds: ["boats"] },
      { id: "bay", name: "Bay", projectKeys: [] },
    ],
  });
  await using _app = await openApp("/settings/captains");
  await expect.element(page.getByText(/Switchboard isn’t set up/)).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Harbor" })).toBeVisible();
  const fern = page.getByRole("listitem").filter({ hasText: "Fern" });
  await expect.element(fern.getByText("No Space")).toBeVisible();
  useSidebarSpacesStore.getState().addUnspaced();
  await expect.element(fern.getByText("Unspaced")).toBeVisible();
  await page.getByRole("button", { name: "Actions for Harbor" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Change icon…" })).toBeVisible();
  expect(page.getByRole("menuitemcheckbox", { name: /Look after/ }).elements()).toHaveLength(0);
  expect(page.getByRole("menuitem", { name: "Demote captain" }).elements()).toHaveLength(0);
  await page.getByRole("menuitem", { name: "Add to Space" }).click();
  const inherited = page.getByRole("menuitemcheckbox", { name: "Dock" });
  await expect.element(inherited).toBeChecked();
  await expect.element(inherited).toHaveAttribute("aria-disabled", "true");
  expect(page.getByRole("menuitemcheckbox", { name: "Unspaced" }).elements()).toHaveLength(0);
  const bay = page.getByRole("menuitemcheckbox", { name: "Bay" });
  await bay.click();
  await expect.element(page.getByText("Dock, Bay")).toBeVisible();
  await bay.click();
  await expect.element(bay).not.toBeChecked();
  expect(
    useSidebarSpacesStore.getState().spaces.find((space) => space.id === "dock")?.groupIds,
  ).toEqual(["boats"]);
});
