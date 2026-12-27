// Custom (tkstang/voice): the thread open in the main window, for "this one" by voice. See
// fork/features/voice.md.
import type { VoiceOpenThread } from "@tscode/shared/voice-mode/voiceReads.logic";

import { useComposerDraftStore } from "../../composerDraftStore";
import type { AppRouter } from "../../router";
import { resolveActiveThreadRouteRef, resolveThreadRouteTarget } from "../../threadRoutes";
import { openInboxRow } from "../home/homeInboxPass";

let mainRouter: AppRouter | undefined;

/** The main window registers its router. */
export function setVoiceMainRouter(router: AppRouter): () => void {
  mainRouter = router;
  return () => {
    if (mainRouter === router) mainRouter = undefined;
  };
}

export function voiceOpenThread(): VoiceOpenThread {
  const match = mainRouter?.state.matches.at(-1);
  if (match?.routeId === "/_chat/home/inbox") {
    const row = openInboxRow();
    if (row === null) return "nothing";
    return row.kind === "app"
      ? "not-t3"
      : { environmentId: row.environmentId, threadId: row.threadId };
  }
  const target = resolveThreadRouteTarget(match?.params ?? {});
  // A new thread's page keeps its draft address for a moment after it is sent.
  const draft =
    target?.kind === "draft"
      ? useComposerDraftStore.getState().getDraftSession(target.draftId)
      : null;
  return resolveActiveThreadRouteRef(target, draft) ?? "nothing";
}
