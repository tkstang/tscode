/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ThreadGroup } from "@t3tools/contracts";

import { toastManager } from "../../ui/toast";
import { setOuterGroup } from "./groupNestingStore";

/** Custom (tkstang/group-nesting): puts a group inside another, or takes it out, with Undo. */
export function placeGroup(
  group: Pick<ThreadGroup, "id" | "name">,
  outer: Pick<ThreadGroup, "id" | "name"> | null,
) {
  const undo = setOuterGroup(group.id, outer?.id ?? null);
  const toast = toastManager.add({
    type: "success",
    title: outer ? `Put inside ${outer.name}` : "Taken out",
    description: outer
      ? `${group.name} now lists and folds with ${outer.name} on this device.`
      : `${group.name} lists by itself again.`,
    actionProps: {
      children: "Undo",
      onClick: () => {
        undo();
        toastManager.close(toast);
      },
    },
  });
}
