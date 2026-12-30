import "~/index.css";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2ThreadBoundedSnapshot,
  OrchestrationV2ThreadHistoryPage,
  type OrchestrationV2GetThreadProjectionInput,
} from "@t3tools/contracts/orchestrationV2";
import * as Schema from "effect/Schema";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  ScheduledTaskError,
  type ScheduledTaskUpsertInput,
  type ScheduledTaskSetEnabledInput,
} from "@t3tools/contracts/scheduledTask";
import type * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { serverEnvironment } from "~/state/server";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  PROJECT_ID,
  projectionOf,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import "./AutomationSetup";
import "./AutomationRuns";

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

const thread = threadWithHistory("harbor", 1);
const daily = {
  id: "forecast",
  title: "Forecast",
  prompt: "Check the weather.",
  enabled: true,
  projectId: PROJECT_ID,
  threadId: thread.id,
  schedule: { type: "interval", everyMs: 900000 },
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  updatedAt: "2026-10-01T00:00:00Z",
};
const once = {
  ...daily,
  id: "tides",
  title: "Tides",
  schedule: { type: "once", runAt: "2030-01-01T00:00:00Z" },
};
const button = (name: string) => page.getByRole("button", { name, exact: true });
const checkbox = (name: string | RegExp) => page.getByRole("checkbox", { name, exact: true });

async function openSetup() {
  localStorage.clear();
  localStorage.setItem(
    "tscode:automations:order",
    JSON.stringify({ sort: "Name", descending: false, group: "Kind" }),
  );
  appAtomRegistry.refresh(
    serverEnvironment.scheduledTasksLive({ environmentId: ENVIRONMENT_ID, input: {} }),
  );
  await page.viewport(1450, 900);
  return openApp("/home/automations");
}

it("folding removes checked rows and keeps select-all and deletion inside the visible groups", async () => {
  using _env = installFakeEnvironment([thread]);
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.concat(
      Stream.succeed({ tasks: [daily, once, { ...daily, id: "winds", title: "Wind" }] }),
      Stream.never,
    ),
  );
  await using _app = await openSetup();
  await checkbox("Select Tides").click();
  const group = button("One time 1");
  await group.click();
  expect(page.getByText("1 selected").elements()).toHaveLength(0);
  await checkbox("Select all 2 visible automations").click();
  await group.click();
  await expect.element(checkbox("Select Tides")).not.toBeChecked();
  await button("Delete…").click();
  await expect.element(page.getByText(/Delete 2 automations.*Forecast.*Wind/)).toBeVisible();
  await button("Cancel").click();
});

it("a reopened create stays locked until the reply and retries with the same command ID", async () => {
  using _env = installFakeEnvironment([thread]);
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.concat(Stream.succeed({ tasks: [] }), Stream.never),
  );
  using _refs = answerRpc(WS_METHODS.vcsListRefs, () =>
    Effect.succeed({
      refs: [],
      isRepo: true,
      hasPrimaryRemote: true,
      nextCursor: null,
      totalCount: 0,
    }),
  );
  const submitted: ScheduledTaskUpsertInput[] = [];
  const reply = Deferred.makeUnsafe<never, ScheduledTaskError>();
  using _upsert = answerRpc(WS_METHODS.scheduledTasksUpsert, (input: ScheduledTaskUpsertInput) => {
    submitted.push(input);
    return submitted.length === 1
      ? Deferred.await(reply)
      : Effect.succeed({ task: { ...daily, ...input } });
  });
  await using _app = await openSetup();
  await button("New automation").click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Weather");
  await page.getByRole("textbox", { name: "Instructions" }).fill("Read the forecast.");
  await button("Create").click();
  await vi.waitFor(() => expect(submitted).toHaveLength(1));
  try {
    await button("Close editor").click();
    await button("New automation").click();
    await expect
      .element(page.getByRole("textbox", { name: "Name", exact: true }))
      .toHaveValue("Weather");
    expect(button("Create").elements()).toHaveLength(0);
    await expect.element(button("Saving…")).toBeDisabled();
  } finally {
    Deferred.doneUnsafe(reply, Effect.fail(new ScheduledTaskError({ message: "Lost reply" })));
  }
  await button("Create").click();
  await expect.element(button("Close editor")).not.toBeInTheDocument();
  expect(submitted[0]?.commandId).toBeTruthy();
  expect(submitted.map((input) => input.commandId)).toEqual([
    submitted[0]?.commandId,
    submitted[0]?.commandId,
  ]);
});

it("a retry after a lost reply opens the schedule that exists instead of sending it again", async () => {
  using _env = installFakeEnvironment([thread]);
  const saved = Deferred.makeUnsafe<ScheduledTaskUpsertInput>();
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.succeed({ tasks: [] as unknown[] }).pipe(
      Stream.concat(
        Stream.fromEffect(
          Effect.map(Deferred.await(saved), (input) => ({
            tasks: [{ ...once, ...input, id: `scheduled-task:${input.commandId}`, enabled: false }],
          })),
        ),
      ),
      Stream.concat(Stream.never),
    ),
  );
  using _refs = answerRpc(WS_METHODS.vcsListRefs, () =>
    Effect.succeed({
      refs: [],
      isRepo: true,
      hasPrimaryRemote: true,
      nextCursor: null,
      totalCount: 0,
    }),
  );
  let sent = 0;
  using _upsert = answerRpc(WS_METHODS.scheduledTasksUpsert, (input: ScheduledTaskUpsertInput) => {
    sent++;
    Deferred.doneUnsafe(saved, Effect.succeed(input));
    return Effect.fail(new ScheduledTaskError({ message: "Lost reply" }));
  });
  await using _app = await openSetup();
  await button("New automation").click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Weather");
  await page.getByRole("textbox", { name: "Instructions" }).fill("Read the forecast.");
  await button("Create").click();
  await expect.element(page.getByText("Lost reply")).toBeVisible();
  await page.getByRole("button", { name: /^All 1/ }).click();
  await button("Create").click();
  await expect.element(button("Save")).toBeVisible();
  await expect
    .element(page.getByRole("textbox", { name: "Name", exact: true }))
    .toHaveValue("Weather");
  expect(sent).toBe(1);
});

it("Undo rechecks the next task after the previous reply from the same machine", async () => {
  using _env = installFakeEnvironment([thread]);
  const tasks = [daily, once];
  const revised = Deferred.makeUnsafe<void>();
  const edited = {
    ...once,
    enabled: false,
    title: "Edited elsewhere",
    updatedAt: "2026-10-03T00:00:00Z",
  };
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.succeed({ tasks }).pipe(
      Stream.concat(
        Stream.fromEffect(Effect.as(Deferred.await(revised), { tasks: [daily, edited] })),
      ),
      Stream.concat(Stream.never),
    ),
  );
  const first = Deferred.makeUnsafe<void>();
  const resumed: string[] = [];
  using _switch = answerRpc(
    WS_METHODS.scheduledTasksSetEnabled,
    ({ id, enabled }: ScheduledTaskSetEnabledInput) => {
      if (enabled) resumed.push(id);
      return Effect.as(enabled && id === daily.id ? Deferred.await(first) : Effect.void, {
        task: { ...tasks.find((t) => t.id === id), enabled, updatedAt: "2026-10-02T00:00:00Z" },
      });
    },
  );
  await using _app = await openSetup();
  await page.getByRole("button", { name: /^All / }).click();
  await checkbox(/^Select all/).click();
  await button("Pause").click();
  await button("Undo").click();
  try {
    await vi.waitFor(() => expect(resumed).toContain(daily.id));
    Deferred.doneUnsafe(revised, Effect.void);
    await expect.element(page.getByText("Edited elsewhere", { exact: true })).toBeVisible();
  } finally {
    Deferred.doneUnsafe(first, Effect.void);
  }
  await expect.element(page.getByText("Undo skipped 1 automation")).toBeVisible();
  expect(resumed).toEqual([daily.id]);
});

const encodeWindow = Schema.encodeSync(Schema.toCodecJson(OrchestrationV2ThreadBoundedSnapshot));

const encodePage = Schema.encodeSync(Schema.toCodecJson(OrchestrationV2ThreadHistoryPage));

it("opens Runs on demand, joins a split answer to its own schedule and reuses it after navigation", async () => {
  const base = threadWithHistory("coast", 2);
  const ids = [
    MessageId.make("scheduled-task-message:forecast:42:manual"),
    MessageId.make("scheduled-task-message:tides:webhook:delivery:13"),
  ];
  const fixture = {
    ...base,
    runs: base.runs.map((run, index) => ({ ...run, userMessageId: ids[index]! })),
    items: base.items.map((item) => {
      if (item.type === "user_message")
        return { ...item, messageId: ids[item.runId === base.runs[0]!.id ? 0 : 1]! };
      if (item.type === "assistant_message")
        return {
          ...item,
          text:
            item.runId === base.runs[0]!.id
              ? "Wind is picking up.\n\nTake shelter."
              : "Run result: nothing new",
        };
      return item;
    }),
  };
  using _env = installFakeEnvironment([fixture]);
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.concat(
      Stream.succeed({
        tasks: [daily, once].map((task) => ({
          ...task,
          threadId: fixture.id,
          workspaceStrategy: { type: "root" },
          modelSelection: fixture.modelSelection,
          threadMode: "continue",
        })),
      }),
      Stream.never,
    ),
  );
  const full = projectionOf(fixture);
  const projections: string[] = [];
  using _projection = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ fields, threadId }: OrchestrationV2GetThreadProjectionInput) => {
      if (fields?.length === 1 && fields[0] === "runs") projections.push(threadId);
      return Effect.succeed({ ...full, visibleTurnItems: [], turnItems: [] });
    },
  );
  const snapshot = encodeWindow({
    snapshotSequence: 1,
    projection: {
      ...full,
      visibleTurnItems: full.visibleTurnItems.slice(1),
      turnItems: full.turnItems.slice(1),
    },
    historyCursor: "older",
    hasMoreHistory: true,
    latestLocalTurnOrdinal: 4,
  });
  const older = encodePage({
    snapshotSequence: 1,
    items: full.visibleTurnItems.slice(0, 1),
    nextCursor: null,
    hasMoreHistory: false,
  });
  const fetch = globalThis.fetch;
  using _restore = {
    [Symbol.dispose]() {
      globalThis.fetch = fetch;
    },
  };
  const reads: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname.endsWith("/coast/bounded")) {
      reads.push("window");
      return Response.json(snapshot);
    }
    if (url.pathname.endsWith("/coast/history")) {
      reads.push(url.searchParams.get("view") + " " + url.searchParams.get("cursor"));
      return Response.json(older);
    }
    return fetch(input, init);
  };
  await using _app = await openSetup();
  await expect.element(checkbox("Select Forecast")).toBeVisible();
  expect(projections).toEqual([]);
  expect(reads).toEqual([]);
  await page.getByRole("link", { name: "Runs", exact: true }).click();
  const result = page.getByRole("button", { name: /Forecast.*Wind is picking up/ });
  await expect.element(result).toBeVisible();
  expect(projections).toEqual([fixture.id]);
  await expect.element(page.getByText("Nothing new · 1 run")).toBeVisible();
  await result.click();
  const answer = page.getByRole("complementary", { name: "Run answer" });
  await expect.element(answer.getByText("Take shelter.")).toBeVisible();
  expect(
    answer.getByRole("link", { name: "Open thread at answer" }).element().getAttribute("href"),
  ).toContain("#assistant-citation=");
  await answer.getByRole("link", { name: "Set up" }).click();
  await page.getByRole("link", { name: "Last runs" }).click();
  await expect.element(result).toBeVisible();
  expect(page.getByText("Nothing new · 1 run").elements()).toHaveLength(0);
  expect(reads).toEqual(["window", "conversation older"]);
});
