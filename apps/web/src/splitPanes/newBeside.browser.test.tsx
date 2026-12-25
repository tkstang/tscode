import "../index.css";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The route loads ChatView lazily; importing it here keeps its first transform out of the timeout.
import "~/components/ChatView";
import {
  DraftId,
  finalizePromotedDraftThreadByRef,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { discardComposerDraft } from "~/lib/discardComposerDraft";
import {
  addFakeThread,
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  PROJECT_ID,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { panesOf } from "./splitPanes.logic";
import { useSplitPanesStore } from "./splitPanesStore";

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

/** The Mac keys, also where the tests run on Linux. */
const pressShortcut = async () => {
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  await userEvent.keyboard("{Meta>}{Control>}n{/Control}{/Meta}");
};
const editor = () => document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;

const freshSplits = (): Disposable => ({
  [Symbol.dispose]: () =>
    useSplitPanesStore.setState({ splits: [], collapsed: [], expandedKey: null }),
});

it("the shortcut opens a new thread beside this one, in its project and group", async () => {
  localStorage.clear();
  const group = { id: "crew", name: "Crew" };
  const thread = { ...threadWithHistory("here", 1), group };
  const ref = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  using _splits = freshSplits();
  using _environment = installFakeEnvironment([thread], {
    settings: { threadGroupsEnabled: true },
    acceptCommands: true,
  });
  // A first send waits for the project's t3.json.
  using _file = answerRpc(WS_METHODS.projectsReadFile, () =>
    Effect.succeed({
      relativePath: "t3.json",
      contents: "",
      byteLength: 0,
      truncated: false,
      exists: false,
    }),
  );
  await page.viewport(1600, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  const panes = () => useSplitPanesStore.getState().splits.flatMap(panesOf);
  const path = () => app.router.history.location.pathname;

  await pressShortcut();
  await vi.waitFor(() => expect(path()).toMatch(/^\/draft\//));
  const draftId = path().split("/").at(-1)!;
  const draft = useComposerDraftStore.getState().draftThreadsByThreadKey[draftId]!;
  expect(draft).toMatchObject({ projectId: PROJECT_ID, group });
  expect(panes()).toEqual([ref, scopeThreadRef(ENVIRONMENT_ID, draft.threadId)]);
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  // Its text waits in the pane while the other one has the focus, and is there again after.
  await vi.waitFor(() => expect(document.activeElement).toBe(editor()));
  await userEvent.keyboard("Look into this");
  await page.getByText(`Answer 0 for ${thread.id}.`).click();
  await vi.waitFor(() => expect(path()).toBe(`/${ENVIRONMENT_ID}/${thread.id}`));
  const pane = await vi.waitFor(() => {
    const element = document.querySelector<HTMLElement>("[data-split-draft]");
    expect(element?.textContent).toContain("Look into this");
    return element!;
  });
  await userEvent.click(pane);
  await vi.waitFor(() => expect(path()).toBe(`/draft/${draftId}`));
  await vi.waitFor(() => expect(editor().textContent).toBe("Look into this"));

  // From the draft there is no other new thread to open.
  await pressShortcut();
  await expect.element(page.getByText(/^Send this new thread first/).first()).toBeVisible();
  expect(panes()).toHaveLength(2);

  // Sent, it stays in its pane as the thread it became.
  const launched: unknown[] = [];
  using _launch = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.launchThread,
    (input: { readonly threadId: ThreadId; readonly group?: unknown }) => {
      launched.push([input.threadId, input.group]);
      addFakeThread({ ...threadWithHistory(input.threadId, 1), group });
      return Effect.succeed({ threadId: input.threadId, resumed: false, sequence: 1 });
    },
  );
  editor().focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(launched).toEqual([[draft.threadId, group]]));
  // What the app's bootstrap does once the server has the message; this test mounts only the app.
  await vi.waitFor(() =>
    expect(
      useComposerDraftStore.getState().getDraftSession(DraftId.make(draftId))?.promotedTo,
    ).toBeTruthy(),
  );
  finalizePromotedDraftThreadByRef(scopeThreadRef(ENVIRONMENT_ID, draft.threadId));
  await vi.waitFor(() => expect(path()).toBe(`/${ENVIRONMENT_ID}/${draft.threadId}`));
  expect(panes()).toEqual([ref, scopeThreadRef(ENVIRONMENT_ID, draft.threadId)]);
  await expect.element(page.getByText(`Answer 0 for ${draft.threadId}.`)).toBeVisible();
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
});

it("closing the unsent pane goes back to the thread and keeps the text; in a narrow window it opens alone", async () => {
  localStorage.clear();
  const thread = threadWithHistory("lone", 1);
  using _splits = freshSplits();
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1600, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  const path = () => app.router.history.location.pathname;

  await pressShortcut();
  await vi.waitFor(() => expect(document.activeElement).toBe(editor()));
  const draftPath = path();
  expect(draftPath).toMatch(/^\/draft\//);
  await userEvent.keyboard("Later");
  const focused = document.querySelector("[data-split-pane-focused]")!;
  await userEvent.click(focused.querySelector('button[aria-label="Close pane"]')!);
  await vi.waitFor(() => expect(path()).toBe(`/${ENVIRONMENT_ID}/${thread.id}`));
  expect(useSplitPanesStore.getState().splits).toEqual([]);
  const draftId = draftPath.split("/").at(-1)!;
  expect(useComposerDraftStore.getState().draftsByThreadKey[draftId]?.prompt).toBe("Later");

  await page.viewport(700, 900);
  await vi.waitFor(() => expect(matchMedia("(max-width: 767px)").matches).toBe(true));
  // The query's own change event renders the app next.
  await vi.waitFor(() => expect(document.querySelector('[data-slot="sidebar-gap"]')).toBeNull());
  await pressShortcut();
  await vi.waitFor(() => expect(path()).toMatch(/^\/draft\//));
  expect(useSplitPanesStore.getState().splits).toEqual([]);
});

it("discarding the unsent thread goes to the pane beside it", async () => {
  localStorage.clear();
  const thread = threadWithHistory("stays", 1);
  using _splits = freshSplits();
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1600, 900);
  await using app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  const path = () => app.router.history.location.pathname;
  const visited: string[] = [];
  using _visits = {
    [Symbol.dispose]: app.router.history.subscribe(() => visited.push(path())),
  };

  await pressShortcut();
  await vi.waitFor(() => expect(document.activeElement).toBe(editor()));
  await userEvent.keyboard("Never mind");
  discardComposerDraft(DraftId.make(path().split("/").at(-1)!));
  await vi.waitFor(() => expect(path()).toBe(`/${ENVIRONMENT_ID}/${thread.id}`));
  expect(visited).not.toContain("/");
  expect(useSplitPanesStore.getState().splits).toEqual([]);

  // Discarded while another page is open, it sends a later visit nowhere.
  await pressShortcut();
  await vi.waitFor(() => expect(document.activeElement).toBe(editor()));
  await userEvent.keyboard("Again");
  const draftId = DraftId.make(path().split("/").at(-1)!);
  await app.router.navigate({ to: "/home" });
  await vi.waitFor(() => expect(document.querySelector("[data-split-grid]")).toBeNull());
  discardComposerDraft(draftId);
  expect(useSplitPanesStore.getState()).toMatchObject({ splits: [], routeForward: null });
});
