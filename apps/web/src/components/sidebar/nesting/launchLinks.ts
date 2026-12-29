// Custom (tkstang/thread-nesting): which thread started each listed one, kept in this browser. The
// reads are shared with the phone.
import {
  createLaunchLinks,
  decodeLaunchLinks,
  type LaunchLinks,
  type LaunchLinksState,
} from "@tscode/shared/launch-links";
import { create } from "zustand";

import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";

export { mayHaveLaunchLink } from "@tscode/shared/launch-links";

const LAUNCH_LINKS_STORAGE_KEY = "t3code:custom:thread-launch-links:v2";

function read(): LaunchLinks {
  try {
    return decodeLaunchLinks(
      JSON.parse(window.localStorage.getItem(LAUNCH_LINKS_STORAGE_KEY) ?? "null"),
    );
  } catch {
    return {};
  }
}

export const useLaunchLinksStore = create<LaunchLinksState>(() => ({ links: read(), retries: 0 }));

/** Reads the links of these threads that are not known yet. Safe to call again at any time. */
export const { requestLaunchLinks } = createLaunchLinks({
  runtime: connectionAtomRuntime,
  registry: appAtomRegistry,
  get: useLaunchLinksStore.getState,
  set: (next) => useLaunchLinksStore.setState(next),
  read,
  write: (links) => {
    try {
      window.localStorage.setItem(LAUNCH_LINKS_STORAGE_KEY, JSON.stringify(links));
    } catch {}
  },
});

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  try {
    // Kept "no link" for the threads that only their first message names a starter for.
    window.localStorage.removeItem("t3code:custom:thread-launch-links:v1");
  } catch {}
  window.addEventListener("storage", (event) => {
    if (event.key === LAUNCH_LINKS_STORAGE_KEY) {
      useLaunchLinksStore.setState((state) => ({ links: { ...state.links, ...read() } }));
    }
  });
}
