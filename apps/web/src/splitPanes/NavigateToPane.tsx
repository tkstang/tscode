import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Navigate } from "@tanstack/react-router";

import { buildDraftThreadRouteParams, buildThreadRouteParams } from "../threadRoutes";
import { paneTarget } from "./draftPane";

/** Moves the route to a pane's thread, or to its draft while it is not sent yet. */
export function NavigateToPane(props: { readonly pane: ScopedThreadRef }) {
  const target = paneTarget(props.pane);
  return target.kind === "draft" ? (
    <Navigate to="/draft/$draftId" params={buildDraftThreadRouteParams(target.draftId)} replace />
  ) : (
    <Navigate
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(target.threadRef)}
      replace
    />
  );
}
