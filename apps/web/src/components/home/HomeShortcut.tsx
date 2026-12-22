import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { resolveShortcutCommand } from "../../keybindings";
import { isEditableFocused } from "../../lib/editableFocus";
import { isPreviewFocused } from "../../lib/previewFocus";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { isInsideKeybindingCapture, registerCommands } from "../../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { overlayOwnsKeys } from "./homeKeys";
import { DEFAULT_HOME_SHORTCUT, isHomeShortcut, useHomeShortcut } from "./homePreferences";

/**
 * Opens Home. The default keys yield to any T3 keybinding on them; keys Thomas chose win over one.
 * Client-side because the official server validates keybinding commands against a contract enum.
 */
export function HomeShortcut() {
  const navigate = useNavigate();
  const keys = useHomeShortcut((state) => state.keys);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the Home shortcut scope with the dispatcher while mounted
  useEffect(() => {
    const chosen = keys !== DEFAULT_HOME_SHORTCUT;
    return registerCommands(
      {},
      {
        capture: chosen,
        when: (event) =>
          !event.repeat &&
          !isInsideKeybindingCapture(event.target) &&
          !isTerminalFocused() &&
          !isPreviewFocused() &&
          !overlayOwnsKeys(event),
        onKeyDown: (event) => {
          if (!isHomeShortcut(event, keys, navigator.platform)) return false;
          const bound = chosen
            ? null
            : resolveShortcutCommand(event, appAtomRegistry.get(primaryServerKeybindingsAtom), {
                readContext: () => ({
                  terminalFocus: false,
                  previewFocus: false,
                  editableFocus: isEditableFocused(event.target),
                  modelPickerOpen: isModelPickerOpen(),
                }),
              });
          if (bound !== null) return false;
          event.preventDefault();
          event.stopPropagation();
          void navigate({ to: "/home" });
        },
      },
    );
  }, [navigate, keys]);
  return null;
}
