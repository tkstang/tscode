// Custom (tkstang/sidebar-calm, tkstang/captains-list): what the status mark of a thread that waits
// on nothing does, on a row and on a captain.
import {
  threadRuntimeCanArchive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { canMarkLatestRunUnread } from "../../threadActionMenu.logic";

/** Null when the mark only shows the status. `icon` is the status shown, null for a read thread. */
export function resolveReadToggle(
  thread: Pick<
    EnvironmentThreadShell,
    "latestRun" | "source" | "runtime" | "needsHeld" | "lastVisitedAt"
  >,
  icon: string | null,
): "read" | "unread" | null {
  if (thread.needsHeld && hasUnseenCompletion(thread)) return null;
  if (icon === "done") return "read";
  // A newer server can rewind a quiet check to its preserved report.
  const preserved =
    thread.source?.latestRunQuiet &&
    "lastResultAt" in thread.source &&
    thread.source.lastResultAt != null;
  return icon === null &&
    canMarkLatestRunUnread(thread.latestRun, preserved ? undefined : thread.source) &&
    threadRuntimeCanArchive(thread.runtime)
    ? "unread"
    : null;
}

/** The visit that marks a thread read: the same watermark as the toggle-unread shortcut. */
export function readWatermark(
  thread: Pick<EnvironmentThreadShell, "latestRun" | "updatedAt">,
): string {
  const completedAt = thread.latestRun?.completedAt ?? thread.updatedAt;
  return Date.parse(thread.updatedAt) > Date.parse(completedAt) ? thread.updatedAt : completedAt;
}
