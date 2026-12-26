import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isPreviewFocused } from "../../lib/previewFocus";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { isInsideKeybindingCapture } from "../../shortcuts/dispatcher";

// Dialogs, menus, listboxes, the command palette and route modals (Settings, Usage) keep their keys.
const KEY_OWNER_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], [role="menu"], [role="listbox"], [data-command-palette]';
const OPEN_MODAL_SELECTOR = '[aria-modal="true"], dialog[open], [data-app-modal]';

export function overlayOwnsKeys(event: KeyboardEvent): boolean {
  if (event.target instanceof Element && event.target.closest(KEY_OWNER_SELECTOR)) return true;
  // The palette's code loads on its first opening, so it can be open with nothing on screen yet.
  return isCommandPaletteOpen() || document.querySelector(OPEN_MODAL_SELECTOR) !== null;
}

/** Home's own keys yield to the terminal, a preview, a keybinding capture and any overlay. */
export function homeKeysAllowed(event: KeyboardEvent): boolean {
  return (
    !isInsideKeybindingCapture(event.target) &&
    !isTerminalFocused() &&
    !isPreviewFocused() &&
    !overlayOwnsKeys(event)
  );
}
