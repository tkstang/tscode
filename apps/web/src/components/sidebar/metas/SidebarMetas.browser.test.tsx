import "~/index.css";
import { NodeId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { saveSettings } from "../../metas/reader";
import { returnToThreads } from "../sidebarViewStore";
import { useSidebarSpacesStore } from "../spaces/sidebarSpacesStore";
import { setMetasView } from "./metasViewStore";

// The socket and the Metas reader are the only fake layers.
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

const READER = "https://metas.invalid";
const at = "2026-03-17T19:12:28.000Z";
const session = (role: string, thread: string) => ({
  role,
  since: at,
  threadLink: `t3-thread://v2/${ENVIRONMENT_ID}/${thread}`,
});
const meta = (
  id: string,
  kind: string,
  lead: string | null,
  parents: string[] = [],
  helper?: string,
) => ({
  id,
  alias: id,
  name: `${id} Meta`,
  description: "",
  kind,
  revision: 1,
  lastActivityAt: at,
  closed: null,
  sessions: [
    ...(lead ? [session("lead", lead)] : []),
    ...(helper ? [session("contributor", helper)] : []),
  ],
  parents,
  children: [],
});

/** A reader that answers with these, and the view as it was once the test ends. */
function readsMetas(metas: ReadonlyArray<ReturnType<typeof meta>>) {
  const environmentFetch = window.fetch;
  const fetch = vi
    .spyOn(window, "fetch")
    .mockImplementation((request, init) =>
      String(request instanceof Request ? request.url : request).startsWith(READER)
        ? Promise.resolve(Response.json({ generatedAt: at, metas }))
        : environmentFetch(request, init),
    );
  saveSettings(READER, "metas_reader_test");
  return {
    [Symbol.dispose]() {
      fetch.mockRestore();
      returnToThreads();
      saveSettings("");
      setMetasView({
        arrangement: "metas",
        showStarted: true,
        unfolded: {},
        kindLabel: "icon",
        kindPlace: "after",
        kindStyle: "()",
      });
    },
  };
}

it("lists only the threads of Metas, as a tree or in their groups, in the held Space", async () => {
  localStorage.clear();
  const group = { id: "crew", name: "Crew" };
  const lead = { ...threadWithHistory("lead", 1), group };
  const started = {
    ...threadWithHistory("mcp:started", 1),
    launchedByAgent: true as const,
    group,
  };
  const other = { ...threadWithHistory("other", 1), group };
  const oven = {
    ...threadWithHistory("oven", 1),
    runtimeRequests: [
      {
        id: RuntimeRequestId.make("asks"),
        nodeId: NodeId.make("asks"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input" as const,
        status: "pending" as const,
        responseCapability: { type: "message" as const },
        createdAt: DateTime.makeUnsafe(at),
        resolvedAt: null,
      },
    ],
  };
  using _environment = installFakeEnvironment([lead, started, other, oven], {
    settings: { threadGroupsEnabled: true },
  });
  using _records = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.succeed({
      thread: { launchedFrom: { threadId: lead.id } },
      runs: [],
      messages: [],
      turnItems: [],
    }),
  );
  using _reader = readsMetas([
    meta("Bakery", "area", "lead"),
    meta("Oven", "project", "oven", ["Bakery"]),
    meta("Idea", "mission", null, ["Oven"]),
  ]);
  const spaces = useSidebarSpacesStore.getState();
  using _cleanup = {
    [Symbol.dispose]() {
      useSidebarSpacesStore.setState(spaces);
    },
  };
  useSidebarSpacesStore.setState({
    spaces: [
      {
        id: "ovens",
        name: "Ovens",
        projectKeys: [],
        threadKeys: [`${ENVIRONMENT_ID}:${oven.id}`],
      },
    ],
  });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${other.id}`);
  const rows = () =>
    [...document.querySelectorAll("[data-app-sidebar] [data-sidebar-row]")].flatMap((row) => {
      const [environment, id] = row.getAttribute("data-sidebar-row")!.split(/:(.*)/);
      return environment === ENVIRONMENT_ID ? [id] : [];
    });

  // The footer says that one of them waits, before the view opens.
  await page.getByRole("button", { name: "Metas, 1 needs you" }).click();
  await expect.element(page.getByText("Idea Meta")).toBeVisible();
  await expect.element(page.getByText(started.title, { exact: true })).toBeVisible();
  expect(rows()).toEqual([lead.id, oven.id, started.id]);
  await expect.element(page.getByRole("button", { name: /^Oven Meta/ })).toBeVisible();

  const bakery = page.getByRole("button", { name: /under Bakery Meta/ });
  await userEvent.keyboard("{Shift>}");
  await bakery.click();
  await userEvent.keyboard("{/Shift}");
  await bakery.click();
  await expect.element(page.getByText("Oven Meta")).toBeVisible();
  await expect.element(page.getByText("Idea Meta")).not.toBeInTheDocument();
  await page.getByRole("button", { name: /under Oven Meta/ }).click();
  await expect.element(page.getByText("Idea Meta")).toBeVisible();

  await page.getByRole("button", { name: "1 started" }).click();
  await expect.element(page.getByText(started.title, { exact: true })).not.toBeInTheDocument();

  // The open thread belongs to no Meta, so it stays out here too.
  await page.getByRole("button", { name: "By group" }).click();
  await expect.element(page.getByRole("button", { name: /^Crew/ }).first()).toBeVisible();
  expect(rows()).toEqual([oven.id, lead.id]);

  await page.getByRole("button", { name: "Metas", exact: true }).click();
  await page.getByRole("button", { name: /^Ovens/ }).click();
  await expect.element(page.getByText("Idea Meta")).not.toBeInTheDocument();
  await expect.element(page.getByText("Bakery Meta")).toBeVisible();
  // Its parent stays for it, without the leading thread, which is in no Space.
  await expect.element(page.getByText("Hidden", { exact: true })).toBeVisible();
  expect(rows()).toEqual([oven.id]);
  // The open thread is outside the Space too, where the ordinary list would add its row.
  await page.getByRole("button", { name: "By group" }).click();
  await expect.element(page.getByRole("button", { name: /^Crew/ })).not.toBeInTheDocument();
  expect(rows()).toEqual([oven.id]);
  await page.getByRole("button", { name: "Back to threads from Metas" }).click();
  await expect.poll(rows).toEqual([oven.id, other.id]);
});

it("takes Metas for groups in the thread list, and keeps the threads' own groups out of it", async () => {
  localStorage.clear();
  const crew = { group: { id: "crew", name: "Crew" }, pinnedAt: DateTime.makeUnsafe(at) };
  const working = threadWithHistory("bakery", 1);
  const lead = {
    ...working,
    runs: working.runs.map((run) => ({ ...run, status: "running" as const, completedAt: null })),
  };
  const oven = { ...threadWithHistory("oven", 1), ...crew };
  const menu = threadWithHistory("menu", 1);
  const garden = threadWithHistory("garden", 1);
  // Garden's thread started it, but it leads a Meta of its own.
  const fair = { ...threadWithHistory("mcp:fair", 1), launchedByAgent: true as const };
  const [run, helper] = [threadWithHistory("run", 1), threadWithHistory("helper", 1)];
  using _environment = installFakeEnvironment([fair, garden, menu, oven, lead, run, helper], {
    settings: { threadGroupsEnabled: true },
  });
  using _records = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.succeed({
      thread: { launchedFrom: { threadId: garden.id } },
      runs: [],
      messages: [],
      turnItems: [],
    }),
  );
  using _reader = readsMetas([
    meta("Bakery", "area", "bakery"),
    meta("Oven", "project", "oven", ["Bakery"]),
    meta("Menu", "mission", "menu", ["Bakery"]),
    meta("Garden", "area", "garden"),
    meta("Fair", "project", fair.id),
    // Nobody leads the area, and two threads work on what is below it.
    meta("Runs", "area", null),
    meta("Run", "mission", run.id, ["Runs"], helper.id),
  ]);
  setMetasView({ arrangement: "by-meta" });
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${fair.id}`);
  await page.getByRole("button", { name: "Metas", exact: true }).click();

  // The leading thread works, so it is away in its section, and its Meta stays for the other two.
  const heading = page.getByRole("button", { name: /^Bakery Meta/ });
  await expect.element(heading).toBeVisible();
  await expect.element(page.getByRole("button", { name: /^Crew/ })).not.toBeInTheDocument();
  await expect.element(page.getByText("Areas")).toBeVisible();
  await expect.element(page.getByText("Projects")).toBeVisible();
  expect(document.querySelector("[data-app-sidebar]")!.textContent).toMatch(
    /Areas.*Runs Meta.*Run Meta.*Projects.*Thread mcp:fair.*Working/,
  );

  const areas = page.getByRole("button", { name: /^Areas / });
  await userEvent.keyboard("{Shift>}");
  await areas.click();
  await userEvent.keyboard("{/Shift}");
  await expect.element(heading).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: /^Runs Meta/ })).not.toBeInTheDocument();
  await expect.element(page.getByText("Projects")).toBeVisible();
  await areas.click();
  await expect.element(heading).toHaveAttribute("aria-expanded", "false");
  await heading.click({ button: "right" });
  // No Space may hold a stand-in group, and it has no name on the server to change.
  await expect.element(page.getByRole("menuitem", { name: /^Send message to/ })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: /Space/ })).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("menuitem", { name: "Edit group" }))
    .toHaveAttribute("aria-disabled", "true");
});

it("shows a leading thread's kind behind its name in the thread list, as an icon, a word or not at all", async () => {
  localStorage.clear();
  const titled = (id: string, title: string) => ({ ...threadWithHistory(id, 1), title });
  const long = "Oven: a new door, new shelves and a much longer list of parts (Project)";
  using _environment = installFakeEnvironment([
    titled("bakery", "Bakery (Area)"),
    titled("oven", long),
    titled("stall", "Stall (Mission)"),
    titled("plain", "Plain (Area)"),
  ]);
  using _reader = readsMetas([
    meta("Bakery", "area", "bakery"),
    // Its thread says another kind, and one only helps.
    meta("Stall", "portfolio", "stall"),
    meta("Oven", "project", "oven", [], "plain"),
  ]);
  await page.viewport(1400, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/plain`);
  const row = (id: string) =>
    document.querySelector<HTMLElement>(
      `[data-app-sidebar] [data-sidebar-row="${ENVIRONMENT_ID}:${id}"]`,
    )!;
  const kindOf = (id: string) => row(id).querySelector('[data-custom="meta-kind"]');
  await expect.poll(() => kindOf("bakery")?.getAttribute("aria-label")).toBe("Area");
  expect(row("bakery").textContent).not.toContain("(Area)");
  expect(row("stall").textContent).toContain("Stall (Mission)");
  expect(kindOf("stall")?.getAttribute("aria-label")).toBe("Portfolio");
  expect(row("plain").textContent).toContain("Plain (Area)");
  expect(kindOf("plain")).toBeNull();
  // A long name is cut short, its icon isn't.
  const edge = row("oven").getBoundingClientRect().right;
  expect(kindOf("oven")!.getBoundingClientRect().right).toBeLessThan(edge);
  expect(row("oven").textContent).not.toContain("(Project)");

  // Search results say it too, and a screen reader hears it.
  const search = page.getByRole("combobox", { name: /search/i }).first();
  await search.fill("bakery");
  const result = page.getByRole("option", { name: /^Bakery, Area/ });
  await expect.element(result).toBeVisible();
  expect(result.element().querySelector('[data-custom="meta-kind"]')).not.toBeNull();
  await search.fill("");
  await expect.poll(() => row("bakery")).not.toBeNull();

  setMetasView({ kindLabel: "word", kindStyle: "[]" });
  await expect.poll(() => row("bakery").textContent).toContain("Bakery [Area]");
  expect(row("stall").textContent).toContain("Stall (Mission) [Portfolio]");
  expect(row("plain").textContent).toContain("Plain (Area)");
  setMetasView({ kindPlace: "before", kindStyle: ":" });
  await expect.poll(() => row("bakery").textContent).toContain("Area: Bakery");
  setMetasView({ kindLabel: "none" });
  await expect.poll(() => row("bakery").textContent).toContain("Bakery (Area)");
  expect(document.querySelector('[data-custom="meta-kind"]')).toBeNull();

  // The hover card has the icon even so.
  await userEvent.hover(row("bakery"));
  await expect
    .poll(() => document.querySelector('[data-slot="tooltip-popup"] [aria-label="Area"]'))
    .not.toBeNull();
});
