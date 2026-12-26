// Custom (tkstang/home-pull-requests): opens a pull request from Home, moved from HomePage.tsx.
import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";
import type { MouseEvent } from "react";

import { useOpenLink } from "../../browser/useOpenLink";
import { useClientSettings } from "../../hooks/useSettings";
import { pullRequestLinkPanelTarget } from "../../lib/openPullRequestLink";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { stackedThreadToast, toastManager } from "../ui/toast";
import type { OpenPullRequestItem } from "./homePage.logic";

/**
 * Opens a pull request the way a PR link in a thread does (`pullRequestLinkPanelTarget`, the
 * opener's own resolver), scoped to the linked thread's environment and project so the pull
 * requests page selects it. Modified clicks, or the in-app setting off, open it in the browser.
 */
export function useOpenHomePullRequest() {
  const navigate = useNavigate();
  const messages = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const openInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const openLink = useOpenLink(undefined);
  return (event: MouseEvent<HTMLElement>, item: OpenPullRequestItem) => {
    if (event.button > 1) return;
    event.preventDefault();
    const external =
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1;
    if (openInApp && !external) {
      const thread = item.threads[0];
      const resolve = (scoped: boolean) =>
        pullRequestLinkPanelTarget({
          url: item.url,
          environmentId: scoped ? thread?.environmentId : undefined,
          projectId: scoped ? thread?.projectId : undefined,
          primaryEnvironmentId,
          lendHostProject: false,
        });
      // The linked thread's project first; then any environment with a matching project.
      const target = (thread ? resolve(true) : null) ?? resolve(false);
      if (target !== null) {
        void navigate({
          to: "/pull-requests",
          search: {
            involvement: "all",
            state: "all",
            repository: target.repository,
            number: target.number,
            ...(target.host === undefined ? {} : { selectedHost: target.host }),
            selectedProjectId: target.project.id,
            selectedEnvironmentId: target.project.environmentId,
          },
        });
        return;
      }
    }
    void openLink(item.url, { event }).catch((error: unknown) => {
      console.error(error);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: messages(msg("Unable to open pull request link")),
        }),
      );
    });
  };
}
