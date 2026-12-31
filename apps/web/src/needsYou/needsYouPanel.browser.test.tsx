import "~/index.css";
import type * as Context from "effect/Context";
import { runBulkSnooze, availableSnoozes } from "../components/sidebar/bulk/bulkSnooze";
import {
  RuntimeRequestId,
  EventId,
  MessageId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2GetThreadProjectionError,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { HandleTable } from "@tscode/shared/voice-mode/handles.logic";
import { getAttention } from "@tscode/shared/voice-mode/readTools.logic";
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
  pushThreadEvent,
  replaceFakeThreads,
  rejectPendingCommand,
  threadWithHistory,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { useNeedSnoozes } from "../components/sidebar/spaces/needSnoozeStore";
import { useSidebarSpacesStore } from "../components/sidebar/spaces/sidebarSpacesStore";
import { useThreadNestingStore } from "../components/sidebar/nesting/threadNestingStore";
import { setSidebarSort } from "../components/sidebar/sort/sidebarSortStore";
import { useInboxPass } from "../components/home/homeInboxPass";
import { EMPTY_PASS } from "../components/home/homeInboxPass.logic";
import { writeHomeReaderSettings } from "../components/home/homeReader";
import { scopedVoiceReads } from "../components/voiceMode/voiceModeReads";
import { saveSettings, useReader } from "../components/metas/reader";
import { recordReplyRead } from "../replyAsks/replyAsksStore";
import { readQuestionsNow, readThreadQuestions } from "./openQuestions";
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
    failCloseId: undefined as string | undefined,
    holdRead: undefined as Promise<void> | undefined,
    metas: undefined as Promise<unknown> | undefined,
    holdPost: undefined as Promise<void> | undefined,
    releasePost: () => {},
    closes: [] as Array<{ id: string; revision: number; status: string; answer?: string }>,
    [Symbol.asyncDispose]: async () => {
      globalThis.fetch = inner;
      writeHomeReaderSettings({ endpoint: "", token: "" });
      // The app already unmounted. Let the reader drop this owner's picks and capabilities.
      await readQuestionsNow();
    },
  };
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(HOST)) return inner(input, init);
    if (url === `${HOST}/reader/v1/metas` && server.metas) return Response.json(await server.metas);
    if (url !== `${HOST}/reader/needs-you`) return Response.json({}, { status: 404 });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer made-up");
    if (init?.method !== "POST") {
      server.reads += 1;
      await server.holdRead;
      if (server.failReads) throw new TypeError("Failed to fetch");
      return Response.json({ v: 1, questions: server.questions, closed: [] });
    }
    const body = JSON.parse(String(init.body));
    server.closes.push(body);
    await server.holdPost;
    if (body.id === server.failCloseId) return Response.json({}, { status: 500 });
    if (server.closeStatus === 200 && (body.status === "snoozed" || body.status === "open")) {
      server.questions = server.questions.map((item) =>
        item.id === body.id ? { ...item, snoozedUntil: body.until } : item,
      );
      return Response.json({ id: body.id, status: body.status, snoozedUntil: body.until });
    }
    if (server.closeStatus === 200)
      server.questions = server.questions.filter(({ id }) => id !== body.id);
    return Response.json(server.closeStatus === 409 ? { code: "answer-uncertain" } : {}, {
      status: server.closeStatus,
    });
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
  messages: thread.runs.map((run) => ({
    createdBy: "agent",
    creationSource: "provider",
    id: MessageId.make(`${run.id}-reply`),
    threadId: thread.id,
    runId: run.id,
    nodeId: null,
    role: "assistant",
    text,
    attachments: [],
    streaming: false,
    createdAt: run.requestedAt,
    updatedAt: run.requestedAt,
  })),
});

it("answers go out as one quoted message, and only then close their questions, once", async () => {
  const lines = "Needs you: Decide · under a minute\nD1, which day";
  using _environment = installFakeEnvironment(
    [replying(threadWithHistory("asks", 1), `Two things are open.\n\n${lines}`)],
    { acceptCommands: true },
  );
  await using server = standIn([
    question("one", "asks", {
      label: "D1",
      options: [{ name: "Friday", detail: "Two days sooner." }, { name: "Monday" }],
      recommendation: "Monday, when the shop is open.",
      brief: "Check <b>both</b> totals before choosing.",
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
  await expect.element(inPanel("Send")).toBeEnabled();
  await inPanel("Show brief").click();
  await expect.element(page.getByText("Check <b>both</b> totals before choosing.")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(inPanel("Show brief")).toHaveFocus();
  await expect.element(inPanel(/^Monday Recommended/)).toHaveAttribute("aria-pressed", "true");
  expect(sent()).toEqual([]);
  // The final pick checks again. One changed since the last look, so neither goes out.
  server.questions = [{ ...server.questions[0]!, revision: 2 }, server.questions[1]!];
  await inPanel("Done").click();
  await expect.element(page.getByText(/A question changed or closed since/)).toBeVisible();
  await expect.element(page.getByText(/so your answer is gone/)).toBeVisible();
  expect(sent()).toEqual([]);

  // Switchboard fails right after the message went out: it is told again, the thread is not.
  server.closeStatus = 500;
  await inPanel(/^Friday/).click();
  await expect.element(page.getByText("2 of 2 answered")).toBeVisible();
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

it("keeps Escape in the brief after asking for an explanation in chat", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("asks", 1)], {
    acceptCommands: true,
  });
  await using _server = standIn([question("one", "asks", { brief: "A longer explanation." })]);
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/asks`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("Show brief").click();
  await expect.element(inPanel("Open thread")).not.toBeInTheDocument();
  await inPanel("Ask agent to explain").click();
  await expect.poll(sent).toHaveLength(1);
  await expect.element(inPanel("Back")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(inPanel("Show brief")).toHaveFocus();
  expect(sent()).toHaveLength(1);
});

it("asks to explain one question at once, and the others go out without waiting for it", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("asks", 1)], {
    acceptCommands: true,
  });
  await using server = standIn([
    question("one", "asks", { label: "D1", options: [{ name: "Friday" }, { name: "Monday" }] }),
    question("two", "asks", { label: "D2", kind: "do" }),
  ]);
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/asks`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("Friday").click();
  await inPanel("Explain D1").click();
  await expect.poll(sent).toHaveLength(1);
  expect(sent()[0]![1]).toMatch(
    /^Before I answer D1, .*"Question one\?".*explain-options.*not my answer/s,
  );
  await expect.element(page.getByText(/^Explanation requested/)).toBeVisible();
  // Picked before asking, so it was no decision.
  await expect.element(inPanel("Friday")).toHaveAttribute("aria-pressed", "false");
  await inPanel("Explain D1").click();

  await inPanel("Done").click();
  await expect.poll(sent).toHaveLength(2);
  expect(sent()[1]).toEqual(["asks", "> D2: Question two?\n\nDone"]);
  await expect.poll(() => server.closes.map(({ id }) => id)).toEqual(["two"]);
  await expect.poll(() => panel()?.innerText).toContain("Question one?");

  await inPanel("Monday").click();
  await expect.poll(sent).toHaveLength(3);
  expect(sent()[2]).toEqual(["asks", "> D1: Question one?\n\nMonday"]);
  await expect.poll(panel).toBeNull();
});

it("one at a time, a double click on Explain asks about one question and shows the next", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("asks", 1)], {
    acceptCommands: true,
  });
  await using server = standIn([
    question("one", "asks", { label: "D1", kind: "do" }),
    question("two", "asks", { label: "D2", kind: "do" }),
    question("three", "asks", { label: "D3", kind: "do" }),
  ]);
  await page.viewport(1200, 900);
  setOneAtATime(true);
  using _view = { [Symbol.dispose]: () => setOneAtATime(false) };
  await using _app = await openApp(`/${ENVIRONMENT_ID}/asks`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("Explain D1").dblClick();
  await expect.element(inPanel("Explain D2")).toBeVisible();
  expect(sent()).toHaveLength(1);
  expect(sent()[0]![1]).toContain("Before I answer D1,");
  expect(server.closes).toEqual([]);
});

it("sends the last pick once, skipping folded questions without picks", async () => {
  const old = "Needs you: Approve · a few minutes\ncollect the order\n> Keep the receipt";
  const indented = "- Next steps\n    Needs you: Do · a few minutes\n    sign in";
  using _environment = installFakeEnvironment(
    [
      replying(threadWithHistory("both", 1), old),
      replying(threadWithHistory("other", 1), indented),
    ],
    { acceptCommands: true },
  );
  useThreadNestingStore.setState({
    placed: { [`${ENVIRONMENT_ID}:other`]: `${ENVIRONMENT_ID}:both` },
  });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  await using server = standIn([
    question("first", "both", { kind: "do" }),
    question("third", "other", { kind: "do" }),
  ]);
  await page.viewport(1200, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/both`);
  await expect.poll(panel).not.toBeNull();
  // A quote keeps the old need visible, but the panel supersedes it even before the user writes.
  await expect.element(page.getByText("Keep the receipt")).toBeVisible();
  const oldCard = document.querySelector<HTMLElement>("[data-needs-card]")!;
  expect(oldCard.innerText).toContain("collect the order");
  expect(oldCard.querySelectorAll("[aria-pressed]")).toHaveLength(0);
  // A new question on the last read leaves the affected pick for an explicit Send.
  server.questions = [
    ...server.questions,
    question("second", "both", { options: [{ name: "Near" }] }),
  ];
  await inPanel("Done").click();
  await expect.element(page.getByText("1 of 2 answered")).toBeVisible();
  const problem = page.getByText(/Press Send when ready/);
  await expect.element(problem).toBeVisible();
  await inPanel("Near").click();
  await expect.element(inPanel("Send")).toBeEnabled();
  expect(sent()).toEqual([]);
  // The same ID at a new revision is a new question. The unrelated pick stays.
  server.questions = [{ ...server.questions[0]!, revision: 2 }, ...server.questions.slice(1)];
  await readQuestionsNow();
  await expect.element(problem).not.toBeInTheDocument();
  await inPanel("Show one at a time").click();
  using _view = { [Symbol.dispose]: () => setOneAtATime(false) };
  const held = Promise.withResolvers<void>();
  server.holdRead = held.promise;
  try {
    inPanel("Done").element().focus();
    await userEvent.keyboard("{Enter}{Enter}");
    app.router.history.push(`/${ENVIRONMENT_ID}/other`);
    await expect.poll(() => panel()?.innerText).toContain("Question third?");
    await expect.element(page.getByText("sign in", { exact: true })).toBeVisible();
    expect(document.querySelector("[data-needs-card] [aria-pressed]")).toBeNull();
  } finally {
    held.resolve();
  }
  await expect.poll(() => server.closes.map(({ id }) => id).sort()).toEqual(["first", "second"]);
  expect(sent()).toEqual([["both", "> Question first?\n\nDone\n\n> Question second?\n\nNear"]]);
});

it("shows listed questions live once and sends only the completed thread's answers", async () => {
  const maps = "thread:delegated-task:command%3Amaps";
  const print = "mcp:launch:print";
  const report = [
    "Two teams still need a decision.",
    `**Needs you:** Approve · a few minutes\n[Maps](t3-thread://v2/${ENVIRONMENT_ID}/${maps}) publish the route`,
    `**Needs you:** Do · under a minute\n[Print](t3-thread://v2/${ENVIRONMENT_ID}/${encodeURIComponent(print)}) check the proof`,
    "The next update is on Friday.",
  ].join("\n\n");
  const threads = [
    replying(threadWithHistory("report", 1), report),
    { ...threadWithHistory(maps, 1), title: "Trail maps" },
    { ...threadWithHistory(print, 1), title: "Field guide" },
    threadWithHistory("unlisted", 1),
  ];
  using _environment = installFakeEnvironment(threads, { acceptCommands: true });
  using _reads = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { threadId: string }) => {
      const thread = threads.find((item) => item.id === threadId)!;
      return Effect.succeed({
        runs: thread.runs,
        turnItems: [],
        plans: [],
        runtimeRequests: [],
        messages: thread.items.flatMap((item) =>
          item.type === "assistant_message"
            ? [{ ...item, role: "assistant", id: item.messageId }]
            : [],
        ),
      });
    },
  );
  const lead = `${ENVIRONMENT_ID}:report`;
  useThreadNestingStore.setState({
    placed: {
      [`${ENVIRONMENT_ID}:${maps}`]: lead,
      [`${ENVIRONMENT_ID}:${print}`]: lead,
      [`${ENVIRONMENT_ID}:unlisted`]: lead,
    },
  });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  await using server = standIn([
    question("print", print, {
      question: "Is the print proof ready?",
      options: [{ name: "Ready" }, { name: "Revise" }],
    }),
    question("a", maps, {
      question: "Which route should we publish?",
      options: [{ name: "Forest" }, { name: "Coast" }],
    }),
    question("b", maps, { question: "Include the elevation chart?", kind: "approve" }),
    question("c", "unlisted", { kind: "do" }),
    question("later", print, { snoozedUntil: "2099-02-01T00:00:00Z" }),
  ]);
  server.failReads = true;
  await page.viewport(1200, 1100);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/report`);
  const card = () => document.querySelector<HTMLElement>("[data-needs-card]");
  await expect.poll(() => card()?.innerText).toContain("publish the route");
  expect(card()!.querySelector("[aria-pressed]")).toBeNull();
  server.failReads = false;
  await readQuestionsNow();
  await expect.poll(() => panel()?.innerText).toContain("Trail maps");
  await expect.poll(card).toBeNull();
  const questions = () =>
    [...panel()!.querySelectorAll('[role="listitem"]')].map((row) => row.textContent);
  expect(questions()).toEqual([
    expect.stringContaining("Which route"),
    expect.stringContaining("Include the elevation"),
    expect.stringContaining("Is the print proof"),
  ]);
  await expect.element(inPanel("Show 1 in its threads")).toBeVisible();
  await expect.element(page.getByText("Two teams still need a decision.")).toBeVisible();
  await expect.element(page.getByText("The next update is on Friday.")).toBeVisible();
  await page.getByRole("button", { name: /^Show what it needed/ }).click();
  await expect.poll(() => card()?.innerText).toContain("check the proof");
  expect(card()!.querySelector("[aria-pressed]")).toBeNull();
  await page.getByRole("button", { name: /^Hide what it needed/ }).click();
  await inPanel("Forest").click();
  await inPanel("Ready").click();
  await expect.poll(sent).toEqual([[print, "> Is the print proof ready?\n\nReady"]]);
  await expect.element(inPanel("Forest")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(questions).toHaveLength(2);
  server.questions = [...server.questions, question("again", print, { kind: "do" })];
  await readQuestionsNow();
  await expect.poll(questions).toHaveLength(3);
  await inPanel("Show one at a time").click();
  using _view = { [Symbol.dispose]: () => setOneAtATime(false) };
  inPanel("Yes").element().focus();
  await userEvent.keyboard("{Enter>5/}");
  await expect.poll(() => panel()?.innerText).toContain("Question again?");
  expect(document.activeElement).toBe(inPanel("Done").element());
  expect(sent()).toEqual([
    [print, "> Is the print proof ready?\n\nReady"],
    [maps, "> Which route should we publish?\n\nForest\n\n> Include the elevation chart?\n\nYes"],
  ]);

  const reportBlocked = () =>
    document
      .querySelector(`[data-sidebar-row="${lead}"]`)
      ?.getAttribute("aria-label")
      ?.includes("Approve");
  await expect.poll(reportBlocked).toBe(true);
  const again = server.questions;
  server.questions = again.filter(({ id }) => id !== "again");
  await readQuestionsNow();
  // The fake socket accepts sends but leaves their shell updates to us.
  expect(reportBlocked()).toBe(true);
  replaceFakeThreads(
    threads.map((thread) =>
      thread.id === maps || thread.id === print
        ? {
            ...thread,
            shell: { latestUserAuthoredMessageAt: DateTime.makeUnsafe("2026-03-17T19:13:00Z") },
          }
        : thread,
    ),
  );
  await expect.poll(reportBlocked).toBe(false);
  server.questions = again;
  await readQuestionsNow();
  await expect.poll(reportBlocked).toBe(true);

  await page.viewport(420, 900);
  server.questions = [...server.questions, question("own", "report", { kind: "approve" })];
  await readQuestionsNow();
  await expect.poll(() => panel()?.innerText).toContain("2 of 2");
  const held = Promise.withResolvers<void>();
  server.holdRead = held.promise;
  try {
    await inPanel("Done").click();
    inPanel("Fold the questions").element().focus();
  } finally {
    held.resolve();
  }
  await expect.element(inPanel("Yes")).toBeVisible();
  await expect.element(inPanel("Fold the questions")).toHaveFocus();
});

it("leaves unrelated requests on the card as the lead's Meta arrives without losing a pick", async () => {
  const report = [
    "The trail guide is ready for review.",
    `Needs you: Approve · under a minute\n[Route](t3-thread://v2/${ENVIRONMENT_ID}/route) publish the trail map`,
    `Needs you: Do · 1-5 minutes\n[Cover](t3-thread://v2/${ENVIRONMENT_ID}/cover) check the title`,
  ].join("\n\n");
  using _environment = installFakeEnvironment([
    replying({ ...threadWithHistory("guide", 1), title: "Trail guide" }, report),
    { ...threadWithHistory("route", 1), title: "Trail map" },
    { ...threadWithHistory("cover", 1), title: "Cover design" },
    { ...threadWithHistory("print", 1), title: "Print proof" },
  ]);
  await using server = standIn([
    question("route", "route", { question: "Publish the trail map?", kind: "approve" }),
    question("cover", "cover", { question: "Use the winter photo?", kind: "approve" }),
    question("print", "print", { question: "Check the print proof?", kind: "do" }),
  ]);
  const waiting = Promise.withResolvers<unknown>();
  server.metas = waiting.promise;
  saveSettings(HOST, "metas_reader_test");
  using _settings = { [Symbol.dispose]: () => saveSettings("") };
  await page.viewport(1200, 950);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/guide`);
  const card = () => document.querySelector<HTMLElement>("[data-needs-card]");
  await expect.poll(() => card()?.innerText).toContain("publish the trail map");
  expect(panel()).toBeNull();
  expect(card()!.querySelector("[aria-pressed]")).toBeNull();
  waiting.resolve(null);
  const onCard = (name: string) =>
    page.elementLocator(card()!).getByRole("button", { name, exact: true });
  const button = onCard("Done");
  await button.click();
  await onCard("Write in").first().click();
  await userEvent.keyboard("Wait for the survey");
  await onCard("Edit first").click();
  const box = () => document.querySelector<HTMLElement>(".composer-tiptap")!.innerText;
  await expect.poll(box).toContain("Wait for the survey");
  expect(box()).toContain("check the title: done");
  await expect.element(onCard("Send from here instead")).toBeVisible();
  button.element().focus();
  const at = "2026-01-01T00:00:00Z";
  const meta = (id: string, parents: string[]) => ({
    id,
    parents,
    kind: parents.length ? "project" : "area",
    alias: id,
    name: id,
    description: "",
    revision: 1,
    lastActivityAt: at,
    closed: null,
    children: [],
    sessions: [{ role: "lead", since: at, threadLink: `t3-thread://v2/${ENVIRONMENT_ID}/${id}` }],
  });
  server.metas = Promise.resolve({
    generatedAt: at,
    metas: [meta("guide", []), meta("route", ["guide"]), meta("print", ["guide"])],
  });
  await useReader.getState().index.load(undefined, true);
  await expect.poll(() => panel()?.innerText).toContain("Publish the trail map?");
  await expect.element(inPanel("Show 1 in its threads")).toBeVisible();
  expect(card()!.innerText).not.toContain("publish the trail map");
  expect(card()!.innerText).toContain("check the title");
  await expect.element(button).toHaveFocus();
  await expect.element(button).toHaveAttribute("aria-pressed", "true");
  expect(onCard("Send").query()).toBeNull();
  await expect.element(onCard("Send from here instead")).toBeVisible();
  expect(sent()).toEqual([]);
  server.metas = undefined;
  await useReader.getState().index.load(undefined, true);
  await inPanel("Show 1 in its threads").click();
  await expect.poll(() => panel()?.innerText).toContain("Check the print proof?");
  expect(panel()!.innerText).not.toContain("winter photo");
  server.questions = [...server.questions, question("own", "guide", { kind: "do" })];
  await readQuestionsNow();
  await expect.poll(() => panel()?.innerText).toContain("Question own?");
  expect(card()!.innerText).toContain("check the title");
});

it("pairs only open questions with a thread snooze and wakes them when a fresh request arrives", async () => {
  const group = { id: "print", name: "Print" };
  const proof = { ...threadWithHistory("proof", 1), group };
  const later = "2099-04-01T00:00:00Z";
  const other = threadWithHistory("cover", 1);
  const settled = {
    ...threadWithHistory("old", 1),
    group,
    shell: { settledOverride: "settled" as const },
  };
  using _env = installFakeEnvironment([proof, other, settled], {
    acceptCommands: true,
    settings: { threadGroupsEnabled: true },
  });
  await using server = standIn([
    question("new", "proof"),
    question("later", "proof", { snoozedUntil: later }),
  ]);
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/cover");
  await readQuestionsNow();
  const scope = { kind: "groups" as const, ids: new Set(["print"]) };
  const until = "2098-03-01T00:00:00.000Z";
  await runBulkSnooze(scope, "sleep", until);
  expect(dispatchedCommands().filter((c) => c.type === "thread.snooze")).toMatchObject([
    { threadId: proof.id, snoozedUntil: until },
  ]);
  expect(server.closes).toMatchObject([{ id: "new", status: "snoozed", until }]);
  const shell = {
    snoozedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
    snoozedUntil: DateTime.makeUnsafe(until),
  };
  replaceFakeThreads([{ ...proof, shell }, other]);
  await expect.poll(() => availableSnoozes(scope).wake).toBe(true);
  replaceFakeThreads([
    {
      ...proof,
      shell: {
        ...shell,
        pendingRuntimeRequest: {
          kind: "command",
          id: RuntimeRequestId.make("approve"),
          createdAt: DateTime.makeUnsafe("2026-02-01T00:00:00Z"),
        },
      },
    },
    other,
  ]);
  await expect
    .poll(() => server.closes.map((c) => [c.id, c.status]))
    .toEqual([
      ["new", "snoozed"],
      ["new", "open"],
    ]);

  // A message or a pin wakes the thread by clearing its time.
  server.questions = [question("new", "proof", { snoozedUntil: until })];
  await readQuestionsNow();
  replaceFakeThreads([{ ...proof, shell }, other]);
  await expect.poll(() => availableSnoozes(scope).wake).toBe(true);
  replaceFakeThreads([proof, other]);
  await expect.poll(() => server.closes.length).toBe(3);
  expect(server.closes[2]).toMatchObject({ id: "new", status: "open" });

  // Woken while its question is still being put aside, the thread gets the question back.
  await expect.poll(() => readThreadQuestions(ENVIRONMENT_ID + ":proof").length).toBe(1);
  server.holdPost = new Promise((resolve) => (server.releasePost = resolve));
  const asleep = runBulkSnooze(scope, "sleep", until);
  await expect.poll(() => server.closes.length).toBe(4);
  replaceFakeThreads([{ ...proof, shell }, other]);
  await expect.poll(() => availableSnoozes(scope).wake).toBe(true);
  const awake = runBulkSnooze(scope, "wake");
  server.releasePost();
  await Promise.all([asleep, awake]);
  expect(server.closes.at(-1)).toMatchObject({ id: "new", status: "open" });
  expect(server.closes).toHaveLength(5);
});

it("snoozes a nested question once, keeps the other deadline and only undoes confirmed changes", async () => {
  await page.viewport(1400, 1000);
  const group = { id: "press", name: "Press" };
  const press = { ...threadWithHistory("editor", 1), group };
  const cover = { ...threadWithHistory("cover", 1), group };
  const key = ENVIRONMENT_ID + ":editor";
  const child = ENVIRONMENT_ID + ":proof";
  using _environment = installFakeEnvironment([press, cover, threadWithHistory("proof", 1)], {
    settings: { threadGroupsEnabled: true },
  });
  await using server = standIn([
    question("print", "proof"),
    question("later", "proof", { snoozedUntil: "2099-02-01T00:00:00Z" }),
    question("failed", "proof"),
  ]);
  server.failCloseId = "failed";
  const nesting = useThreadNestingStore.getState();
  const snoozes = useNeedSnoozes.getState();
  using _restore = {
    [Symbol.dispose]() {
      useThreadNestingStore.setState(nesting);
      useNeedSnoozes.setState(snoozes);
    },
  };
  useThreadNestingStore.setState({ placed: { [child]: key } });
  recordReplyRead(key, {
    runId: press.runs[0]!.id,
    asks: true,
    needs: [{ kinds: ["do"], time: null, noRush: false, what: "Check the cover" }],
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/cover");
  await readQuestionsNow();
  const open = async () => {
    page.getByRole("button", { name: "Group actions for Press" }).first().element().focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(page.getByRole("menuitem", { name: "Snooze all needs you" }))
      .toBeVisible();
  };
  await open();
  await page.getByRole("menuitem", { name: "Snooze all needs you" }).hover();
  await expect.element(page.getByRole("menuitem", { name: /Tomorrow/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /Tomorrow/ }).click();
  await expect.element(page.getByText("Snooze all needs you · 2 changed")).toBeVisible();
  expect(useNeedSnoozes.getState().threads.has(key)).toBe(true);
  expect(server.closes.map((x) => x.id).sort()).toEqual(["failed", "print"]);
  await expect.element(page.getByText(/Skipped or incomplete: .*proof/i)).toBeVisible();
  server.questions = [
    question("failed", "proof"),
    question("print", "proof", { snoozedUntil: "2099-03-01T00:00:00Z" }),
    question("fresh", "proof"),
  ];
  await readQuestionsNow();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => useNeedSnoozes.getState().threads.has(key)).toBe(false);
  await expect.element(page.getByText("Undid changes to 1 item")).toBeVisible();
  expect(server.closes.map((x) => x.id).sort()).toEqual(["failed", "print"]);
});

it("keeps a lead out of Settle finished when its only listed question belongs to a sleeping Space", async () => {
  await page.viewport(1400, 1000);
  const lead = { ...threadWithHistory("guidebook", 1), group: { id: "press", name: "Press" } };
  const child = ENVIRONMENT_ID + ":proof";
  const owner = ENVIRONMENT_ID + ":guidebook";
  using _environment = installFakeEnvironment(
    [lead, threadWithHistory("proof", 1), { ...threadWithHistory("cover", 1), group: lead.group }],
    { settings: { threadGroupsEnabled: true } },
  );
  await using _server = standIn([question("print", "proof")]);
  const spaces = useSidebarSpacesStore.getState();
  const snoozes = useNeedSnoozes.getState();
  const nesting = useThreadNestingStore.getState();
  using _restore = {
    [Symbol.dispose]() {
      useSidebarSpacesStore.setState(spaces);
      useNeedSnoozes.setState(snoozes);
      useThreadNestingStore.setState(nesting);
    },
  };
  useSidebarSpacesStore.setState({
    spaces: [{ id: "books", name: "Books", projectKeys: [], threadKeys: [child] }],
  });
  useThreadNestingStore.setState({ placed: { [child]: owner } });
  recordReplyRead(owner, {
    runId: lead.runs[0]!.id,
    asks: true,
    needs: [{ kinds: ["do"], time: null, noRush: false, what: "Check proof" }],
    listed: [[child]],
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/cover");
  await readQuestionsNow();
  const blocked = () =>
    document.querySelector(
      'li[data-sidebar-section="needsInput"][data-thread-item="' + owner + '"]',
    );
  await expect.poll(blocked).not.toBeNull();
  useNeedSnoozes.setState({ active: new Map([["books", Date.parse("2099-01-01T09:00:00Z")]]) });
  await expect.poll(blocked).toBeNull();
  await expect.element(page.getByRole("button", { name: "Press 2" })).toBeVisible();
  const trigger = page
    .getByRole("button", { name: "Group actions for Press" })
    .element() as HTMLButtonElement;
  trigger.focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(page.getByRole("menuitem", { name: "Settle 1 finished thread" }))
    .toBeVisible();
});

it("clears a saved report after reading who launched its settled thread", async () => {
  const lead = threadWithHistory("atlas", 1);
  const target = {
    ...threadWithHistory("map-key", 1),
    launchedByAgent: true as const,
    shell: { settledOverride: "settled" as const, settledAt: DateTime.makeUnsafe("2026-01-01") },
  };
  using _environment = installFakeEnvironment([lead, target]);
  await using _server = standIn([]);
  recordReplyRead(`${ENVIRONMENT_ID}:atlas`, {
    runId: lead.runs[0]!.id,
    asks: true,
    needs: [{ kinds: ["do"], time: null, noRush: false, what: "Check the key" }],
    listed: [[`${ENVIRONMENT_ID}:map-key`]],
  });
  const launch = Promise.withResolvers<void>();
  using _reads = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.promise(async () => {
      await launch.promise;
      return {
        thread: { launchedFrom: { threadId: lead.id } },
        runs: [],
        messages: [],
        turnItems: [],
      };
    }),
  );
  await using _app = await openApp(`/${ENVIRONMENT_ID}/atlas`);
  const blocked = () =>
    document.querySelector(
      `li[data-sidebar-section="needsInput"][data-thread-item="${ENVIRONMENT_ID}:atlas"]`,
    );
  await expect.poll(blocked).not.toBeNull();
  launch.resolve();
  await expect.poll(blocked).toBeNull();
});

it("keeps an unrecognized need as text when the only card row moves to the panel", async () => {
  const report = [
    `Needs you: Do · under a minute\n[Maps](t3-thread://v2/${ENVIRONMENT_ID}/remote) check the map`,
    "Needs you: Please confirm the printer",
  ].join("\n\n");
  using _environment = installFakeEnvironment([replying(threadWithHistory("printer", 1), report)]);
  useThreadNestingStore.setState({
    placed: { [`${ENVIRONMENT_ID}:remote`]: `${ENVIRONMENT_ID}:printer` },
  });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  await using _server = standIn([question("map", "remote", { kind: "do" })]);
  await page.viewport(1200, 950);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/printer`);
  await expect.poll(() => panel()?.innerText).toContain("Question map?");
  await expect.poll(() => document.querySelector("[data-needs-card]")).toBeNull();
  expect(document.body.innerText).toContain("Please confirm the printer");
});

it("keeps a report's own needs and page while its listed questions come and go", async () => {
  const report = [
    `Needs you: Approve · under a minute\n- D1: [Maps](t3-thread://v2/${ENVIRONMENT_ID}/remote) approve the colors`,
    `Needs you: Do · under a minute\nSign the cover for [Maps](t3-thread://v2/${ENVIRONMENT_ID}/remote)`,
    "Needs you: Do · under a minute\nCheck the binding",
    "Needs you: answer on the page with Send: [Review](https://example.com/review)",
  ].join("\n\n");
  using _environment = installFakeEnvironment([replying(threadWithHistory("mixed", 1), report)]);
  useThreadNestingStore.setState({
    placed: { [`${ENVIRONMENT_ID}:remote`]: `${ENVIRONMENT_ID}:mixed` },
  });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  await using server = standIn([question("one", "remote", { kind: "do" })]);
  server.failReads = true;
  await page.viewport(1200, 950);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/mixed`);
  const card = () => document.querySelector<HTMLElement>("[data-needs-card]");
  await expect.poll(() => card()?.innerText).toContain("approve the colors");
  const done = card()!.querySelector<HTMLElement>("[aria-pressed]")!;
  done.focus();
  server.failReads = false;
  await readQuestionsNow();
  await expect.poll(() => panel()?.innerText).toContain("Question one?");
  await expect.poll(() => card()?.innerText).toContain("Sign the cover");
  expect(card()!.innerText).toContain("Answer on the page");
  expect(card()!.innerText).not.toContain("approve the colors");
  expect(card()!.querySelector("[aria-pressed]")?.textContent).toBe("Done");
  expect(document.activeElement?.closest("[data-need-row]")?.textContent).toContain(
    "Sign the cover",
  );
  await inPanel("Fold the questions").click();
  server.questions = [];
  await readQuestionsNow();
  await expect.poll(panel).toBeNull();
  expect(card()!.innerText).not.toContain("approve the colors");
  await page.getByRole("button", { name: /^Show what it needed/ }).click();
  await expect.poll(() => card()?.innerText).toContain("approve the colors");
  expect(card()!.querySelector("[data-need-row] [aria-pressed]")?.textContent).toBe("Done");
  await page.getByRole("button", { name: /^Hide what it needed/ }).click();
  await expect.poll(() => card()?.innerText).not.toContain("approve the colors");
  server.questions = [question("two", "remote")];
  await readQuestionsNow();
  await expect.poll(() => panel()?.innerText).toContain("Question two?");
  expect(panel()!.querySelector("[role=list]")).toBeNull();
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
  await using server = standIn([
    question("c", "child", { options: [{ name: "Near" }], time: "a few minutes" }),
    question("e", "else"),
    question("later", "child", { snoozedUntil: "2099-02-01T00:00:00Z" }),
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
  server.questions = [
    ...server.questions,
    question("own", "lead", { kind: "do" }),
    question("second", "child"),
  ];
  lookAgain();
  await expect.poll(() => panel()!.innerText).toContain("Question own?");
  expect(panel()!.querySelectorAll("button")).toHaveLength(1);
  await inPanel(/^Needs you/).click();
  await inPanel("Show 2 in its threads").click();
  expect(panel()!.innerText).not.toContain("Question e?");
  // One at a time, opening them goes to the first of theirs, and hiding them back.
  await inPanel("Hide 2 in its threads").click();
  setOneAtATime(true);
  using _view = { [Symbol.dispose]: () => setOneAtATime(false) };
  await inPanel("Show 2 in its threads").click();
  await expect.element(page.getByText("Question second?")).toBeVisible();
  await inPanel("Hide 2 in its threads").click();
  await expect.element(inPanel("Done")).toBeVisible();
  await inPanel("Show 2 in its threads").click();
  setOneAtATime(false);
  await inPanel("Near").click();
  // Only an explicit Send should take this folded answer along.
  await inPanel("Hide 2 in its threads").click();
  await expect.element(page.getByText("1 answered in its threads")).toBeVisible();
  await inPanel("Done").click();
  await expect.poll(sent).toEqual([["lead", "> Question own?\n\nDone"]]);
  await expect.element(inPanel("Needs you 2 in its threads")).toBeVisible();
  server.questions = [
    ...server.questions,
    question("new", "lead", { kind: "do" }),
    question("more", "lead"),
  ];
  await readQuestionsNow();
  await expect.element(page.getByText("0 of 2 answered · 1 answered in its threads")).toBeVisible();
  await inPanel("Done").click();
  await inPanel("Send").click();
  await expect.poll(sent).toEqual([
    ["lead", "> Question own?\n\nDone"],
    ["lead", "> Question new?\n\nDone"],
    ["child", "> Question c?\n\nNear"],
  ]);
  await expect.poll(() => server.closes.map(({ id }) => id)).toEqual(["own", "new", "c"]);
});

it("keeps the last list while Switchboard doesn't answer, folds per thread, and dismisses with Undo", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("kept", 1)], {
    acceptCommands: true,
    holdCommand: (command) =>
      command.type === "message.dispatch" && String(command.commandId).endsWith(":0"),
  });
  await using server = standIn([question("k", "kept", { brief: "This choice lasts a week." })]);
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
  await userEvent.keyboard("Neither, wait{Enter>5/}");
  await expect.element(inPanel("Send")).toHaveFocus();
  expect(sent()).toEqual([]);
  await inPanel("Show brief").click();
  await inPanel("Back").click();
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
  await using server = standIn([
    ...["here", "archived", "deleted", "hidden", "unknown"].map((id) =>
      question(id, id, id === "deleted" ? { snoozedUntil: "2099-02-01T00:00:00Z" } : {}),
    ),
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
  await using server = standIn([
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
  await using server = standIn([question("p", "plain")]);
  writeHomeReaderSettings({ token: "" });
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/plain`);
  await expect.element(page.getByText("Answer 0 for plain.")).toBeVisible();
  lookAgain();
  expect(server.reads).toBe(0);
  expect(panel()).toBeNull();
});

it("snoozes just the question, including its reply lines, until Undo or Wake", async () => {
  const lines = "Needs you: Decide · under a minute\nD1, which day";
  const thread = replying(threadWithHistory("days", 1), `Please choose.\n\n${lines}`);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using server = standIn([
    question("day", "days", { label: "D1", options: [{ name: "Monday" }] }),
  ]);
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/days`);
  const listed = () =>
    document
      .querySelector('li[data-sidebar-section="needsInput"]')
      ?.getAttribute("data-thread-item");
  const inbox = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  await expect.poll(listed).toBe(`${ENVIRONMENT_ID}:days`);
  // A failed last read leaves the pick for Send. A later successful read must not send it.
  server.failReads = true;
  await inPanel("Monday").click();
  await expect.element(page.getByText(/^From \d/)).toBeVisible();
  await expect.element(page.getByText(/Press Send when ready/)).toBeVisible();
  await expect.element(inPanel("Send")).toBeEnabled();
  server.failReads = false;
  await readQuestionsNow();
  await inPanel("Fold the questions").click();
  await inPanel(/^Needs you/).click();
  await expect.element(inPanel("Send")).toBeEnabled();
  expect(sent()).toEqual([]);
  const snooze = async () => {
    await inPanel("Snooze D1").click();
    await page.getByRole("menuitem", { name: /^Tomorrow/ }).click();
    await expect.element(inPanel(/^1 snoozed until tomorrow at \d/)).toBeVisible();
  };
  await snooze();
  await expect.poll(() => server.closes.at(-1)?.status).toBe("snoozed");
  await expect.element(page.getByText(/Press Send when ready/)).not.toBeInTheDocument();
  await inbox("Undo").click();
  await expect.element(page.getByText(/Press Send when ready/)).toBeVisible();
  await expect.element(inPanel("Send")).toBeDisabled();
  await expect.poll(() => server.closes.at(-1)?.status).toBe("open");
  await snooze();
  await expect.poll(listed).toBeUndefined();
  expect(panel()!.querySelectorAll("button")).toHaveLength(1);
  await expect.element(inbox("Sidebar Inbox")).toBeVisible();
  const run = thread.runs[0]!;
  const item = thread.items.at(-1)!;
  const push = (type: string, payload: object) =>
    pushThreadEvent({
      id: EventId.make(`event-${type}`),
      type,
      threadId: thread.id,
      occurredAt: item.updatedAt,
      payload,
    } as never);
  const next = { ...run, id: RunId.make("next"), ordinal: run.ordinal + 1 };
  push("run.created", next);
  push("turn-item.updated", {
    ...item,
    id: TurnItemId.make("next"),
    messageId: MessageId.make("next"),
    runId: RunId.make("next"),
    ordinal: item.ordinal + 1,
    text: `Another reminder.\n\n${lines}`,
  });
  replaceFakeThreads([{ ...thread, runs: [...thread.runs, next] }]);
  recordReplyRead(`${ENVIRONMENT_ID}:days`, {
    runId: next.id,
    asks: true,
    needs: [{ kinds: ["decide"], time: "under a minute", noRush: false, what: "Which day?" }],
  });
  await expect.element(page.getByText("Another reminder.")).toBeVisible();
  expect(document.querySelector("[data-needs-card]")).toBeNull();
  expect(listed()).toBeUndefined();
  const voice = scopedVoiceReads({
    listed: () => new Set([`${ENVIRONMENT_ID}:days`]),
    launched: () => new Set(),
  });
  const attention = () => getAttention({}, voice, new HandleTable());
  expect(attention()).toMatchObject({ counts: { statedNeeds: 0 } });
  await inbox("Sidebar Inbox").click();
  await expect.element(page.getByText("Nothing needs you")).toBeVisible();
  server.questions = [...server.questions, question("other", "days", { kind: "do" })];
  lookAgain();
  await expect.element(inbox("Do 1")).toBeVisible();
  await expect.element(inbox(/^Sidebar Inbox, 1 request/)).toBeVisible();
  expect(panel()!.innerText).toContain("Question other?");
  expect(attention()).toMatchObject({ counts: { statedNeeds: 1 } });
  expect(panel()!.innerText).not.toContain("Question day?");
  await inbox(/^Sidebar Inbox, 1 request/).click();
  await expect.poll(listed).toBe(`${ENVIRONMENT_ID}:days`);
  await inPanel(/^1 snoozed/).click();
  await inPanel("Wake").click();
  await expect.poll(() => panel()?.innerText).toContain("Needs you · 2");
  await expect
    .poll(() => server.closes.map(({ status }) => status))
    .toEqual(["snoozed", "open", "snoozed", "open"]);
  expect(sent()).toEqual([]);
  // With no Switchboard question left, the same reply can list it again.
  server.questions = [];
  lookAgain();
  await expect.poll(panel).toBeNull();
  expect(attention()).toMatchObject({ counts: { statedNeeds: 1 } });
  await expect.element(inbox("Sidebar Inbox")).toBeVisible();
  await expect.poll(listed).toBe(`${ENVIRONMENT_ID}:days`);
});

it("keeps the question and explains when Switchboard needs an update", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("older", 1)]);
  await using server = standIn([question("q", "older")]);
  server.closeStatus = 400;
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/older`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("Snooze this question").click();
  await page.getByRole("menuitem", { name: /^Tomorrow/ }).click();
  await expect.element(page.getByText(/Update Switchboard to snooze/)).toBeVisible();
  expect(panel()?.innerText).toContain("Question q?");
});

it("keeps the question and its pick until Switchboard confirms a snooze", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("busy", 1)]);
  await using server = standIn([question("q", "busy", { kind: "do" })]);
  const held = Promise.withResolvers<void>();
  server.holdPost = held.promise;
  server.closeStatus = 409;
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/busy`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("Snooze this question").click();
  await page.getByRole("menuitem", { name: /^Tomorrow/ }).click();
  await expect.element(inPanel("Snooze this question")).toBeDisabled();
  await inPanel("Done").click();
  await expect.element(inPanel("Send")).toBeDisabled();
  // A second snooze can't start behind the first, also not in a panel that was folded meanwhile.
  await inPanel("Fold the questions").click();
  await inPanel(/^Needs you/).click();
  await expect.element(inPanel("Snooze this question")).toBeDisabled();
  await expect.element(inPanel("Send")).toBeDisabled();
  const before = server.reads;
  held.resolve();
  await expect.element(page.getByText(/Couldn’t snooze the question/)).toBeVisible();
  await expect.poll(() => server.reads).toBeGreaterThan(before);
  await expect.element(inPanel("Snooze this question")).toBeEnabled();
  await expect.element(inPanel("Send")).toBeEnabled();
  expect(server.closes).toHaveLength(1);
});

it("says that a send wasn’t confirmed also when its question is gone by then", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("left", 1)], {
    acceptCommands: true,
    holdCommand: (command) => command.type === "message.dispatch",
  });
  await using server = standIn([question("q", "left", { kind: "do" })]);
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/left`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("Done").dblClick();
  await expect.poll(sent).toEqual([["left", "> Question q?\n\nDone"]]);
  await expect.element(inPanel("Done")).toHaveAttribute("aria-pressed", "true");
  server.questions = [];
  await readQuestionsNow();
  await expect.poll(panel).toBeNull();
  await rejectPendingCommand("The provider is off.");
  await expect.element(page.getByText(/T3 didn’t confirm it/)).toBeVisible();
});

it.each(["own", "child"])(
  "explains a stopped send when the last %s question was snoozed elsewhere",
  async (which) => {
    using _environment = installFakeEnvironment(
      [threadWithHistory("own", 1), threadWithHistory("child", 1)],
      { acceptCommands: true },
    );
    useThreadNestingStore.setState({
      placed: { [`${ENVIRONMENT_ID}:child`]: `${ENVIRONMENT_ID}:own` },
    });
    using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
    await using server = standIn([question("q", which, { kind: "do" })]);
    await page.viewport(1200, 900);
    await using _app = await openApp(`/${ENVIRONMENT_ID}/own`);
    await expect.poll(panel).not.toBeNull();
    if (which === "child") await inPanel(/^Needs you/).click();
    server.questions = [question("q", which, { kind: "do", snoozedUntil: "2099-02-01T09:00:00Z" })];
    await inPanel("Done").click();
    if (which === "child") await expect.poll(panel).toBeNull();
    else await expect.element(inPanel(/^1 snoozed/)).toBeVisible();
    await expect.element(page.getByText(/A question was snoozed/)).toBeVisible();
    expect(sent()).toEqual([]);
    expect(server.closes).toEqual([]);
  },
);

it("names each Wake while there are several", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("rest", 1)]);
  await using _server = standIn(
    ["a", "b"].map((id) => question(id, "rest", { snoozedUntil: "2099-02-01T09:00:00Z" })),
  );
  await page.viewport(1200, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/rest`);
  await expect.poll(panel).not.toBeNull();
  await inPanel("2 snoozed").click();
  await expect.element(inPanel("Wake Question b?")).toBeVisible();
  await inPanel("Wake Question a?").click();
  await expect.element(inPanel("Wake")).toBeVisible();
});

it("answers from Home's Inbox: the row stays until the last one, then the next thread shows", async () => {
  using _environment = installFakeEnvironment(
    [threadWithHistory("asks", 1), threadWithHistory("later", 1)],
    { acceptCommands: true },
  );
  await using server = standIn([
    question("one", "asks", { options: [{ name: "Friday" }, { name: "Monday" }] }),
    question("two", "asks", { kind: "do", askedAt: "2026-01-01T11:00:00.000Z" }),
    question("three", "later", { time: "10+ minutes", options: [{ name: "Blue" }] }),
  ]);
  await page.viewport(1300, 900);
  await using _app = await openApp("/home/inbox");
  const reader = (name: string) => page.getByRole("article", { name });
  await expect.element(reader("Thread asks")).toBeVisible();
  await expect.poll(() => panel()?.innerText).toContain("Question one?");
  // What the thread said keeps at least half of the reader.
  const height = (element: Element) => element.getBoundingClientRect().height;
  expect(height(panel()!)).toBeLessThan(height(reader("Thread asks").element()) / 2);

  // In the panel the Inbox's keys do nothing, and Escape gives them back.
  await userEvent.keyboard("a");
  await expect.element(inPanel("Friday")).toHaveFocus();
  await userEvent.keyboard("sjz");
  await expect.element(reader("Thread asks")).toBeVisible();
  expect(dispatchedCommands()).toEqual([]);
  await userEvent.keyboard("{Escape}j");
  await expect.element(reader("Thread later")).toBeVisible();
  await userEvent.keyboard("k");

  await inPanel("Friday").click();
  await inPanel("Send").click();
  await expect.poll(sent).toEqual([["asks", "> Question one?\n\nFriday"]]);
  await expect.poll(() => panel()?.innerText).toContain("Question two?");
  expect(panel()!.innerText).not.toContain("Question one?");
  await expect.element(reader("Thread asks")).toBeVisible();
  await expect.element(page.getByText("2 here")).toBeVisible();

  await inPanel("Done").click();
  await expect.element(reader("Thread later")).toBeVisible();
  const work = page.getByRole("list", { name: "Work list" });
  await expect.element(work.getByRole("button", { name: /^Answered\. Thread asks/ })).toBeVisible();
  expect(sent()).toHaveLength(2);

  // Answered elsewhere: the reader keeps what he is reading.
  server.questions = [];
  await readQuestionsNow();
  await expect.poll(panel).toBeNull();
  await expect.element(reader("Thread later")).toBeVisible();
});

it("in Home's Inbox, a question asked since waits for its newer row, and drafts stay", async () => {
  // The list outlives its page, so the test above would leave its own.
  useInboxPass.setState(EMPTY_PASS, true);
  using _environment = installFakeEnvironment([threadWithHistory("asks", 1)], {
    acceptCommands: true,
  });
  await using server = standIn([question("one", "asks", { options: [{ name: "Friday" }] })]);
  await page.viewport(1300, 900);
  await using _app = await openApp("/home/inbox");
  await expect.element(page.getByRole("article", { name: "Thread asks" })).toBeVisible();
  await expect.poll(() => panel()?.innerText).toContain("Question one?");

  // A reaches the answers of a folded panel too.
  await inPanel("Fold the questions").click();
  await userEvent.keyboard("{Escape}a");
  await expect.element(inPanel("Friday")).toHaveFocus();
  await userEvent.keyboard("{Escape}");

  // A message closes no question, so another one can be half written when the agent closes it.
  const box = page.getByRole("textbox", { name: "Reply" });
  await box.fill("First thought");
  await userEvent.keyboard("{Enter}");
  await expect.poll(sent).toEqual([["asks", "First thought"]]);
  await page
    .getByRole("list", { name: "Work list" })
    .getByRole("button", { name: /Thread asks/ })
    .click();
  await box.fill("Second thought");
  server.questions = [question("two", "asks", { options: [{ name: "Blue" }] })];
  await readQuestionsNow();
  await expect.poll(panel).toBeNull();
  await expect.element(box).toHaveValue("Second thought");

  await page.getByRole("button", { name: "Show it here" }).click();
  await expect.poll(() => panel()?.innerText).toContain("Question two?");
  await inPanel("Blue").click();
  await expect.poll(sent).toHaveLength(2);
});

it("in Home's full list, the keys answer the question of another thread the user just opened", async () => {
  useInboxPass.setState(EMPTY_PASS, true);
  useThreadNestingStore.setState({
    placed: { [`${ENVIRONMENT_ID}:guest`]: `${ENVIRONMENT_ID}:host` },
  });
  using _nesting = { [Symbol.dispose]: () => useThreadNestingStore.setState({ placed: {} }) };
  using _environment = installFakeEnvironment(
    [threadWithHistory("host", 1), threadWithHistory("guest", 1)],
    { acceptCommands: true },
  );
  const days = {
    askedAt: "2026-04-01T10:00:00.000Z",
    options: [{ name: "Friday" }, { name: "Monday" }],
  };
  await using _server = standIn([
    ...["one", "two", "three", "four", "five"].map((id) => question(id, "host", days)),
    question("theirs", "guest", { ...days, time: "30+ minutes" }),
  ]);
  await page.viewport(1300, 700);
  setOneAtATime(false, true);
  using _view = { [Symbol.dispose]: () => setOneAtATime(true, true) };
  await using _app = await openApp("/home/inbox");
  await expect.poll(() => panel()?.innerText).toContain("Question one?");
  const shownQuestion = () =>
    document.activeElement?.closest<HTMLElement>("[data-question]")?.dataset.question;
  await inPanel("Show 1 in its threads").click();
  await expect.element(page.getByText("Question theirs?")).toBeInViewport();
  // Opened in the other view, the list starts at its top, and the keys mean the first again.
  await inPanel("Hide 1 in its threads").click();
  await inPanel("Show one at a time").click();
  await inPanel("Show 1 in its threads").click();
  await inPanel("Show the full list").click();
  await userEvent.keyboard("{Escape}1");
  await expect.poll(() => shownQuestion()).toBe("one");
  await inPanel("Hide 1 in its threads").click();
  await inPanel("Show 1 in its threads").click();
  await userEvent.keyboard("{Escape}1{Enter}");
  await expect.poll(sent).toEqual([["guest", "> Question theirs?\n\nFriday"]]);
});

it("in Home's Inbox, cards turn by swipe and by answer, and send the options picked on them", async () => {
  useInboxPass.setState(EMPTY_PASS, true);
  const long = [
    ...Array.from({ length: 40 }, (_, index) => `Paragraph ${index} about the plan.`),
    "## Which day (D1)",
    "Friday is quieter.",
    ...Array.from({ length: 40 }, (_, index) => `Detail ${index}.`),
  ].join("\n\n");
  using _environment = installFakeEnvironment(
    [
      replying(threadWithHistory("first", 1), long),
      threadWithHistory("second", 1),
      threadWithHistory("third", 1),
    ],
    { acceptCommands: true },
  );
  // After the runs of the fake threads.
  const days = {
    askedAt: "2026-04-01T10:00:00.000Z",
    options: [{ name: "Friday" }, { name: "Monday" }],
  };
  await using _server = standIn([
    question("one", "first", { ...days, label: "D1" }),
    question("two", "first", { ...days, label: "D2", brief: "Monday gives us more time." }),
    question("three", "second", { ...days, time: "10+ minutes" }),
    question("four", "third", { ...days, time: "30+ minutes" }),
    question("five", "third", {
      ...days,
      time: "30+ minutes",
      askedAt: "2026-04-01T10:01:00.000Z",
    }),
  ]);
  await page.viewport(1300, 900);
  await using _app = await openApp("/home/inbox");
  const reader = (name: string) => page.getByRole("article", { name: `Thread ${name}` });
  await expect.element(reader("first")).toBeVisible();
  await expect.poll(() => panel()?.innerText).toContain("Question one?");

  // The conversation shows the passage that the question comes from.
  const heading = page.getByRole("heading", { name: "Which day (D1)" });
  await expect.element(heading).toBeInViewport();

  await page.getByRole("button", { name: "Cards" }).click();
  await expect.element(page.getByRole("list", { name: "Work list" })).not.toBeInTheDocument();
  await expect.element(reader("first")).toHaveFocus();

  // A number goes to an option and sends nothing. Enter picks it, and the next question shows.
  await userEvent.keyboard("2");
  const current = () =>
    page.elementLocator(document.querySelector("[data-inbox-card]:not([inert])")!);
  await expect.element(current().getByRole("button", { name: "Monday" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(current().getByText("2 of 2")).toBeVisible();
  expect(sent()).toEqual([]);

  // Turning a card with a fresh pick would send it. Reading the brief must not.
  await current().getByRole("button", { name: "Show brief" }).click();
  await expect.element(current().getByText("Monday gives us more time.")).toBeVisible();
  await userEvent.keyboard("1{ArrowRight}");
  const cards = document.querySelector("[data-custom=home-cards]")!;
  const momentum = (timeStamp: number) =>
    Object.defineProperty(new WheelEvent("wheel", { deltaX: 180, bubbles: true }), "timeStamp", {
      value: timeStamp,
    });
  cards.dispatchEvent(momentum(1));
  await expect.element(current().getByText("Monday gives us more time.")).toBeVisible();
  expect(sent()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  cards.dispatchEvent(momentum(10));
  await expect.element(current().getByRole("button", { name: "Show brief" })).toHaveFocus();
  expect(sent()).toEqual([]);

  // A turn with nowhere to go sends nothing. Skip keeps the pick, which is an old one after that.
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(reader("first")).toBeVisible();
  await userEvent.keyboard("{Escape}j");
  await expect.element(reader("second")).toBeVisible();
  await userEvent.keyboard("k");
  await expect.element(reader("first")).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(reader("second")).toBeVisible();
  await userEvent.keyboard("k");
  await expect.element(reader("first")).toBeVisible();
  expect(sent()).toEqual([]);
  await current().getByRole("button", { name: "Previous question" }).click();
  await current().getByRole("button", { name: "Friday" }).click();

  // One swipe with its run-out is one card, and takes the picked option along.
  const swipe = (deltas: readonly number[]) => {
    const target = document.querySelector("[data-custom=home-cards]")!;
    for (const deltaX of deltas)
      target.dispatchEvent(new WheelEvent("wheel", { deltaX, bubbles: true }));
  };
  swipe([30, 60, 80, 60, 40, 20, 10, 5]);
  await expect.element(reader("second")).toBeVisible();
  await expect.poll(sent).toEqual([["first", "> D1: Question one?\n\nFriday"]]);

  // A short one follows the fingers and springs back.
  const track = document.querySelector<HTMLElement>("[data-custom=home-cards] > div")!;
  // The first gesture ends with a pause, so each try waits for one.
  await expect
    .poll(
      () => {
        swipe([20, 30]);
        return track.style.translate;
      },
      { interval: 300 },
    )
    .toBe("-50px");
  await expect.poll(() => track.style.translate).toBe("");
  await expect.element(reader("second")).toBeVisible();

  await userEvent.keyboard("1{Enter}");
  await expect.element(reader("third")).toBeVisible();
  // Typed faster than the next question shows, each number still means its own question.
  await userEvent.keyboard("1{Enter}2{Enter}");
  await expect.element(page.getByText("That was the last one.")).toBeVisible();
  expect(sent().at(-1)![1]).toMatch(/Question four\?\n\nFriday[^]*Question five\?\n\nMonday/);
  await expect.element(page.getByText("2 answered · 1 still open")).toBeVisible();
  await page.getByRole("button", { name: "Go to the open one" }).click();
  await expect.element(reader("first")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("list", { name: "Work list" })).toBeVisible();
  await expect.element(reader("first")).toBeVisible();
});
