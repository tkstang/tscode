import "~/index.css";
import { CommandId, ProjectId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2ThreadLaunchError,
  type OrchestrationV2ThreadLaunchInput,
} from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  answerRpc,
  CODEX_PROVIDER,
  dispatchedCommands,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  replaceFakeThreads,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { usePullRequestThreadChoice } from "./homePullRequestStart";
import { usePullRequestFilter } from "./homePullRequestFilter";
import { useHomePullRequestsStore } from "./homePullRequestsStore";

// The socket is the only fake layer.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the same fake as upstream's ChatView browser tests, which its config exempts by name
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

const AT = "2026-03-17T19:12:28.000Z";

function pullRequest(number: number, title: string, state: object, repository = "acme/relay") {
  return {
    host: "github.com",
    repository,
    number,
    url: `https://github.com/${repository}/pull/${number}`,
    source: "created",
    linkedAt: AT,
    stack: null,
    snapshot: {
      state: "open",
      title,
      headBranch: "feature",
      baseBranch: "main",
      isDraft: false,
      updatedAt: AT,
      syncedAt: AT,
      ...state,
    },
  } as unknown as ThreadPullRequestLink;
}

function linkedThread(id: string, working: boolean, ...pullRequests: ThreadPullRequestLink[]) {
  const thread = threadWithHistory(id, 1);
  return {
    ...thread,
    pullRequests,
    runs: working
      ? thread.runs.map((run) => ({ ...run, status: "running" as const, completedAt: null }))
      : thread.runs,
  };
}

const FAILING = { checksState: "failing" };
const SCRATCH = "/workspace/scratch";
const SNAPSHOT = {
  cwd: SCRATCH,
  checkedAt: "2099-01-01T00:00:00.000Z",
  slashCommands: [],
  skills: [{ name: "land-pr", path: "/skills/land-pr/SKILL.md", enabled: true }],
};

/** Home's page over a fake machine that records launches and answers them with `answer`. */
async function openPage(
  threads: ReadonlyArray<FakeThread>,
  options: {
    readonly answer?: () => Effect.Effect<never, OrchestrationV2ThreadLaunchError>;
    readonly scratch?: Effect.Effect<unknown>;
    readonly provider?: object;
    readonly settings?: Record<string, unknown>;
  } = {},
) {
  localStorage.clear();
  usePullRequestFilter.setState(usePullRequestFilter.getInitialState(), true);
  useHomePullRequestsStore.setState(useHomePullRequestsStore.getInitialState(), true);
  usePullRequestThreadChoice.setState({ environmentId: null, models: {} });
  const launches: OrchestrationV2ThreadLaunchInput[] = [];
  await using stack = new AsyncDisposableStack();
  stack.use(
    installFakeEnvironment(threads, {
      acceptCommands: true,
      settings: { defaultRuntimeMode: "approval-required", ...options.settings },
      scratchWorkspaceRoot: SCRATCH,
      extraProjects: [{ id: ProjectId.make("scratch"), title: "scratch" }],
      providers: [{ ...CODEX_PROVIDER, workspaceSnapshots: [SNAPSHOT], ...options.provider }],
    }),
  );
  stack.use(
    answerRpc(
      WS_METHODS.projectsEnsureScratch,
      () => options.scratch ?? Effect.succeed({ projectId: "scratch" }),
    ),
  );
  // The same in every test: T3 keeps the answer for a while.
  const auth = { host: Option.some("github.com"), account: Option.some("sam") };
  stack.use(
    answerRpc(WS_METHODS.serverDiscoverSourceControl, () =>
      Effect.succeed({ versionControlSystems: [], sourceControlProviders: [{ auth }] }),
    ),
  );
  stack.use(
    answerRpc(
      ORCHESTRATION_V2_WS_METHODS.launchThread,
      (input: OrchestrationV2ThreadLaunchInput) => {
        launches.push(input);
        return options.answer?.() ?? Effect.succeed({ threadId: input.threadId, resumed: false });
      },
    ),
  );
  await page.viewport(1400, 900);
  stack.use(await openApp("/home/pull-requests"));
  await expect.element(page.getByRole("region", { name: "Needs you" })).toBeVisible();
  const moved = stack.move();
  return { launches, [Symbol.asyncDispose]: () => moved.disposeAsync() };
}

const message = () => page.getByRole("combobox", { name: "Message" });
const chips = () =>
  page.getByRole("list", { name: "Selected pull requests" }).getByRole("listitem");

it("starts one thread for the pull requests picked by keyboard, in the default access mode, and links them", async () => {
  await using app = await openPage([
    linkedThread(
      "idle",
      false,
      pullRequest(1, "Check reconnects", FAILING),
      pullRequest(2, "Limit retries", FAILING),
    ),
    linkedThread("busy", true, pullRequest(3, "Pin the image", { reviewDecision: "approved" })),
  ]);
  const needsYou = page.getByRole("region", { name: "Needs you" });

  // J reaches the busy row last, where X must do nothing.
  await userEvent.keyboard("jxjxjx");
  await expect.element(chips()).toHaveLength(2);
  await userEvent.keyboard("c{Enter}{Enter}");

  const inProgress = page.getByRole("region", { name: "In progress" });
  const first = inProgress.getByRole("link", { name: "Check reconnects" });
  await expect.element(first).toHaveFocus();
  await expect.element(inProgress.getByRole("link", { name: "Limit retries" })).toBeVisible();
  await expect.element(needsYou).not.toBeInTheDocument();
  expect(app.launches).toMatchObject([
    {
      projectId: "scratch",
      title: "Fix 2 pull requests",
      runtimeMode: "approval-required",
      workspaceStrategy: { type: "root" },
    },
  ]);
  const { threadId } = app.launches[0]!;
  await vi.waitFor(() =>
    expect(dispatchedCommands()).toMatchObject([
      { type: "thread.pull-request.link", threadId, number: 1 },
      { type: "thread.pull-request.link", threadId, number: 2 },
    ]),
  );
});

it("keeps a refused launch's ids until T3 says no such thread exists", async () => {
  const refused = (input: { readonly threadId: ThreadId }, cause: Error) =>
    Effect.fail(
      new OrchestrationV2GetThreadProjectionError({ ...input, message: "Failed to load", cause }),
    );
  const missing = new Error("No thread");
  missing.name = "ProjectionStoreThreadNotFoundError";
  let cause = new Error("Busy");
  await using app = await openPage(
    [linkedThread("idle", false, pullRequest(1, "Check reconnects", FAILING))],
    {
      answer: () =>
        Effect.fail(
          new OrchestrationV2ThreadLaunchError({
            commandId: CommandId.make("launch"),
            projectId: ProjectId.make("scratch"),
            message: "Failed to launch thread",
          }),
        ),
    },
  );
  using _read = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ({ threadId }: { readonly threadId: ThreadId }) => refused({ threadId }, cause),
  );
  await userEvent.keyboard("jxc{Enter}");
  await expect.element(page.getByText(/didn’t confirm the start/)).toBeVisible();
  // The repeat is refused for certain, but that says nothing about the first try.
  cause = missing;
  await page.getByRole("button", { name: "Try again" }).click();
  await vi.waitFor(() => expect(app.launches).toHaveLength(2));
  await expect.element(page.getByRole("button", { name: "Try again" })).toBeEnabled();
  expect(app.launches[1]).toEqual(app.launches[0]);
  await page.getByRole("button", { name: "Cancel" }).click();

  await userEvent.keyboard("xc{Enter}");
  await expect.element(page.getByText(/The thread didn’t start/)).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(app.launches).toHaveLength(4));
  expect(app.launches[3]!.threadId).not.toBe(app.launches[2]!.threadId);
});

it("never carries a message over to another pull request", async () => {
  const first = linkedThread("first", false, pullRequest(1, "Check reconnects", FAILING));
  const second = linkedThread("second", false, pullRequest(2, "Limit retries", FAILING));
  await using _app = await openPage([first, second]);
  await page.getByRole("checkbox", { name: "Select Check reconnects" }).click();
  await page.getByRole("button", { name: "Land" }).click();
  replaceFakeThreads([second]);
  await expect.element(chips()).toHaveTextContent("relay#1no longer listed");
  await expect.element(message()).toHaveValue("$land-pr ");

  replaceFakeThreads([first, second]);
  const back = page.getByRole("checkbox", { name: "Select Check reconnects" });
  await expect.element(back).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Select Limit retries" }).click();
  await expect.element(chips()).toHaveTextContent("relay#2");
  await expect
    .element(message())
    .toHaveValue("Fix what's wrong with this pull request. Push the fixes, but don't merge.");
});

it("doesn't start on a pull request that a thread began on meanwhile, also one that tags hide", async () => {
  const idle = linkedThread("idle", false, pullRequest(1, "Check reconnects", FAILING));
  const hidden = {
    ...linkedThread("hidden", true, pullRequest(1, "Check reconnects", FAILING)),
    title: "Private work",
    shell: { tags: ["private"] },
  };
  const scratch = Promise.withResolvers<{ readonly projectId: string }>();
  await using app = await openPage([idle], {
    scratch: Effect.promise(() => scratch.promise),
    settings: { hideTaggedThreads: true, hiddenThreadTags: ["private"] },
  });
  await userEvent.keyboard("jxc{Enter}");
  await expect.element(page.getByRole("button", { name: "Starting…" })).toBeVisible();
  replaceFakeThreads([idle, hidden]);
  await expect
    .element(page.getByRole("checkbox", { name: /Another thread is already working on it/ }))
    .not.toBeChecked();
  scratch.resolve({ projectId: "scratch" });
  await expect.element(page.getByText(/another thread began on relay#1/)).toBeVisible();
  expect(app.launches).toEqual([]);
  expect(document.body.textContent).not.toContain("Private work");
});

it("holds Enter while the skill list is open with nothing to pick", async () => {
  await using app = await openPage(
    [linkedThread("idle", false, pullRequest(1, "Check reconnects", FAILING))],
    // Another folder's skills, and none known for the thread's own.
    { provider: { workspaceSnapshots: [], skills: SNAPSHOT.skills } },
  );
  await userEvent.keyboard("jxc $land{Enter}");
  await expect.element(page.getByText("Loading skills…")).toBeVisible();
  await expect.element(page.getByRole("option")).not.toBeInTheDocument();
  expect(app.launches).toEqual([]);
  expect(useHomePullRequestsStore.getState().status).toBe("idle");
});

it("filters by work and personal, and still names a selected pull request it hides", async () => {
  await using app = await openPage([
    linkedThread(
      "idle",
      false,
      pullRequest(1, "Check reconnects", FAILING),
      pullRequest(2, "Limit retries", FAILING),
      pullRequest(3, "Fix the notes", FAILING, "Sam/notes"),
    ),
  ]);
  const sides = page.getByRole("group", { name: "Show pull requests" });
  const title = (name: string) => page.getByRole("link", { name });
  await sides.getByRole("button", { name: "Personal, 1" }).click();
  await expect.element(title("Fix the notes")).toBeVisible();
  await expect.element(title("Check reconnects")).not.toBeInTheDocument();
  await expect.element(page.getByText(/^2 hidden, 2 in Needs you\./)).toBeVisible();
  // The tab still counts everything that needs him.
  await expect
    .element(page.getByRole("navigation", { name: "Home pages" }).getByText("3", { exact: true }))
    .toBeVisible();

  await userEvent.keyboard("jx");
  await sides.getByRole("button", { name: "Work, 2" }).click();
  await expect.element(chips()).toHaveTextContent("sam/notes#3hidden by the filter");
  // The keys walk only what shows.
  await userEvent.keyboard("jx");
  await expect.element(chips().nth(0)).toHaveTextContent("sam/notes#3hidden by the filter");
  await expect.element(chips().nth(1)).toHaveTextContent("relay#1");
  await userEvent.keyboard("c{Enter}");
  await vi.waitFor(() => expect(app.launches).toHaveLength(1));
  expect(app.launches[0]).toMatchObject({ title: "Fix 2 pull requests" });

  await page.getByRole("button", { name: "Organization" }).click();
  await page.getByRole("menuitemradio", { name: /^Sam\s*1$/ }).click();
  await expect.element(page.getByRole("button", { name: "Organization: Sam" })).toBeVisible();
  expect(JSON.parse(localStorage.getItem("tkstang:home:pull-request-filter")!)).toMatchObject({
    show: "github.com/sam",
  });
  replaceFakeThreads([linkedThread("idle", false, pullRequest(2, "Limit retries", FAILING))]);
  await expect
    .element(page.getByText(/hides every open pull request: none is in sam/))
    .toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await expect.element(title("Limit retries")).toBeVisible();
});

it("moves an organization to Personal", async () => {
  await using _app = await openPage([
    linkedThread("idle", false, pullRequest(1, "Check reconnects", FAILING)),
  ]);
  await page.getByRole("button", { name: "Personal, 0" }).click();
  await expect.element(page.getByText(/none is in Personal/)).toBeVisible();
  await page.getByRole("button", { name: "Organization" }).click();
  await page.getByRole("menuitem", { name: "Personal organizations" }).click();
  await page.getByRole("menuitemcheckbox", { name: "acme" }).click();
  await userEvent.keyboard("{Escape}{Escape}");
  await expect.element(page.getByRole("link", { name: "Check reconnects" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Personal, 1" })).toBeVisible();
});
