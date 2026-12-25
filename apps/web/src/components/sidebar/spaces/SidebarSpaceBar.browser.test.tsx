import "~/index.css";
import { createRef, useState, type ReactElement } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render, stubGlobal } from "../../../../test/render";
import { useUiStateStore } from "~/uiStateStore";
import { ConfirmDialogHost } from "../../ConfirmDialogHost";
import { HistorySwipeNavigation } from "../../HistorySwipeNavigation";
import { SidebarContent } from "../../ui/sidebar";
import { SidebarSpaceBar } from "./SidebarSpaceBar";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import { DEFAULT_SIDEBAR_SPACES_STATE } from "./sidebarSpaces.logic";

function Harness(props: { readonly children: (dotsSlot: HTMLElement | null) => ReactElement }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div data-app-sidebar="">
      {props.children(slot)}
      <div ref={setSlot} />
    </div>
  );
}

function setup() {
  const initial = useSidebarSpacesStore.getState();
  const ui = useUiStateStore.getState();
  ui.setSidebarProjectScopeKeys([]);
  useSidebarSpacesStore.setState({
    ...DEFAULT_SIDEBAR_SPACES_STATE,
    spaces: [
      { id: "work", name: "Work", projectKeys: ["one"], groupIds: ["group"] },
      { id: "notes", name: "Notes", projectKeys: ["two"] },
    ],
  });
  const ref = createRef<HTMLDivElement>();
  return {
    element: (
      <>
        <Harness>
          {(dotsSlot) => (
            <SidebarContent
              ref={ref}
              fixedHeader={
                <SidebarSpaceBar
                  inboxSpaceId={null}
                  inboxFilters={null}
                  scopeGroups={[]}
                  projectScopeKeys={[]}
                  onSetProjectScopeKeys={(keys) => ui.setSidebarProjectScopeKeys([...keys])}
                  gestureContainerRef={ref}
                  dotsSlot={dotsSlot}
                  needsInputThreads={[]}
                  filteredKeys={new Set()}
                  automationKeys={new Set()}
                  hiddenProjectCount={0}
                  hiddenThreadCount={0}
                  automationCount={0}
                  onSetGroupsCollapsed={() => {}}
                  onSetNestsFolded={null}
                />
              }
            >
              <span>Thread row</span>
            </SidebarContent>
          )}
        </Harness>
        <main>Chat pane</main>
        <HistorySwipeNavigation />
      </>
    ),
    [Symbol.dispose]() {
      useSidebarSpacesStore.setState(initial);
      ui.setSidebarProjectScopeKeys(ui.sidebarProjectScopeKeys);
    },
  };
}

it("opening a Space moves none of the dots", async () => {
  using state = setup();
  await using screen = await render(state.element);
  const dots = () =>
    [...screen.container.querySelectorAll<HTMLElement>('[aria-label="Spaces"] button')].map(
      (dot) => {
        const { left, width } = dot.getBoundingClientRect();
        return left + width / 2;
      },
    );
  const before = dots();
  expect(before.length).toBeGreaterThan(2);
  for (const name of ["Work", "Notes"]) {
    await userEvent.click(screen.getByRole("button", { name, exact: true }));
    await expect
      .element(screen.getByRole("button", { name, exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    expect(dots()).toEqual(before);
  }
});

it("routes header and list swipes to Spaces, leaving chat and disabled swipes to history", async () => {
  using state = setup();
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  using _back = vi.spyOn(window.navigation, "canGoBack", "get").mockReturnValue(true);
  using _forward = vi.spyOn(window.navigation, "canGoForward", "get").mockReturnValue(true);
  using back = vi.spyOn(window.history, "back").mockImplementation(() => {});
  using forward = vi.spyOn(window.history, "forward").mockImplementation(() => {});
  const ends = new Set<() => void>();
  using _bridge = stubGlobal("desktopBridge", {
    getWindowZoomFactor: () => 1,
    onTrackpadScrollBegin: () => () => {},
    onTrackpadScrollEnd: (end: () => void) => {
      ends.add(end);
      return () => ends.delete(end);
    },
  });
  await using screen = await render(state.element);
  const swipe = async (target: Element, deltaX: number) =>
    act(() => {
      for (const x of [deltaX, deltaX, 0])
        target.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaX: x }));
      for (const end of ends) end();
    });
  const row = screen.getByText("Thread row").element();
  await swipe(screen.getByRole("button", { name: "All", exact: true }).element(), 170);
  await expect
    .element(screen.getByRole("button", { name: "Work", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await swipe(row, 170);
  await expect
    .element(screen.getByRole("button", { name: "Notes", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  // The Automations Space comes last (custom, tkstang/sidebar-attention).
  await swipe(row, 170);
  await expect
    .element(screen.getByRole("button", { name: "Automations", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await swipe(row, 170);
  expect(forward).not.toHaveBeenCalled();
  await swipe(row, -170);
  await expect
    .element(screen.getByRole("button", { name: "Notes", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  expect(back).not.toHaveBeenCalled();
  await swipe(screen.getByText("Chat pane").element(), -170);
  expect(back).toHaveBeenCalledTimes(1);
  await act(() => useSidebarSpacesStore.getState().setSwipeEnabled(false));
  await swipe(row, -170);
  expect(back).toHaveBeenCalledTimes(2);
});

it("renames the right-clicked dot's Space without opening it or losing membership", async () => {
  using state = setup();
  await using screen = await render(state.element);
  await screen.getByRole("button", { name: "Work", exact: true }).click({ button: "right" });
  const name = page.getByRole("textbox", { name: "Space name" });
  await expect.element(name).toHaveValue("Work");
  await name.fill("  Client  ");
  await userEvent.keyboard("{Enter}");
  await expect
    .element(screen.getByRole("button", { name: "Client", exact: true }))
    .toHaveAttribute("aria-pressed", "false");
  expect(useSidebarSpacesStore.getState().spaces[0]).toEqual({
    id: "work",
    name: "Client",
    projectKeys: ["one"],
    groupIds: ["group"],
  });
  expect(useSidebarSpacesStore.getState().selection).toBeNull();
});

it("marks a narrowed Space and re-picking its dot lists the whole Space again", async () => {
  using state = setup();
  await using screen = await render(state.element);
  const work = screen.getByRole("button", { name: "Work", exact: true });
  await work.click();
  await act(() =>
    useSidebarSpacesStore
      .getState()
      .setNarrowing({ spaceId: "work", projectKeys: ["one"], groupIds: [] }),
  );
  await expect
    .element(screen.getByRole("button", { name: "Spaces, Work, narrowed" }))
    .toBeVisible();
  await work.click();
  expect(useSidebarSpacesStore.getState().narrowing).toBeNull();
  await expect
    .element(screen.getByRole("button", { name: "Spaces, Work", exact: true }))
    .toBeVisible();
});

it("keeps a dot's options usable after they move the dot, and Undo after a later take", async () => {
  using state = setup();
  await using screen = await render(state.element);
  const store = useSidebarSpacesStore.getState();
  let id = "";
  await act(() => {
    id = store.addSpace("Launch", [], ["group"], true)!;
    store.setKeepDot(id, true);
  });
  await screen.getByRole("button", { name: "Launch", exact: true }).click({ button: "right" });
  await page.getByRole("button", { name: "Make permanent" }).click();
  // Fails if the popup went transparent with the dot it opened from.
  await page.getByRole("button", { name: "Pink" }).click();
  const find = () => useSidebarSpacesStore.getState().spaces.find((space) => space.id === id)!;
  expect(find()).toMatchObject({ color: "#e0569b", groupIds: ["group"] });
  await act(() => {
    const later = store.addSpace("Later", [], [], false)!;
    store.takeGroups(later, [{ groupId: "group", projectRefs: [] }]);
    store.setTemporary(id, true);
  });
  expect(find()).toMatchObject({ temporary: true, groupIds: ["group"] });
});

it("reorders dots by dragging within their kind, without opening the Space", async () => {
  using state = setup();
  await using screen = await render(state.element);
  await act(() => useSidebarSpacesStore.getState().addSpace("Look", [], ["group"], true));
  await act(() => useSidebarSpacesStore.getState().setDotSettings({ temporaryDots: "always" }));
  const names = () => useSidebarSpacesStore.getState().spaces.map((space) => space.name);
  const dot = (name: string) => screen.getByRole("button", { name, exact: true }).element();
  const x = (name: string) => {
    const { left, width } = dot(name).getBoundingClientRect();
    return left + width / 2;
  };
  const clientY = dot("Work").getBoundingClientRect().top + 5;
  const fire = (type: string, target: EventTarget, clientX: number) =>
    act(() => {
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX, clientY }),
      );
    });
  const work = dot("Work");
  await fire("pointerdown", work, x("Work"));
  await fire("pointermove", window, x("Notes") + 12);
  expect(names()).toEqual(["Notes", "Work", "Look"]);
  // A permanent Space stops before the temporary ones, and Escape puts it back.
  await fire("pointermove", window, x("Look") + 40);
  expect(names()).toEqual(["Notes", "Work", "Look"]);
  await userEvent.keyboard("{Escape}");
  expect(names()).toEqual(["Work", "Notes", "Look"]);

  await fire("pointerdown", work, x("Work"));
  await fire("pointermove", window, x("Notes") + 12);
  await fire("pointerup", window, x("Notes") + 12);
  await act(() => {
    work.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  });
  expect(names()).toEqual(["Notes", "Work", "Look"]);
  expect(useSidebarSpacesStore.getState().selection).toBeNull();
});

it("names a new Space from the + menu, whose options keep the focus", async () => {
  using state = setup();
  await using screen = await render(state.element);
  await screen.getByRole("button", { name: "New Space", exact: true }).click();
  await page.getByRole("menuitem", { name: "New temporary Space…" }).click();
  const name = page.getByRole("textbox", { name: "Space name" });
  await expect.element(name).toHaveFocus();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await expect.element(name).toHaveFocus();
  // Typing replaces the selected name.
  await userEvent.keyboard("Launch{Enter}");
  await expect
    .element(screen.getByRole("button", { name: "Launch", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  expect(useSidebarSpacesStore.getState().spaces.at(-1)).toMatchObject({
    name: "Launch",
    temporary: true,
  });
});

it("removes a Space from its options only after confirming", async () => {
  using state = setup();
  await using screen = await render(
    <>
      {state.element}
      <ConfirmDialogHost />
    </>,
  );
  await screen.getByRole("button", { name: "Work", exact: true }).click();
  const deleteWork = async () => {
    await screen.getByRole("button", { name: "Spaces, Work", exact: true }).click();
    await page.getByRole("button", { name: "Work options" }).click();
    await page.getByRole("button", { name: "Remove Space…" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog.getByText("Delete Work?", { exact: true })).toBeVisible();
    await expect
      .element(
        dialog.getByText(
          "Its projects, thread groups and threads stay; only the Space is removed.",
          { exact: true },
        ),
      )
      .toBeVisible();
    return dialog;
  };
  await (await deleteWork()).getByRole("button", { name: "Cancel" }).click();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  expect(useSidebarSpacesStore.getState().spaces.map((space) => space.id)).toEqual([
    "work",
    "notes",
  ]);
  await (await deleteWork()).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect
    .poll(() => useSidebarSpacesStore.getState().spaces.map((space) => space.id))
    .toEqual(["notes"]);
  expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([]);
});

// Custom (tkstang/space-window): a Space window needs the desktop app, as thread pop-outs do. The
// desktop case needs Electron (vi.mock is banned here), so it is checked by hand.
it("offers no Space window outside the desktop app", async () => {
  using state = setup();
  await using screen = await render(state.element);
  await screen.getByRole("button", { name: "Work", exact: true }).click({ button: "right" });
  await expect.element(page.getByRole("button", { name: "Remove Space…" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Open in new window" }))
    .not.toBeInTheDocument();
});
