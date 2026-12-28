/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/side-panel): the panel's two buttons, beside the sidebar toggle on every page.
import { useRouter } from "@tanstack/react-router";
import { SlidersHorizontalIcon, SquarePenIcon } from "lucide-react";
import { useState } from "react";

import { composerDraftHasUserContent, useComposerDraftStore } from "../composerDraftStore";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { openPanelNewChat } from "./panelReopen";
import { PanelSettingsForm } from "./PanelSettingsForm";
import { readPanelSettings } from "./panelSettings";
import { usePanelSettingsDialog } from "./panelSettingsDialog";

export function PanelControls() {
  return (
    <div className="pointer-events-auto flex">
      <NewChatButton />
      <PanelSettingsButton />
    </div>
  );
}

function NewChatButton() {
  return (
    <SharedTooltipTrigger
      render={
        <Button size="icon-sm" variant="ghost" aria-label="New chat" onClick={openPanelNewChat}>
          <SquarePenIcon />
        </Button>
      }
      label="New chat"
      side="bottom"
    />
  );
}

function PanelSettingsButton() {
  const router = useRouter();
  const open = usePanelSettingsDialog((state) => state.open);
  const [before, setBefore] = useState("");
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setBefore(JSON.stringify(readPanelSettings()));
  }
  const close = () => {
    usePanelSettingsDialog.setState({ open: false });
    if (JSON.stringify(readPanelSettings()) === before) return;
    // An open chat without any text yet starts over, so what was just chosen applies to it.
    const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    if (target?.kind !== "draft") return;
    const draft = useComposerDraftStore.getState().getComposerDraft(target.draftId);
    if (!composerDraftHasUserContent(draft)) openPanelNewChat();
  };
  return (
    <>
      <SharedTooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Panel settings"
            onClick={() => usePanelSettingsDialog.setState({ open: true })}
          >
            <SlidersHorizontalIcon />
          </Button>
        }
        label="Panel settings"
        side="bottom"
      />
      <Dialog
        open={open}
        onOpenChange={(next) => (next ? usePanelSettingsDialog.setState({ open: true }) : close())}
      >
        <PanelSettingsForm />
      </Dialog>
    </>
  );
}
