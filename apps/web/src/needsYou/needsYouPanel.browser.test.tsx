import "~/index.css";
import type * as Context from "effect/Context";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2GetThreadProjectionError,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flushSync } from "react-dom";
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
  pushThreadDeleted,
  rejectPendingCommand,
  threadWithHistory,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { useThreadNestingStore } from "../components/sidebar/nesting/threadNestingStore";
import { setSidebarSort } from "../components/sidebar/sort/sidebarSortStore";
import { writeHomeReaderSettings } from "../components/home/homeReader";
import { setOneAtATime } from "./panelView";

// The socket is the only fake layer.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the same fake as upstream's ChatView browser tests, which its config exempts by name
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const HOST = "https://switchboard.invalid";
const question = (id: string, threadId: string, more: object = {}) => ({
  id,
  revision: 1,
  environmentId: ENVIRONMENT_ID,
  threadId,
  kind: "decide",
  time: "under a minute",
  question: `Question ${id}?`,
  askedAt: "2026-01-01T10:00:00.000Z",
  ...more,
});

/** A stand-in for Switchboard's route. Install it after the fake environment, whose fetch it wraps. */
function standIn(initial: ReadonlyArray<ReturnType<typeof question>>) {
  localStorage.clear();
  const inner = globalThis.fetch;
  const server = {
    questions: initial,
    reads: 0,
    /** What it answers instead, such as 500 or 0 for no answer. */
    failReads: false,
    closeStatus: 200,
    closes: [] as Array<{ id: string; revision: number; status: string; answer?: string }>,
    [Symbol.dispose]: () => {
      globalThis.fetch = inner;
      writeHomeReaderSettings({ endpoint: "", token: "" });
    },
  };
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(HOST)) return inner(input, init);
    if (url !== `${HOST}/reader/needs-you`) return Response.json({}, { status: 404 });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer made-up");
    if (init?.method !== "POST") {
      server.reads += 1;
      if (server.failReads) throw new TypeError("Failed to fetch");
      return Response.json({ v: 1, questions: server.questions, closed: [] });
    }
    const body = JSON.parse(String(init.body));
    server.closes.push(body);
    if (server.closeStatus === 200)
      server.questions = server.questions.filter(({ id }) => id !== body.id);
    return Response.json({}, { status: server.closeStatus });
  };
  writeHomeReaderSettings({ endpoint: HOST, token: "made-up" });
  return server;
}
/** The reader also looks when its window shows again. */
const lookAgain = () => document.dispatchEvent(new Event("visibilitychange"));
const panel = () => document.querySelector<HTMLElement>("[data-needs-you-panel]");
const inPanel = (name: string | RegExp) =>
  page.elementLocator(panel()!).getByRole("button", { name, exact: true });
const sent = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "message.dispatch" ? [[String(command.threadId), command.text]] : [],
  );
const replying = (thread: FakeThread, text: string): FakeThread => ({
  ...thread,
  items: thread.items.map((item) => (item.type === "assistant_message" ? { ...item, text } : item)),
});

it("answers go out as one quoted message, and only then close their questions, once", async () => {
  const lines = "Needs you: Decide · under a minute\nD1, which day";
  using _environment = installFakeEnvironment(
    [replying(threadWithHistory("asks", 1), `Two things are open.\n\n${lines}`)],
    { acceptCommands: true },
  );
  using server = standIn([
    question("one", "asks", {
      label: "D1",
      options: [{ name: "Friday", detail: "Two days sooner." }, { name: "Monday" }],
      recommendation: "Monday, when the shop is open.",
    }),
    question("two", "asks", { kind: "do", noRush: true, background: "The **till** needs it." }),
  ]);
  await page.viewport(1200, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/asks`);
  await expect.poll(panel).not.toBeNull();
  expect(panel()!.innerText).toContain("Two days sooner.");
  // The same need as text steps aside, and can be seen again.
  await expect.poll(() => document.querySelector("[data-needs-card]")).toBeNull();
  await expect
    .element(page.getByRole("button", { name: /^Show what it needed/ }))
    .toBeInTheDocument();

  await inPanel(/^Monday Recommended When the shop is open\./).click();
  await inPanel("Done").click();
  await expect.element(page.getByText("2 of 2 answered")).toBeVisible();

  // One changed since the last look: nothing goes out, and its pick is gone.
  server.questions = [{ ...server.questions[0]!, revision: 2 }, server.questions[1]!];
  await inPanel("Send").click();
  await expect.element(page.getByText(/A question changed or closed since/)).toBeVisible();
  await expect.element(page.getByText(/so your answer is gone/)).toBeVisible();
  expect(sent()).toEqual([]);

  // Switchboard fails right after the message went out: it is told again, the thread is not.
  server.closeStatus = 500;
  await inPanel(/^Friday/).click();
  await inPanel("Send").click();
  await expect
    .poll(sent)
    .toEqual([["asks", "> D1: Question one?\n\nFriday\n\n> Question two?\n\nDone"]]);
  await expect.poll(panel).toBeNull();
  await expect.poll(() => server.closes.length).toBeGreaterThanOrEqual(2);
  server.closeStatus = 200;
  lookAgain();
  await expect.poll(() => server.questions).toEqual([]);
  expect(server.closes.at(-1)).toMatchObject({ v: 1, status: "answered" });
  expect(server.closes.find(({ id }) => id === "one")).toMatchObject({
    revision: 2,
    answer: "Friday",
  });
  expect(sent()).toHaveLength(1);
  expect(panel()).toBeNull();
});

it("a lead's thread shows what is under it, folded, and answers the thread that asked", async () => {
  const child = `${ENVIRONMENT_ID}:child`;
  useThreadNestingStore.setState({ placed: { [child]: `${ENVIRONMENT_ID}:lead` } });
  using _sort = { [Symbol.dispose]: () => setSidebarSort({ needs: "sent" }) };
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  const settled = {
    settledOverride: "settled" as const,
    settledAt: DateTime.makeUnsafe("2026-01-01T00:00:00.000Z"),
  };
  using _environment = installFakeEnvironment(
    [
      threadWithHistory("lead", 1),
      { ...threadWithHistory("child", 1), shell: settled },
      threadWithHistory("else", 1),
    ],
    { acceptCommands: true },
  );
  using server = standIn([
    question("c", "child", { options: [{ name: "Near" }], time: "a few minutes" }),
    question("e", "else"),
  ]);
  await page.viewport(1200, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/lead`);
  await expect.poll(panel).not.toBeNull();
  expect(panel()!.innerText).toContain("1 in its threads");
  // Settled, it still lists in Needs you, with what it takes.
  const listed = () =>
    [...document.querySelectorAll<HTMLElement>('li[data-sidebar-section="needsInput"]')].map(
      (row) => row.dataset.threadItem,
    );
  const other = `${ENVIRONMENT_ID}:else`;
  await expect.poll(listed).toEqual([child, other]);
  // The section has an order of its own, and dragging in the main list stays on.
  await page.getByRole("button", { name: "Sort and fold", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Quickest first" }).click();
  await expect.poll(listed).toEqual([other, child]);
  await userEvent.keyboard("{Escape}");
  await expect
    .element(page.getByRole("button", { name: "Sort and fold", exact: true }))
    .toBeVisible();

  // Settling by hand asks first, and does nothing without a yes.
  const row = document.querySelector<HTMLElement>(`[data-sidebar-row="${ENVIRONMENT_ID}:else"]`)!;
  // Not with the pointer: the list drops a press on a row that only just moved.
  row.querySelector<HTMLElement>('button[aria-label="Settle thread"]')!.click();
  await expect.element(page.getByText(/with an open question\?/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(dispatchedCommands().some(({ type }) => type === "thread.settle")).toBe(false);

  // One folded line, until the user opens it.
  expect(panel()!.querySelectorAll("button")).toHaveLength(1);
  await inPanel("Needs you 1 in its threads").click();
  // Folded again, it stays so when the lead gets a question of its own.
  await inPanel("Fold the questions").click();
  server.questions = [...server.questions, question("own", "lead")];
  lookAgain();
  await expect.poll(() => panel()!.innerText).toContain("Question own?");
  expect(panel()!.querySelectorAll("button")).toHaveLength(1);
  await inPanel(/^Needs you/).click();
  await inPanel("1 more in its threads").click();
  expect(panel()!.innerText).not.toContain("Question e?");
  await inPanel("Near").click();
  // Folded, its answer still goes along, so the panel says so.
  await inPanel("1 more in its threads").click();
  await expect.element(page.getByText("1 answered in its threads")).toBeVisible();
  await inPanel("Send").click();
  await expect.poll(sent).toEqual([["child", "> Question c?\n\nNear"]]);
  await expect.poll(() => server.closes.map(({ id }) => id)).toEqual(["c"]);
});

it("keeps the last list while Switchboard doesn't answer, folds per thread, and dismisses with Undo", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("kept", 1)], {
    acceptCommands: true,
    holdCommand: (command) =>
      command.type === "message.dispatch" && String(command.commandId).endsWith(":0"),
  });
  using server = standIn([question("k", "kept")]);
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/kept`);
  await expect.poll(panel).not.toBeNull();
  server.failReads = true;
  lookAgain();
  await expect.element(page.getByText(/^From \d/)).toBeVisible();

  await inPanel("Fold the questions").click();
  await expect.poll(() => panel()!.querySelector("[role=list]")).toBeNull();
  // A new question changes the count and unfolds nothing.
  server.failReads = false;
  server.questions = [...server.questions, question("k2", "kept")];
  lookAgain();
  await expect.poll(() => panel()!.innerText).toContain("Needs you · 2");
  expect(panel()!.querySelector("[role=list]")).toBeNull();

  await page
    .elementLocator(panel()!)
    .getByRole("button", { name: /^Needs you · 2/ })
    .click();
  await inPanel("Dismiss this question").first().click();
  await expect.poll(() => panel()!.innerText).not.toContain("Needs you · 2");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => panel()!.innerText).toContain("Needs you · 2");
  expect(server.closes).toEqual([]);

  // In the user's own words, over what was picked.
  expect(panel()!.querySelector("input")).toBeNull();
  await inPanel("In your own words").first().click();
  await userEvent.keyboard("Neither, wait");
  await inPanel("Send").click();
  const message = ["kept", "> Question k?\n\nNeither, wait"];
  await expect.poll(sent).toEqual([message]);
  // T3 keeps a refusal under the message's ID, so the same answer needs another one.
  await rejectPendingCommand("Command needs-you was previously rejected: The provider is off.");
  await expect.poll(sent).toEqual([message, message]);
  await expect.poll(() => server.closes.map(({ id }) => id)).toEqual(["k"]);
});

it("dismisses the questions of a thread only when its own record says it is gone", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("here", 1)], {
    acceptCommands: true,
  });
  const at = (iso: string | null) => (iso === null ? null : DateTime.makeUnsafe(iso));
  const asked: string[] = [];
  using _records = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { readonly threadId: string }) => {
      asked.push(threadId);
      // The server's answer for one it never had and for one that was deleted.
      if (threadId === "unknown" || threadId === "deleted")
        return Effect.fail(
          new OrchestrationV2GetThreadProjectionError({
            threadId: ThreadId.make(threadId),
            message: "No such thread.",
          }),
        );
      return Effect.succeed({
        thread: {
          archivedAt: at(threadId === "archived" ? "2026-01-01T00:00:00.000Z" : null),
          deletedAt: null,
        },
        runs: [],
        messages: [],
        turnItems: [],
        plans: [],
        runtimeRequests: [],
      });
    },
  );
  using server = standIn([
    ...["here", "archived", "deleted", "hidden", "unknown"].map((id) => question(id, id)),
    { ...question("offline", "offline"), environmentId: "another-machine" as never },
  ]);
  server.closeStatus = 400;
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/here`);
  await expect.poll(() => asked).toEqual(expect.arrayContaining(["deleted"]));
  // Refused, so its question stays, and isn't dismissed again on every read.
  await expect.poll(() => server.closes.map(({ id }) => id)).toEqual(["archived"]);
  const reads = server.reads;
  lookAgain();
  await expect.poll(() => server.reads).toBeGreaterThan(reads);
  expect(server.closes).toHaveLength(1);
  server.closeStatus = 200;
  pushThreadDeleted("deleted");
  await expect
    .poll(() => server.closes.map(({ id }) => id).sort())
    .toEqual(["archived", "deleted"]);
  expect(server.closes.every(({ status }) => status === "dismissed")).toBe(true);
  await expect.poll(() => asked).toEqual(expect.arrayContaining(["hidden", "unknown"]));
  expect(asked).not.toContain("offline");
  expect(server.questions.map(({ id }) => id)).toEqual([
    "here",
    "archived",
    "hidden",
    "unknown",
    "offline",
  ]);
});

it("shows several one at a time when the user wants that, and always in a narrow window", async () => {
  setOneAtATime(false);
  using _view = { [Symbol.dispose]: () => setOneAtATime(false) };
  using _environment = installFakeEnvironment([threadWithHistory("many", 1)], {
    acceptCommands: true,
  });
  const options = [{ name: "Left" }, { name: "Right" }];
  using server = standIn([
    question("a", "many", { options }),
    question("b", "many", { options, background: "Long. ".repeat(80) }),
    question("c", "many", { options }),
  ]);
  await page.viewport(1200, 1000);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/many`);
  const shown = () => (panel()?.innerText.match(/Question \w\?/g) ?? []).join(" ");
  await expect.poll(shown).toBe("Question a? Question b? Question c?");

  await inPanel("Show one at a time").click();
  await expect.poll(shown).toBe("Question a?");
  expect(panel()!.innerText).toContain("1 of 3");
  // Own words on the first one stay on it while they are typed.
  await inPanel("In your own words").click();
  await userEvent.keyboard("No, wait");
  expect(shown()).toBe("Question a?");
  expect(panel()!.querySelector("input")!.value).toBe("No, wait");
  await userEvent.keyboard("{Escape}");
  // The arrows stay where they are, whatever a question holds.
  const next = () => panel()!.querySelector<HTMLElement>('[aria-label="Next question"]')!;
  const top = next().getBoundingClientRect().top;
  next().focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(shown).toBe("Question b?");
  expect(document.activeElement).toBe(next());
  // At the end that arrow is off, so the other one has the focus.
  await userEvent.keyboard("{Enter}");
  await expect.poll(shown).toBe("Question c?");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Previous question");
  await userEvent.keyboard("{Enter}");
  await expect.poll(shown).toBe("Question b?");
  expect(next().getBoundingClientRect().top).toBe(top);

  // A pick goes on to the next one without an answer, round to the first.
  const option = () =>
    panel()!.querySelector<HTMLElement>('[role="listitem"]:not([inert]) button[aria-pressed]')!;
  // Taken back at once, it goes nowhere: the pencil still opens on this one.
  flushSync(() => option().click());
  option().click();
  await inPanel("In your own words").click();
  await userEvent.keyboard("Later");
  expect(shown()).toBe("Question b?");
  await userEvent.keyboard("{Escape}");
  option().focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(shown).toBe("Question c?");
  expect(document.activeElement).toBe(option());
  await inPanel("In your own words").click();
  await userEvent.keyboard("Neither{Enter}");
  await expect.poll(shown).toBe("Question a?");
  // One that closes elsewhere leaves the others where they are.
  server.questions = server.questions.filter(({ id }) => id !== "b");
  lookAgain();
  await expect.poll(() => panel()!.innerText).toContain("1 of 2");
  await inPanel("Right").click();
  // With all of them answered it stays, and Enter sends.
  await expect.poll(() => document.activeElement?.textContent).toBe("Send");
  expect(shown()).toBe("Question a?");

  await inPanel("Show the full list").click();
  await expect.poll(shown).toBe("Question a? Question c?");
  await page.viewport(420, 900);
  // Folded to one line there, until the user opens it.
  await inPanel(/^Needs you · 2/).click();
  await expect.poll(shown).toMatch(/^Question [ac]\?$/);
  expect(panel()!.querySelector('[aria-label="Show the full list"]')).toBeNull();
  await inPanel("Send").click();
  await expect.poll(sent).toEqual([["many", "> Question a?\n\nRight\n\n> Question c?\n\nNeither"]]);
});

it("asks nobody without an address and a token", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("plain", 1)]);
  using server = standIn([question("p", "plain")]);
  writeHomeReaderSettings({ token: "" });
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/plain`);
  await expect.element(page.getByText("Answer 0 for plain.")).toBeVisible();
  lookAgain();
  expect(server.reads).toBe(0);
  expect(panel()).toBeNull();
});
