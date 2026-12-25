// Custom (tkstang/new-beside): a shortcut that opens a new thread beside the one on screen, in its
// project and group. See fork/features/new-beside.md.
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect } from "react";
import { create } from "zustand";

import { overlayOwnsKeys } from "../components/home/homeKeys";
import { isHomeShortcut, parseHomeShortcut } from "../components/home/homePreferences";
import { toastManager } from "../components/ui/toast";
import { useComposerDraftStore } from "../composerDraftStore";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useStableCallback } from "../hooks/useStableCallback";
import { resolveShortcutCommand } from "../keybindings";
import { isEditableFocused } from "../lib/editableFocus";
import { isPreviewFocused } from "../lib/previewFocus";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { isInsideKeybindingCapture, registerCommands } from "../shortcuts/dispatcher";
import { readThreadShell } from "../state/entities";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentThreadDetails } from "../state/threads";
import { SPLIT_COPY } from "./copy";
import { openNextDraftBeside } from "./draftPane";
import { findSplitForThread } from "./splitPanes.logic";
import { useSplitPanesStore } from "./splitPanesStore";
import { leaf, type PaneNode, type Placement } from "./splitTree";

const STORAGE_KEY = "tkstang:new-beside:shortcut";
export const DEFAULT_NEW_BESIDE_SHORTCUT = "mod+ctrl+n";

function read(): string {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value !== null && parseHomeShortcut(value)) return value;
  } catch {}
  return DEFAULT_NEW_BESIDE_SHORTCUT;
}

export const useNewBesideShortcut = create<{ readonly keys: string }>(() => ({ keys: read() }));

export function setNewBesideShortcut(keys: string) {
  try {
    if (keys === DEFAULT_NEW_BESIDE_SHORTCUT) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, keys);
  } catch {}
  useNewBesideShortcut.setState({ keys });
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) useNewBesideShortcut.setState({ keys: read() });
  });
}

/** `roomBeside` finds a place for one more pane beside `anchor`, or null. */
export function NewBesideShortcut(props: {
  /** The thread on screen. Null on a page without one. */
  readonly anchor: ScopedThreadRef | null;
  readonly wide: boolean;
  readonly roomBeside: (
    root: PaneNode,
    anchor: ScopedThreadRef,
    added: ScopedThreadRef,
  ) => Placement | null;
}) {
  const { anchor, wide, roomBeside } = props;
  const keys = useNewBesideShortcut((state) => state.keys);
  const newThread = useNewThreadHandler();
  const open = useStableCallback(async () => {
    if (anchor === null) return;
    const shell = readThreadShell(anchor);
    // The project's one open draft is already on screen, so there is no other to put beside it.
    if (shell === null && useComposerDraftStore.getState().getDraftThreadByRef(anchor)) {
      toastManager.add({ type: "info", title: SPLIT_COPY.sendFirst });
      return;
    }
    // One outside the sidebar's list, such as an older settled thread, has only its own detail.
    const thread =
      shell ??
      appAtomRegistry.get(environmentThreadDetails.threadOutlineAtom(anchor))?.projection.thread;
    if (thread == null) return;
    const { projectId } = thread;
    const group = thread.group ?? undefined;
    let callOff = () => {};
    if (wide) {
      const root = findSplitForThread(useSplitPanesStore.getState(), anchor)?.root ?? leaf(anchor);
      const added = { ...anchor, threadId: "new-beside" as ThreadId };
      const placement = roomBeside(root, anchor, added);
      if (placement === null) {
        toastManager.add({ type: "warning", title: SPLIT_COPY.noRoom });
        return;
      }
      callOff = openNextDraftBeside({
        anchor,
        side: placement.side,
        projectId,
        groupId: group?.id,
      });
    }
    await newThread(
      scopeProjectRef(anchor.environmentId, projectId),
      group ? { group } : {},
    ).finally(callOff);
  });
  const active = anchor !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the shortcut with the dispatcher while a thread is on screen
  useEffect(() => {
    if (!active) return;
    const chosen = keys !== DEFAULT_NEW_BESIDE_SHORTCUT;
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
          // As Home's: the default yields to a T3 keybinding on its keys, chosen keys win.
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
          void open();
        },
      },
    );
  }, [active, keys, open]);
  return null;
}
