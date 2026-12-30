import { RegistryProvider } from "@effect/atom-react";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { CALM_HOST_PRESSURE } from "@t3tools/contracts/resourceTelemetry";
import { getMessages } from "gt-react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render, stubGlobal } from "../../../test/render";
import { useThreadUndoNotice } from "../../hooks/showThreadUndoNotice";
import { environmentHostPressureAtom, environmentPresentations } from "../../state/presentation";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { Sidebar, SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";
import { inboxIcon } from "./inbox/SidebarInbox";
import { MetasIcon } from "../metas/MetasIcon";
import { attentionIcon } from "./attentionIcon";
import { HatIcon } from "./captains/CaptainsHat";
import { SuperpinIcon } from "./superpin/SuperpinsView";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import type { UpdateEverythingRow } from "./updateEverything.logic";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    version: 0,
    isElectron: true,
    update: null as DesktopUpdateState | null,
    hasUpdates: false,
    rows: [] as ReadonlyArray<UpdateEverythingRow>,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      mocks.version += 1;
      for (const listener of listeners) listener();
    },
  };
});
vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));
vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  get isElectron() {
    return mocks.isElectron;
  },
}));
vi.mock("../../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/environments")>()),
  usePullRequestsSupported: () => true,
  useIssuesSupported: () => true,
}));
vi.mock("./useUpdateEverything", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useUpdateEverything: () => {
      useSyncExternalStore(mocks.subscribe, () => mocks.version);
      return {
        hasUpdates: mocks.hasUpdates,
        summary: "Update everything",
        version: null,
        providerCount: 0,
        rows: mocks.rows,
        machines: [],
        restarts: [],
      };
    },
  };
});

function nightlyUpdate(releaseNotes: DesktopUpdateState["releaseNotes"]): DesktopUpdateState {
  return {
    enabled: true,
    status: "available",
    channel: "nightly",
    currentVersion: "0.0.50-nightly.1",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: "0.0.50-nightly.2",
    downloadedVersion: null,
    releaseNotes,
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
}

function setup(
  update: DesktopUpdateState | null,
  {
    isElectron = true,
    hasUpdates = false,
    rows = [],
  }: {
    isElectron?: boolean;
    hasUpdates?: boolean;
    rows?: ReadonlyArray<UpdateEverythingRow>;
  } = {},
) {
  mocks.isElectron = isElectron;
  mocks.update = update;
  mocks.hasUpdates = hasUpdates;
  mocks.rows = rows;
}

describe("SidebarUpdatePill update everything", () => {
  it("checks this app too when it has no update on offer", async () => {
    const upToDate: DesktopUpdateState = {
      ...nightlyUpdate([]),
      status: "up-to-date",
      availableVersion: null,
    };
    const checkForUpdate = vi.fn(async () => ({ checked: true, state: upToDate }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(upToDate, { hasUpdates: true });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledOnce();
  });

  it("avoids an empty 0-machine table and disables Update when only skipped machines remain", async () => {
    setup(null, {
      hasUpdates: true,
      rows: [
        {
          environmentId: null,
          label: "Remote box",
          app: null,
          skipped: "not connected",
          providers: [],
        },
      ],
    });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect.element(page.getByText("Nothing to update")).toBeVisible();
    await expect.element(page.getByText("1 skipped")).toBeVisible();
    await expect.element(page.getByText("Update 0 machines?")).not.toBeInTheDocument();
    await expect.element(page.getByRole("table")).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Update", exact: true })).toBeDisabled();
  });

  it("still surfaces the update button for remote or provider updates when desktop updates are disabled", async () => {
    const disabled: DesktopUpdateState = {
      ...nightlyUpdate([]),
      enabled: false,
      status: "disabled",
      availableVersion: null,
      message: "Automatic updates on Linux require the AppImage or the .deb package.",
    };
    const checkForUpdate = vi.fn(async () => ({ checked: false, state: disabled }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(disabled, { isElectron: true, hasUpdates: true });
    await using screen = await render(<SidebarUpdatePill />);

    const button = screen.getByRole("button", { name: "Update everything" });
    await expect.element(button).toBeVisible();
    await userEvent.click(button);

    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});

describe("SidebarUpdatePill install", () => {
  it("moves the release notes into the install dialog when a screen reader opens it", async () => {
    using _bridge = stubGlobal("desktopBridge", { getLocalEnvironmentBootstraps: () => [] });
    setup({
      ...nightlyUpdate([
        { version: "0.0.50-nightly.2", items: ["Faster sidebar scrolling."], totalItems: 1 },
      ]),
      status: "downloaded",
      downloadedVersion: "0.0.50-nightly.2",
    });
    await using screen = await render(
      <>
        <SidebarUpdatePill />
        <ConfirmDialogHost />
      </>,
    );
    // Already loaded in the running app, where the dialog takes focus right after the press.
    await getMessages();
    await userEvent.tab();
    await expect.element(page.getByText("Faster sidebar scrolling.")).toBeVisible();

    // Screen readers turn Enter into a whole pointer press. Base UI ignores focus moves until its
    // 0 ms pointerdown timer fires, and in the app the dialog takes focus before that.
    const setTimeout = window.setTimeout;
    using _timers = vi
      .spyOn(window, "setTimeout")
      .mockImplementation(((run: () => void, ms?: number) =>
        setTimeout(run, ms || 250)) as typeof window.setTimeout);
    const button = screen.getByRole("button", { name: /restart and install/ }).element();
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 }));
    button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, detail: 1 }));
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));

    await expect.element(page.getByRole("button", { name: "Confirm" })).toHaveFocus();
    const notes = page.getByText("Faster sidebar scrolling.");
    await expect
      .element(
        page
          .getByRole("region", { name: "Update release notes" })
          .getByText("Faster sidebar scrolling."),
      )
      .toBeVisible();
    await expect.element(notes).toHaveLength(1);
  });
});

// custom: all the footer controls share one row, even during Undo (tkstang/superpin)
describe("SidebarChromeFooter", () => {
  it.each([
    ["no updates", null, false, 0],
    ["one update button", "up-to-date", false, 1],
    ["both update buttons", "manual", false, 2],
    ["host pressure and both updates", "manual", true, 3],
  ] as const)("keeps every button usable with %s", async (_, status, pressure, extras) => {
    await page.viewport(1280, 800);
    setup(status && { ...nightlyUpdate([]), status }, { hasUpdates: status !== null });
    using _reset = { [Symbol.dispose]: () => useThreadUndoNotice.setState({ notice: null }) };
    const sidebar = (
      <SidebarProvider>
        <Sidebar>
          <SidebarChromeFooter
            isElectron
            inboxButton={inboxIcon({ count: 12, onToggle: () => {} })}
            captainsHat={attentionIcon({
              id: "captains",
              name: "Captains",
              icon: <HatIcon />,
              needInput: 1,
              needApproval: 0,
              onToggle: () => {},
            })}
            // custom: the filled pin also fits beside both updates (tkstang/superpin)
            superpinsButton={attentionIcon({
              id: "superpins",
              name: "Superpins",
              icon: <SuperpinIcon />,
              needInput: 1,
              needApproval: 0,
              onToggle: () => {},
            })}
            metasButton={attentionIcon({
              id: "metas",
              name: "Metas",
              icon: <MetasIcon />,
              needInput: 1,
              needApproval: 0,
              onToggle: () => {},
            })}
          />
        </Sidebar>
      </SidebarProvider>
    );
    const lab = <T,>(value: T) => new Map([["lab", value]]);
    const entry = { target: { label: "Lab", _tag: "RelayConnectionTarget" } };
    const warning = [
      [environmentPresentations.serverConfigsAtom, lab({ environment: entry.target })],
      [
        environmentPresentations.presentationsAtom,
        lab({ entry, connection: { phase: "connected" } }),
      ],
      [environmentHostPressureAtom, lab({ ...CALM_HOST_PRESSURE, memory: "severe" })],
    ] as const;
    await using screen = await render(
      <RegistryProvider initialValues={pressure ? warning : []}>{sidebar}</RegistryProvider>,
    );
    if (status) {
      await expect.element(screen.getByRole("button", { name: "Update everything" })).toBeVisible();
    }
    if (pressure) {
      await expect
        .element(screen.getByRole("button", { name: "Lab is low on memory" }))
        .toBeVisible();
    }
    const footer = screen.container.querySelector<HTMLElement>('[data-sidebar="footer"]')!;
    const wrapper = footer.closest<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
    const checkButtons = (undo: boolean) => {
      for (const width of [208, 256, 310, 400, 436]) {
        wrapper.style.setProperty("--sidebar-width", `${width}px`);
        // Usage and Wrapped are intentionally hidden at 208px. Zero-width controls still have a box.
        const buttons = [...footer.querySelectorAll("button")].filter(
          (button) => button.getClientRects().length,
        );
        const boxes = buttons.map((button) => button.getBoundingClientRect());
        const bounds = footer.getBoundingClientRect();
        // custom: the timer joins the row at both widths (tkstang/automations-page)
        expect(buttons).toHaveLength((width === 208 ? 10 : 12) + extras + Number(undo));
        expect(Math.min(...boxes.map((box) => box.width))).toBeGreaterThanOrEqual(14);
        expect(boxes[0]!.left).toBeGreaterThanOrEqual(bounds.left);
        expect(boxes.slice(1).every((box, i) => box.left >= boxes[i]!.right - 0.5)).toBe(true);
        expect(boxes.at(-1)!.right).toBeLessThanOrEqual(bounds.right);
        for (const update of footer.querySelectorAll("[data-sidebar-update] > button")) {
          const box = update.getBoundingClientRect();
          // At the narrowest, a 14px button still holds an 18px icon with its border.
          expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(4);
        }
        if (undo) {
          expect(
            screen.getByRole("button", { name: /undo/i }).element().getBoundingClientRect().width,
          ).toBeGreaterThanOrEqual(24);
        }
      }
    };
    checkButtons(false);
    await act(() =>
      useThreadUndoNotice.setState({
        notice: { action: "Unpinned", count: 1, unconfirmed: false, undo: async () => {} },
      }),
    );
    checkButtons(true);
  });
});
