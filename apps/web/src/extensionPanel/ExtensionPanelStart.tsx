/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/side-panel): the panel's start page. Back to the last thread, or a new one.
import { deadlineAfter } from "@t3tools/client-runtime/clock";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import { useDeadlinePassed } from "../hooks/useDeadline";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useScratchProject } from "../hooks/useScratchProject";
import { PanelNotice } from "./PanelNotice";
import { openPanelNewChat, takeLastPanelPath, usePanelStart } from "./panelReopen";
import { usePanelProjects, usePanelServers } from "./panelServers";
import { usePanelSettings } from "./panelSettings";
import { type PanelDestination, panelDestination } from "./panelThreads.logic";

const SLOW_ANSWER_MS = 8_000;

export function ExtensionPanelStart() {
  const { lastThreadGone, attempt } = usePanelStart();
  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden">
      {lastThreadGone ? (
        <PanelNotice
          title="Your last chat is gone"
          description="It was archived or deleted in T3 Code."
        >
          <Button size="sm" onClick={openPanelNewChat}>
            New chat
          </Button>
        </PanelNotice>
      ) : (
        <StartThread key={attempt} />
      )}
    </SidebarInset>
  );
}

function StartThread() {
  const navigate = useNavigate();
  const [settings] = usePanelSettings();
  const servers = usePanelServers();
  const projects = usePanelProjects();
  const { openScratchProject } = useScratchProject();
  const startThread = useNewThreadHandler();
  const startedRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [deadline] = useState(() => deadlineAfter(SLOW_ANSWER_MS));
  const slow = useDeadlinePassed(deadline);
  const destination = panelDestination({ place: settings.place, servers, projects });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the start page once, when the server it needs has answered
  useEffect(() => {
    if (startedRef.current) return;
    const lastPath = takeLastPanelPath();
    if (lastPath !== null) {
      startedRef.current = true;
      void navigate({ to: lastPath, replace: true });
      return;
    }
    if (destination.kind !== "start") return;
    startedRef.current = true;
    const { environmentId, projectId } = destination;
    const opened =
      projectId === null
        ? openScratchProject(environmentId).then((project) => project?.id ?? null)
        : Promise.resolve(projectId);
    void opened
      .then((id) => {
        if (id === null) throw new Error("The server opened no folder for this thread.");
        return startThread(scopeProjectRef(environmentId, id), {
          replace: true,
          environmentSelection: "manual",
        });
      })
      .then((draft) => {
        // An empty draft can be opened again, and a level picked in it would beat the setting.
        if (draft) useComposerDraftStore.getState().setRuntimeMode(draft.draftId, null);
      })
      .catch(() => setFailed(true));
  }, [destination, navigate, openScratchProject, startThread]);

  if (failed) {
    return (
      <PanelNotice
        title="Could not start a chat"
        description="Check that T3 Code is running on your computer, then try again."
      >
        <Button size="sm" onClick={openPanelNewChat}>
          Try again
        </Button>
      </PanelNotice>
    );
  }
  return destination.kind === "start" ? null : (
    <DestinationNotice destination={destination} slow={slow} />
  );
}

function DestinationNotice(props: {
  readonly destination: Exclude<PanelDestination, { readonly kind: "start" }>;
  readonly slow: boolean;
}) {
  const { destination } = props;
  switch (destination.kind) {
    case "connecting":
      return (
        <PanelNotice
          title={`Connecting to ${destination.server}`}
          description={
            props.slow
              ? "It hasn't answered yet. Your chat starts by itself once it does."
              : "This takes a moment."
          }
        />
      );
    case "disconnected":
      return (
        <PanelNotice
          title={`${destination.server} isn't connected`}
          description="New chats start there. Yours starts by itself once it is back, or choose another place."
        >
          <EnvironmentsButton />
        </PanelNotice>
      );
    case "choose-server":
      return (
        <PanelNotice
          title="Where should new chats start?"
          description="More than one computer is connected. Choose one, and a project if you like."
        />
      );
    case "server-gone":
      return (
        <PanelNotice
          title={`${destination.server} was removed`}
          description="New chats started there. Choose another place, or add it again."
        >
          <EnvironmentsButton />
        </PanelNotice>
      );
    case "project-gone":
      return (
        <PanelNotice
          title={`${destination.project} isn't on ${destination.server}`}
          description="New chats start in that project, but it was removed or archived. Choose another place."
        />
      );
    case "no-project-off":
      return (
        <PanelNotice
          title="Choose a project"
          description={`${destination.server} doesn't take chats without a project.`}
        />
      );
  }
}

function EnvironmentsButton() {
  return (
    <Button size="sm" variant="outline" render={<Link to="/settings/connections" />}>
      Environments
    </Button>
  );
}
