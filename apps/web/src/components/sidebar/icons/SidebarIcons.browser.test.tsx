import type { CSSProperties } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../../test/render";
import { AppRouteModal } from "../../AppRouteModal";
import { SidebarIconsSection } from "../../settings/SidebarIconsSection";
import { Sidebar, SidebarFooter, SidebarMenu, SidebarProvider } from "../../ui/sidebar";
import { useSidebarViewStore } from "../sidebarViewStore";
import { SIDEBAR_ICON_IDS, type SidebarIconId } from "./sidebarIcons.logic";
import { SidebarIcon, SidebarIconRow } from "./SidebarIcons";

const open = vi.fn<(id: SidebarIconId) => void>();

/** The footer with every icon, beside its settings, from the default arrangement. */
async function renderFooter(width: string) {
  localStorage.clear();
  open.mockClear();
  useSidebarViewStore.setState({ view: "threads" });
  await page.viewport(1280, 900);
  return render(
    <SidebarProvider style={{ "--sidebar-width": width } as CSSProperties}>
      <Sidebar>
        <SidebarFooter className="@container">
          <SidebarMenu className="flex-row items-center">
            <SidebarIconRow>
              {SIDEBAR_ICON_IDS.map((id) => (
                <SidebarIcon
                  key={id}
                  id={id}
                  icon={<svg />}
                  name={id}
                  mark={id === "inbox" ? { count: 3 } : null}
                  onClick={() => open(id)}
                />
              ))}
            </SidebarIconRow>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <div className="ms-auto w-160">
        <SidebarIconsSection />
      </div>
    </SidebarProvider>,
  );
}
const barButtons = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("[data-sidebar=footer] button")].filter(
    (button) => button.getClientRects().length > 0,
  );

it("moves icons to More and back from Settings, and keeps their count and open view there", async () => {
  await using screen = await renderFooter("20rem");
  const more = screen.getByRole("button", { name: /^More/ });
  await expect.element(more).not.toBeInTheDocument();
  expect(barButtons(screen.container)).toHaveLength(SIDEBAR_ICON_IDS.length);

  await userEvent.click(screen.getByRole("button", { name: "Move Inbox to More" }));
  await expect.element(more).toHaveAccessibleName("More, inbox");
  await userEvent.click(more);
  await userEvent.click(page.getByRole("menuitemcheckbox", { name: "inbox", checked: false }));
  expect(open).toHaveBeenCalledExactlyOnceWith("inbox");

  useSidebarViewStore.setState({ view: "inbox" });
  await userEvent.click(more);
  const item = page.getByRole("menuitemcheckbox", { name: "inbox", checked: true });
  await expect.element(item).toHaveTextContent("inbox3");
  await userEvent.keyboard("{Escape}");

  await userEvent.click(screen.getByRole("button", { name: "Reset the sidebar icons" }));
  await expect.element(more).not.toBeInTheDocument();
  expect(barButtons(screen.container)).toHaveLength(SIDEBAR_ICON_IDS.length);
});

it("keeps every icon reachable at the narrowest sidebar once More is used", async () => {
  await using screen = await renderFooter("13rem");
  await userEvent.click(screen.getByRole("button", { name: "Move Wrapped 2026 to More" }));
  await userEvent.click(screen.getByRole("button", { name: /^More/ }));
  await expect.element(page.getByRole("menuitem", { name: "usage" })).toBeVisible();
  const inMore = page
    .getByRole("menuitem")
    .elements()
    .map((item) => item.textContent);
  expect(inMore).toEqual(["settings", "pullRequests", "issues", "usage", "wrapped"]);
  expect(barButtons(screen.container)).toHaveLength(8);
});

it("reorders with the arrow keys inside the Settings dialog, and across the line into More", async () => {
  localStorage.clear();
  await using _screen = await render(
    <AppRouteModal label="Settings">
      <SidebarIconsSection />
    </AppRouteModal>,
  );
  const handle = page.getByRole("button", { name: /^Reorder Usage/ });
  await expect.element(handle).toHaveAccessibleName("Reorder Usage, 11 of 12 in the bar");
  (handle.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await expect.element(handle).toHaveAccessibleName("Reorder Usage, 1 of 1 in More");
  await expect.element(handle).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(handle).toHaveAccessibleName("Reorder Usage, 12 of 12 in the bar");
});
