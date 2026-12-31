/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import type { SnoozePreview, SnoozeResult } from "@tscode/shared/mobile-spaces/bulkSnooze";
import type { SnoozeNode } from "@tscode/shared/mobile-spaces/snoozeView.logic";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { notifySnooze } from "../../sidebar/bulk/bulkSnooze";
import { useNeedSnoozes } from "../../sidebar/spaces/needSnoozeStore";
import { useSpaceFollow } from "../../sidebar/spaces/spaceFollow";
import { resultTitle, stillShownText } from "./snoozePage.logic";

export async function runSnooze(
  change: NonNullable<SnoozeResult["undo"]>,
  format: TimestampFormat,
  node?: SnoozeNode,
  preview?: SnoozePreview,
): Promise<SnoozeResult> {
  let result;
  try {
    result = await change();
  } catch {
    return {
      title: "Couldn’t confirm the change.",
      description: "Check the current snoozes before trying again.",
      incomplete: true,
      undo: undefined,
    };
  }
  if (!result && !node) {
    return {
      title: "Nothing was undone.",
      description: useSpaceFollow.getState().following
        ? "This Mac follows another Mac’s Spaces now."
        : "",
      incomplete: true,
      undo: change,
    };
  }
  if (!result)
    return {
      title: "Nothing changed.",
      description: "Check the preview again.",
      incomplete: true,
      undo: undefined,
    };
  if (!node) return result;
  if (node.scope?.kind !== "space") {
    if (!preview) return result;
    const end = !preview.until
      ? ""
      : isIndefiniteSnooze(preview.until)
        ? " indefinitely"
        : " until " + formatUpcomingTimestamp(preview.until, format);
    const title = result.undo
      ? resultTitle(node, preview, result.incomplete, end)
      : "No changes confirmed for " + node.name + ".";
    return { ...result, title };
  }
  const outcome = spaceResult(result, node.scope.id, node.name, format);
  if (outcome.incomplete || !outcome.undo || !preview) return outcome;
  const note =
    preview.action === "release"
      ? "Undo also quiets threads you had let through."
      : stillShownText(preview);
  return { ...outcome, description: [outcome.description, note].filter(Boolean).join(" ") };
}

function spaceResult(
  result: SnoozeResult,
  id: string,
  name: string,
  format: TimestampFormat,
): SnoozeResult {
  if (result.incomplete) return result;
  const until = useNeedSnoozes.getState().active.get(id);
  const iso = until && new Date(until).toISOString();
  const status = !iso
    ? "is awake"
    : isIndefiniteSnooze(iso)
      ? "is quiet indefinitely"
      : "is quiet until " + formatUpcomingTimestamp(iso, format);
  const undo = result.undo;
  return {
    ...result,
    title: name + " " + status + ".",
    undo:
      undo &&
      (async () => {
        const undone = await undo();
        return undone && spaceResult(undone, id, name, format);
      }),
  };
}

export function notifyAfterLeaving(outcome: SnoozeResult, format: TimestampFormat) {
  const revert = outcome.undo;
  notifySnooze({
    ...outcome,
    undo:
      revert &&
      (async () => {
        const undone = await runSnooze(revert, format);
        notifyAfterLeaving(undone, format);
        return undone;
      }),
  });
}
