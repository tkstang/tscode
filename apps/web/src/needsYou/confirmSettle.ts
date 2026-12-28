// Custom (tkstang/needs-you-panel): settling by hand asks first while a thread has open questions.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { readLocalApi } from "../localApi";
import { readThreadShell } from "../state/entities";
import { readThreadQuestions, threadKeyOf } from "./openQuestions";

export async function confirmSettleWithQuestions(ref: ScopedThreadRef): Promise<boolean> {
  const count = readThreadQuestions(threadKeyOf(ref)).length;
  const thread = readThreadShell(ref);
  const api = readLocalApi();
  if (count === 0 || !api || thread?.settledOverride === "settled") return true;
  const title = thread?.title.trim() || "This thread";
  return api.dialogs.confirm(
    [
      `Settle “${title}” with ${count === 1 ? "an open question" : `${count} open questions`}?`,
      `${count === 1 ? "It stays" : "They stay"} in Needs you until you answer or dismiss ${count === 1 ? "it" : "them"}.`,
    ].join("\n"),
  );
}
