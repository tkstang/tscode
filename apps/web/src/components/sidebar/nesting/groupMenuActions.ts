/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import { toastManager } from "../../ui/toast";
import { refuseFollowedEdit } from "../spaces/spaceFollow";
import { setOuterGroup } from "./groupNestingStore";

/**
 * Custom (tkstang/group-nesting): puts a group inside another, or takes it out, with Undo. False when
 * this Mac follows another, whose groups can't be changed here.
 */
export function placeGroup(
  group: Pick<ThreadGroup, "id" | "name">,
  outer: Pick<ThreadGroup, "id" | "name"> | null,
): boolean {
  if (refuseFollowedEdit()) return false;
  const undo = setOuterGroup(group.id, outer?.id ?? null);
  const toast = toastManager.add({
    type: "success",
    title: outer ? `Put inside ${outer.name}` : "Taken out",
    description: outer
      ? `${group.name} now lists and folds with ${outer.name}.`
      : `${group.name} lists by itself again.`,
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toast);
        // This Mac can start following while the notice is up.
        if (!refuseFollowedEdit()) undo();
      },
    },
  });
  return true;
}
