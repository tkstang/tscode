// Custom (tkstang/voice). See fork/features/voice.md.
import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { voiceMode } from "./voiceModeController";
import { VoiceModePanel } from "./VoiceModePanel";

// A waiting message sends itself in about two seconds, so the panel's Undo must take the first
// click. Chat file links open in a dialog since 6683, and a dialog used to cover the panel.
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
  voiceMode.toggle();
  const close = page.getByRole("button", { name: "Close voice panel", includeHidden: true });
  await expect.element(page.getByText("notes.md")).toBeVisible();
  await close.click({ timeout: 2000 });
  await expect.element(close).not.toBeInTheDocument();
  expect(onOpenChange).not.toHaveBeenCalled();
});
