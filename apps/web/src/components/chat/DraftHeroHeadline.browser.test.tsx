import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The draft route loads ChatView lazily; importing it here keeps its first transform out of the test's timeout.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useUiStateStore } from "~/uiStateStore";
import { deriveLogicalProjectKeyFromSettings } from "@t3tools/client-runtime/state/project-grouping";
import { DEFAULT_SIDEBAR_SPACES_STATE } from "../sidebar/spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { SidebarHostContext } from "../sidebar/sidebarHost";
import { NewThreadLandsIn } from "./newThreadPicker/NewThreadSpaces";
import { useHeldSpacePickerScope } from "./newThreadPicker/useHeldSpacePickerScope";
import { openApp } from "../../../test/openApp";

// The socket is the only fake layer.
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

it("starting without a project moves focus to the newly mounted No project trigger", async () => {
  const scratchProjectId = ProjectId.make("project-scratch");
  using _environment = installFakeEnvironment([], {
    extraProjects: [{ id: scratchProjectId, title: "scratch" }],
    scratchWorkspaceRoot: "/workspace/scratch",
  });
  using _scratchRpc = answerRpc(WS_METHODS.projectsEnsureScratch, () =>
    Effect.succeed({ projectId: scratchProjectId }),
  );

  const emptyDraft = DraftId.make("draft-scratch-focus-empty");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), emptyDraft);

  await using _app = await openApp(`/draft/${emptyDraft}`);

  const startScratchButton = page.getByRole("button", { name: "or start without a project" });
  await expect.element(startScratchButton).toBeVisible();
  startScratchButton.element().focus();
  await userEvent.keyboard("{Enter}");

  await expect
    .element(page.getByRole("heading", { name: "What should we work on?" }))
    .toBeVisible();
  await vi.waitFor(() => {
    const trigger = document.querySelector<HTMLElement>("[data-draft-project-trigger]");
    expect(trigger?.textContent).toBe("No project");
    expect(document.activeElement).toBe(trigger);
  });
  await expect.element(page.getByRole("combobox", { name: "No project" })).toHaveFocus();
});

it("lays a right-to-left project name out right to left in the project tooltip", async () => {
  const rtlProjectId = ProjectId.make("project-rtl");
  const projectTitle = "مشروع لوحة التحكم الرئيسية (النسخة 2)";
  using _environment = installFakeEnvironment([], {
    extraProjects: [{ id: rtlProjectId, title: projectTitle }],
  });

  const draftId = DraftId.make("draft-rtl-project-tooltip");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, rtlProjectId), draftId);

  await using _app = await openApp(`/draft/${draftId}`);

  const trigger = page.getByRole("combobox", { name: projectTitle });
  await expect.element(trigger).toBeVisible();
  await trigger.hover();

  const tooltip = page.getByText(projectTitle, { exact: true }).last();
  await vi.waitFor(() => {
    expect(tooltip.element().closest("[data-slot='tooltip-popup']")).not.toBeNull();
  });
  expect(tooltip.element().closest("[dir]")?.getAttribute("dir")).toBe("rtl");
});

// custom: tkstang/new-thread-picker
it("a held Space scopes the project picker and offers to add a project outside it", async () => {
  const alphaId = ProjectId.make("project-alpha");
  using _environment = installFakeEnvironment([], {
    extraProjects: [
      { id: alphaId, title: "alpha" },
      { id: ProjectId.make("project-beta"), title: "beta" },
    ],
  });
  const alphaKey = deriveLogicalProjectKeyFromSettings(
    {
      environmentId: ENVIRONMENT_ID,
      id: alphaId,
      workspaceRoot: "/workspace/alpha",
      repositoryIdentity: null,
    },
    DEFAULT_CLIENT_SETTINGS,
  );
  useSidebarSpacesStore.setState({
    spaces: [{ id: "work", name: "Work", projectKeys: [alphaKey] }],
    selection: { spaceId: "work", appliedKeys: [alphaKey] },
  });
  useUiStateStore.getState().setSidebarProjectScopeKeys([alphaKey]);
  using _reset = {
    [Symbol.dispose]: () => {
      useSidebarSpacesStore.setState({ ...DEFAULT_SIDEBAR_SPACES_STATE, narrowing: null });
      useUiStateStore.getState().setSidebarProjectScopeKeys([]);
    },
  };

  const draftId = DraftId.make("draft-held-space-scope");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId);
  await using _app = await openApp(`/draft/${draftId}`);

  await expect.element(page.getByText("Lands in: Unspaced")).toBeVisible();
  await page.getByRole("combobox", { name: "render" }).click();
  await expect.element(page.getByRole("option", { name: "alpha" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "render" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "beta" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Show all projects" }).click();
  await expect.element(page.getByRole("option", { name: "beta" })).toBeVisible();
  await userEvent.keyboard("{Escape}");

  await page.getByRole("button", { name: "Add render to Work" }).click();
  await expect.element(page.getByText("Lands in: Work")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Add render to Work" }))
    .not.toBeInTheDocument();
});

// custom: tkstang/new-thread-picker
it("changing the new thread's group in the composer strip moves where it lands", async () => {
  using _environment = installFakeEnvironment([], { settings: { threadGroupsEnabled: true } });
  useSidebarSpacesStore.setState({
    spaces: [{ id: "reading", name: "Reading", projectKeys: [], groupIds: ["research"] }],
  });
  using _reset = {
    [Symbol.dispose]: () =>
      useSidebarSpacesStore.setState({ ...DEFAULT_SIDEBAR_SPACES_STATE, narrowing: null }),
  };

  const draftId = DraftId.make("draft-group-picker");
  const projectRef = scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID);
  useComposerDraftStore.getState().setProjectDraftThreadId(projectRef, draftId);
  const session = useComposerDraftStore.getState().getDraftSession(draftId)!;
  useComposerDraftStore
    .getState()
    .setLogicalProjectDraftThreadId(session.logicalProjectKey, projectRef, draftId, {
      group: { id: "research", name: "Research" },
    });
  await using _app = await openApp(`/draft/${draftId}`);

  await expect.element(page.getByText("Lands in: Reading")).toBeVisible();
  await page.getByRole("button", { name: "Group: Research" }).click();
  await page.getByRole("menuitemradio", { name: "No group" }).click();

  await expect.element(page.getByText("Lands in: Unspaced")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Group: No group" })).toBeVisible();
  expect(useComposerDraftStore.getState().getDraftSession(draftId)?.group).toBeUndefined();
});

// custom: tkstang/space-threads
it("lists the new thread itself in a Space from the hint or the Add to Space menu", async () => {
  using _environment = installFakeEnvironment([]);
  useSidebarSpacesStore.setState({
    spaces: [{ id: "personal", name: "Personal", projectKeys: [] }],
    selection: { spaceId: "personal", appliedKeys: ["space-empty:personal"] },
  });
  useUiStateStore.getState().setSidebarProjectScopeKeys(["space-empty:personal"]);
  using _reset = {
    [Symbol.dispose]: () => {
      useSidebarSpacesStore.setState({ ...DEFAULT_SIDEBAR_SPACES_STATE, narrowing: null });
      useUiStateStore.getState().setSidebarProjectScopeKeys([]);
    },
  };

  const draftId = DraftId.make("draft-space-thread");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId);
  const threadId = useComposerDraftStore.getState().getDraftSession(draftId)!.threadId;
  await using _app = await openApp(`/draft/${draftId}`);

  await expect.element(page.getByText("Lands in: Unspaced")).toBeVisible();
  await page.getByRole("button", { name: "Add this thread" }).click();
  await expect.element(page.getByText("Lands in: Personal")).toBeVisible();
  expect(useSidebarSpacesStore.getState().spaces[0]?.threadKeys).toEqual([
    `${ENVIRONMENT_ID}:${threadId}`,
  ]);

  await page.getByRole("button", { name: "Add to Space" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Personal" }).click();
  await expect.element(page.getByText("Lands in: Unspaced")).toBeVisible();
  expect(useSidebarSpacesStore.getState().spaces[0]?.threadKeys).toEqual([]);

  // New Space… makes nothing until it has a name of its own, then lists the thread and opens.
  await page.getByRole("menuitem", { name: "New Space…" }).click();
  const name = page.getByRole("textbox", { name: "Space name" });
  await expect.element(name).toHaveFocus();
  await name.fill("personal");
  await expect.element(page.getByText("There is already a Space named personal.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Create Space" })).toBeDisabled();
  expect(useSidebarSpacesStore.getState().spaces).toHaveLength(1);
  await name.fill("Garden");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Lands in: Garden")).toBeVisible();
  const { spaces, selection } = useSidebarSpacesStore.getState();
  expect(spaces[1]).toMatchObject({
    name: "Garden",
    threadKeys: [`${ENVIRONMENT_ID}:${threadId}`],
  });
  expect(selection?.spaceId).toBe(spaces[1]?.id);
});

it("a draft in a fixed Personal window filters and adds there while the main window holds Work", async () => {
  const initial = useSidebarSpacesStore.getState();
  const ui = useUiStateStore.getState();
  using _reset = {
    [Symbol.dispose]() {
      useSidebarSpacesStore.setState(initial);
      ui.setSidebarProjectScopeKeys(ui.sidebarProjectScopeKeys);
    },
  };
  const work = { id: "work", name: "Work", projectKeys: ["office"] };
  const personal = { id: "personal", name: "Personal", projectKeys: ["home"] };
  useSidebarSpacesStore.setState({
    spaces: [work, personal],
    selection: { spaceId: work.id, appliedKeys: work.projectKeys },
  });
  ui.setSidebarProjectScopeKeys(work.projectKeys);
  const active = scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID);
  const group = {
    projectKey: "notes",
    displayName: "Notes",
    memberProjectRefs: [active],
  } as Partial<SidebarProjectSnapshot> as SidebarProjectSnapshot;
  function Picker() {
    const scope = useHeldSpacePickerScope({
      open: true,
      activeProjectKey: "notes",
      pickableKeys: ["office", "home", "notes"],
    });
    return <span>{["office", "home", "notes"].filter(scope.includes).join(",")}</span>;
  }
  await using screen = await render(
    <SidebarHostContext
      value={{
        openTarget: null,
        readOpenThreadRef: () => null,
        open: vi.fn(),
        newThread: vi.fn(),
        fixedSpace: {
          name: personal.name,
          selection: { spaceId: personal.id, appliedKeys: personal.projectKeys },
          scopeKeys: personal.projectKeys,
        },
      }}
    >
      <Picker />
      <NewThreadLandsIn
        draftId={null}
        activeProjectRef={active}
        activeProjectGroup={group}
        pickableGroups={[group]}
      />
    </SidebarHostContext>,
  );
  await screen.getByRole("button", { name: /Add Notes to/ }).click();
  expect(useSidebarSpacesStore.getState().spaces.map((space) => space.projectKeys)).toEqual([
    ["office"],
    ["home", "notes"],
  ]);
  await expect.element(screen.getByText("home,notes")).toBeVisible();
});
