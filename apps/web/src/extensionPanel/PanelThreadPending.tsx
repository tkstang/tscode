/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/side-panel): in place of the blank page T3 shows while a thread can't load.
import { deadlineAfter } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { useDeadlinePassed } from "../hooks/useDeadline";
import { PanelNotice } from "./PanelNotice";
import { openPanelNewChat } from "./panelReopen";
import { usePanelServers } from "./panelServers";

const SHOW_AFTER_MS = 800;

export function PanelThreadPending(props: { readonly environmentId: EnvironmentId }) {
  const server = usePanelServers().find(
    (candidate) => candidate.environmentId === props.environmentId,
  );
  const [deadline] = useState(() => deadlineAfter(SHOW_AFTER_MS));
  // Most threads load sooner, and a notice that flashes by only distracts.
  if (!useDeadlinePassed(deadline)) return null;
  const name = server?.name ?? "The computer";
  const offline = server?.state === "disconnected";
  return (
    <PanelNotice
      title={offline ? `${name} isn't connected` : "Opening your last chat"}
      description={
        offline
          ? "This chat is there. It opens by itself once the computer is back."
          : `Waiting for ${name} to answer.`
      }
    >
      <Button size="sm" onClick={openPanelNewChat}>
        New chat
      </Button>
    </PanelNotice>
  );
}
