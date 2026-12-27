// Custom (tkstang/side-panel): what runs for as long as the panel is open.
import type { AppRouter } from "../router";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { notePanelPath } from "./panelReopen";
import { startTitlePrefixes } from "./titlePrefix";

export function startPanelSession(router: AppRouter): void {
  // Makes room in every page header for the panel's two buttons beside the sidebar toggle.
  document.documentElement.style.setProperty(
    "--workspace-titlebar-control-gap",
    "calc(2 * var(--workspace-titlebar-control-size) + 0.5rem)",
  );
  router.subscribe("onResolved", () => {
    const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    notePanelPath(router.state.location.pathname, target !== null);
  });
  startTitlePrefixes();
}
