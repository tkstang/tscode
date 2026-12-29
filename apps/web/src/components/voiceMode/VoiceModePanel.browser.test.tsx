// Custom (tkstang/voice). See fork/features/voice.md.
import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { fakeTimers, render } from "../../../test/render";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { voiceMode } from "./voiceModeController";
import { fakeCall } from "./voiceOnly.fixture";
import { writeVoiceModeSettings } from "./voiceModeSettings";
import { VoiceModeShortcut } from "./VoiceModeShortcut";
import { VoiceModePanel } from "./VoiceModePanel";

// The controller selects the platform when it loads.
vi.hoisted(() => {
  Object.defineProperties(navigator, {
    platform: { configurable: true, value: "MacIntel" },
    maxTouchPoints: { configurable: true, value: 0 },
  });
});

// The microphone stays open behind a dialog, so the panel must take the first click. Chat file links
// open in a dialog since 6683, and a dialog used to cover the panel.
it("takes a click while a dialog is open, leaving the dialog open", async () => {
  const onOpenChange = vi.fn();
  await using _screen = await render(
    <>
      <VoiceModePanel />
      <Dialog open onOpenChange={onOpenChange}>
        <DialogPopup>
          <DialogTitle>notes.md</DialogTitle>
        </DialogPopup>
      </Dialog>
    </>,
  );
  // Voice isn't set up here, so starting it only opens the panel with a notice.
  using _denied = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("", "NotAllowedError"));
  voiceMode.toggle();
  const close = page.getByRole("button", { name: "Close voice panel", includeHidden: true });
  await expect.element(page.getByText("notes.md")).toBeVisible();
  await close.click({ timeout: 2000 });
  await expect.element(close).not.toBeInTheDocument();
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("keeps End and the mode switch reachable when voice only is collapsed", async () => {
  await using _screen = await render(<VoiceModePanel />);
  const fake = fakeCall();
  using _mic = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockImplementation(fake.microphone);
  writeVoiceModeSettings({ endpoint: "https://example.invalid", token: "test" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    voiceMode.tap();
    voiceMode.tap();
    await vi.waitFor(() => expect(fake.peer.setRemoteDescription).toHaveBeenCalled());
    fake.emit({ type: "session.started" });
    await expect.element(page.getByText("Voice only", { exact: true })).toBeVisible();
    fake.emit({
      type: "turn.done",
      turn: { role: "user", id: "u", transcript: "Can this call send anything?" },
    });
    await expect.element(page.getByText("Can this call send anything?")).toBeVisible();
    await button("Mute").click();
    expect(fake.track.enabled).toBe(false);
    await button("Collapse voice panel").click();
    await expect.element(button("Switch to full voice")).toBeVisible();
    await expect.element(button("Copy transcript")).toBeVisible();
    await button("End").click();
    expect(fake.track.stop).toHaveBeenCalledOnce();
    await expect.element(button("Start again")).toBeVisible();
    await button("Start again").click();
    await vi.waitFor(() => expect(fake.peer.setRemoteDescription).toHaveBeenCalledTimes(2));
    fake.emit({ type: "session.started" });
    _mic.mockRejectedValue(new DOMException("", "NotAllowedError"));
    await button("Switch to full voice").click();
    await expect.element(page.getByText("Full voice", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Microphone access is off")).toBeVisible();
  } finally {
    voiceMode.stop();
    voiceMode.dismiss();
    writeVoiceModeSettings({ endpoint: "", token: "" });
    vi.unstubAllGlobals();
  }
});

it.each(["Escape", "pagehide"])("cancels a pending voice tap on %s", async (event) => {
  await using _screen = await render(<VoiceModeShortcut />);
  using _timers = fakeTimers();
  using mic = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("", "NotAllowedError"));
  voiceMode.tap();
  if (event === "Escape")
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
  else window.dispatchEvent(new Event("pagehide"));
  await vi.advanceTimersByTimeAsync(301);
  expect(voiceMode.running()).toBe(false);
  expect(voiceMode.view().open).toBe(false);
  expect(mic).not.toHaveBeenCalled();
});
