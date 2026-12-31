import "~/index.css";
import { deadlineStore } from "@t3tools/client-runtime/clock";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  replaceFakeThreads,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { readQuestionsNow } from "~/needsYou/openQuestions";
import { useThreadNestingStore } from "../../sidebar/nesting/threadNestingStore";
import { useNeedSnoozes } from "../../sidebar/spaces/needSnoozeStore";
import { useSidebarSpacesStore } from "../../sidebar/spaces/sidebarSpacesStore";
import { useSpaceFollow } from "../../sidebar/spaces/spaceFollow";
import { writeHomeReaderSettings } from "../homeReader";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- use the app's fake socket as in the sidebar browser tests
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

const question = (threadId: string, snoozedUntil: string | null = null) => ({
  id: "ask-" + threadId,
  revision: 1,
  environmentId: ENVIRONMENT_ID,
  threadId,
  kind: "decide",
  time: "under a minute",
  question: "Choose a pot?",
  askedAt: "2026-01-01T10:00:00.000Z",
  snoozedUntil,
});

function switchboard(questions: ReturnType<typeof question>[]) {
  const endpoint = "https://switchboard.invalid";
  const inner = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(endpoint)) return inner(input, init);
    if (url !== endpoint + "/reader/needs-you") return Response.json({}, { status: 404 });
    if (init?.method !== "POST") return Response.json({ v: 1, questions, closed: [] });
    const { id, status, until } = JSON.parse(String(init.body));
    questions.find((q) => q.id === id)!.snoozedUntil = until ?? null;
    return Response.json({ id, status, snoozedUntil: until });
  };
  writeHomeReaderSettings({ endpoint, token: "made-up" });
  return {
    async [Symbol.asyncDispose]() {
      globalThis.fetch = inner;
      writeHomeReaderSettings({ endpoint: "", token: "" });
      await readQuestionsNow();
      localStorage.clear();
    },
  };
}

it("previews live group requests across Spaces, keeps deadlines and undoes only the change made here", async () => {
  await page.viewport(1400, 900);
  const group = { id: "garden", name: "Garden" };
  const fern = { ...threadWithHistory("fern", 1), group };
  const moss = threadWithHistory("moss", 1);
  const oak = {
    ...threadWithHistory("oak", 1),
    group,
    shell: {
      pendingRuntimeRequest: {
        kind: "command" as const,
        id: RuntimeRequestId.make("approve"),
        createdAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
      },
    },
  };
  using _env = installFakeEnvironment([fern, oak, moss], {
    acceptCommands: true,
    settings: { threadGroupsEnabled: true },
  });
  localStorage.clear();
  const later = "2099-05-01T00:00:00Z";
  const questions = [question("fern", later)];
  await using _server = switchboard(questions);
  const spaces = useSidebarSpacesStore.getState();
  const nesting = useThreadNestingStore.getState();
  const snoozes = useNeedSnoozes.getState();
  const follow = useSpaceFollow.getState();
  using _restore = {
    [Symbol.dispose]() {
      useSidebarSpacesStore.setState(spaces);
      useThreadNestingStore.setState(nesting);
      useNeedSnoozes.setState(snoozes);
      useSpaceFollow.setState(follow);
      vi.useRealTimers();
    },
  };
  const key = (id: string) => ENVIRONMENT_ID + ":" + id;
  useSidebarSpacesStore.setState({
    spaces: [
      { id: "north", name: "North", projectKeys: [], groupIds: ["garden"] },
      { id: "south", name: "South", projectKeys: [], threadKeys: [key("oak")] },
    ],
  });
  useThreadNestingStore.setState({ placed: { [key("moss")]: key("fern") } });
  await using _app = await openApp("/home/snooze");
  await readQuestionsNow();
  const region = page.getByRole("region", { name: "Snooze" });
  const button = (name: string | RegExp) =>
    region.getByRole("button", { name, exact: true }).first();
  const quiet = button(/^North, Needs you, Quiet Space/);
  await quiet.click();
  await expect
    .element(region.getByText(/Another awake Space still shows Thread oak/))
    .toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(quiet).toHaveFocus();
  await quiet.click();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(region.getByText(/North is quiet until.*Another awake Space still shows Thread oak/))
    .toBeVisible();
  await expect.element(button("Undo")).toHaveFocus();
  useSpaceFollow.setState({ following: true });
  await button("Undo").click();
  await expect.element(region.getByText(/Nothing was undone. This Mac follows/)).toBeVisible();
  const notice = page.getByRole("dialog", { name: "This Mac only follows" });
  await notice.getByRole("button", { name: "Dismiss notification" }).click();
  await expect.element(notice).not.toBeInTheDocument();
  useSpaceFollow.setState({ following: false });
  await button("Undo").click();
  await expect.element(region.getByText(/North is awake\./)).toBeVisible();

  await button(/^Garden, Needs you, 1 of 2/).click();
  await expect.element(region.getByText(/Put aside 1 request · Garden/)).toBeVisible();
  await expect.element(region.getByText(/1 outside North\./)).toBeVisible();
  await button("Unsnooze 1").click();
  await expect.element(region.getByText(/Threads asleep with a request wake too/)).toBeVisible();
  await button("Cancel").click();
  await button(/^Garden, Needs you, 1 of 2/).click();
  questions.push(question("moss"));
  await readQuestionsNow();
  await expect.element(region.getByText(/Put aside 2 requests · Garden/)).toBeVisible();
  await expect
    .element(region.getByText(/Includes 1 approval\. 1 existing end time kept\./))
    .toBeVisible();
  await button(/^Put aside until/).click();
  await expect.element(region.getByText(/Put aside 2 requests in Garden until/)).toBeVisible();
  expect(questions[0]!.snoozedUntil).toBe(later);
  expect(questions[1]!.snoozedUntil).toBeTruthy();
  expect(useNeedSnoozes.getState().threads.has(key("oak"))).toBe(true);
  await button("Undo").click();
  await expect.element(region.getByText(/Undid changes to 2 items/)).toBeVisible();
  expect(questions[1]!.snoozedUntil).toBeNull();

  useSpaceFollow.setState({ following: true });
  await expect.element(quiet).toBeDisabled();
  await button(/^Garden, Needs you,/).click();
  await expect.element(region.getByText(/Put aside 1 request · Garden/)).toBeVisible();
  await expect
    .element(region.getByText(/Thread oak · can only be changed on the Mac this one follows/))
    .toBeVisible();
  await button(/^Put aside until/).click();
  await expect.element(region.getByText(/Put aside requests in Garden until/)).toBeVisible();
  expect(useNeedSnoozes.getState().threads.has(key("oak"))).toBe(false);

  await button(/^Garden, Threads,/).click();
  await expect.element(region.getByText(/Thread oak · waiting for approval/)).toBeVisible();
  await button(/^Snooze until /).click();
  await expect.element(region.getByText(/Snoozed threads in Garden until/)).toBeVisible();
  await expect.element(region.getByText(/Skipped or incomplete: Thread oak/)).toBeVisible();
  const sent = dispatchedCommands().filter((c) => c.type === "thread.snooze");
  expect(sent.map((c) => c.threadId).sort()).toEqual(["fern", "moss"]);
  const shell = {
    snoozedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
    snoozedUntil: DateTime.makeUnsafe(sent[0]!.snoozedUntil),
  };
  replaceFakeThreads([{ ...fern, shell }, oak, { ...moss, shell }]);
  await expect.element(button(/^Garden, Threads, 2 of 3/)).toBeVisible();
  await button("Undo").click();
  await expect.element(region.getByText(/Undid changes to 2 items/)).toBeVisible();
  expect(dispatchedCommands().filter((c) => c.type === "thread.unsnooze")).toHaveLength(2);
  expect(questions[0]!.snoozedUntil).toBe(later);

  await page.viewport(530, 800);
  await button("Threads").click();
  await expect.element(button(/^Garden, Threads,/)).toBeVisible();
  await button("Needs you").click();
  expect(region.element().scrollWidth).toBeLessThanOrEqual(region.element().clientWidth);
  useSpaceFollow.setState({ following: false });
  await quiet.click();
  const end = Date.parse(sent[0]!.snoozedUntil);
  const deadline = deadlineStore(end);
  vi.setSystemTime(end);
  deadline.refresh();
  await expect.element(region.getByText("Choose a future time.")).toBeVisible();
  await expect.element(button("Quiet")).toBeDisabled();
});

it("leaves tag-hidden threads off the table and drops the preview when its row disappears", async () => {
  await page.viewport(1400, 900);
  const ivy = threadWithHistory("ivy", 1);
  const oak = threadWithHistory("oak", 1);
  const fern = { ...threadWithHistory("fern", 1), shell: { tags: ["private"] } };
  using _env = installFakeEnvironment([ivy, oak, fern], {
    settings: { hideTaggedThreads: true, hiddenThreadTags: ["private"] },
  });
  await using _app = await openApp("/home/snooze");
  const region = page.getByRole("region", { name: "Snooze" });
  const cell = region.getByRole("button", { name: /^Thread ivy, Threads,/ });
  await cell.click();
  await expect.element(region.getByRole("button", { name: /^Snooze until/ })).toHaveFocus();
  expect(region.element().textContent).not.toContain("Thread fern");
  replaceFakeThreads([oak, fern]);
  await expect.element(cell).not.toBeInTheDocument();
  await expect.element(region.getByRole("button", { name: "Undo" })).toHaveFocus();
  replaceFakeThreads([ivy, oak, fern]);
  await expect.element(cell).toBeVisible();
  expect(cell.element().getAttribute("aria-pressed")).toBe("false");
  await cell.click();
  await page.viewport(530, 800);
  await expect.element(region.getByRole("button", { name: "Threads", exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(region.getByRole("button", { name: "Undo" })).toHaveFocus();
});

it("keeps the earlier hold reachable when a fresh question arrives on the same thread", async () => {
  await page.viewport(1400, 900);
  using _env = installFakeEnvironment([threadWithHistory("mint", 1)]);
  const questions = [
    question("mint", "2099-06-01T00:00:00Z"),
    { ...question("mint"), id: "fresh" },
  ];
  await using _server = switchboard(questions);
  await using _app = await openApp("/home/snooze");
  await readQuestionsNow();
  const region = page.getByRole("region", { name: "Snooze" });
  await region.getByRole("button", { name: /^Snoozed ·/ }).click();
  await expect.element(region.getByRole("button", { name: "Snoozed · 1" })).toBeVisible();
  await region.getByRole("button", { name: /^Thread mint, Needs you, Put aside the rest/ }).click();
  await region.getByRole("button", { name: "Unsnooze the earlier ones" }).click();
  await region.getByRole("button", { name: "Wake", exact: true }).click();
  await expect.poll(() => questions[0]!.snoozedUntil).toBeNull();
  expect(questions[1]!.snoozedUntil).toBeNull();
});

it("keeps loose threads in one order as requests arrive, more rows open and the first leaves", async () => {
  await page.viewport(1400, 900);
  const threads = Array.from({ length: 13 }, (_, i) => ({
    ...threadWithHistory("seed-" + (i + 1), 1),
    shell: { latestUserMessageAt: DateTime.makeUnsafe(Date.UTC(2026, 10, 13 - i)) },
  }));
  using _env = installFakeEnvironment(threads);
  const questions: ReturnType<typeof question>[] = [];
  await using _server = switchboard(questions);
  await using _app = await openApp("/home/snooze");
  const region = page.getByRole("region", { name: "Snooze" });
  await expect.element(region.getByRole("button", { name: "Show 3 more" })).toBeVisible();
  const titles = () =>
    Array.from(region.element().querySelectorAll("tbody th bdi"), (e) => e.textContent).slice(1);
  // Until he uses the page, one that asks comes first, as while machines still load.
  questions.push(question(threads[4]!.id));
  await readQuestionsNow();
  const ordered = [threads[4]!, ...threads.filter((_, i) => i !== 4)].map((t) => t.title);
  await expect.poll(titles).toEqual(ordered.slice(0, 10));
  await region.getByRole("heading", { name: "Snooze" }).click();
  for (const extra of [threads[11]!, threads[10]!]) {
    questions.push(question(extra.id));
    await readQuestionsNow();
    await expect
      .element(region.getByRole("button", { name: extra.title + ", Needs you, Put aside" }))
      .toBeVisible();
  }
  expect(titles()).toEqual(ordered.slice(0, 12));
  await region.getByRole("button", { name: "Show 1 more" }).click();
  expect(titles()).toEqual(ordered);
  replaceFakeThreads(threads.slice(1));
  await expect.poll(titles).toEqual(ordered.filter((title) => title !== threads[0]!.title));
});
