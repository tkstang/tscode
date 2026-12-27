// Custom (tkstang/inbox-list): replies written in the Inbox. Each draft belongs to one row, so to
// one thread and one run, and nothing can point it at another. Overview's drafts can: they pick a
// recipient, which is why the Inbox has its own.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { create } from "zustand";

import type { ThreadInboxRow } from "./homeInbox.logic";
import { sendToThread, type SendOutcome } from "./overviewSend";
import { enterMaySend, type SendBoxState, stateAfterEdit } from "./overviewSend.logic";

export interface ReplyDraft {
  readonly text: string;
  readonly state: SendBoxState;
  /** Custom (tkstang/home-recaps): a suggested reply as it was put there, so nothing Thomas wrote. */
  readonly suggested?: true;
}

const EMPTY: ReplyDraft = { text: "", state: "idle" };
const useDrafts = create<{ readonly drafts: Readonly<Partial<Record<string, ReplyDraft>>> }>(
  () => ({ drafts: {} }),
);

export const useReplyDraft = (rowId: string): ReplyDraft =>
  useDrafts(({ drafts }) => drafts[rowId] ?? EMPTY);

export const readReplyDraft = (rowId: string): ReplyDraft =>
  useDrafts.getState().drafts[rowId] ?? EMPTY;

function save(rowId: string, draft: ReplyDraft | null): void {
  useDrafts.setState(({ drafts: { [rowId]: _previous, ...drafts } }) => ({
    drafts: draft === null ? drafts : { ...drafts, [rowId]: draft },
  }));
}

export function editReplyDraft(rowId: string, text: string): void {
  const { state } = readReplyDraft(rowId);
  if (state === "sending") return;
  // An emptied box no longer holds the unconfirmed message, so Enter can't repeat it.
  if (text.trim() === "") save(rowId, text === "" ? null : { text, state: "idle" });
  else save(rowId, { text, state: stateAfterEdit(state) });
}

/** Custom (tkstang/home-recaps) */
export const placeSuggestedReply = (rowId: string, text: string): void =>
  save(rowId, { text, state: "idle", suggested: true });

/** Undefined when nothing went out: no text, a send under way, or Enter on an unconfirmed one. */
export async function sendReplyDraft(
  row: Pick<ThreadInboxRow, "id" | "environmentId" | "threadId">,
  via: "enter" | "button",
  send: typeof sendToThread = sendToThread,
): Promise<SendOutcome | undefined> {
  const draft = readReplyDraft(row.id);
  const text = draft.text.trim();
  if (!text || draft.state === "sending" || (via === "enter" && !enterMaySend(draft.state))) return;
  save(row.id, { ...draft, state: "sending" });
  // The draft outlives its box, so a throw must not leave it on "sending" until a reload.
  const outcome = await send(scopeThreadRef(row.environmentId, row.threadId), text).catch(
    (): SendOutcome => "unknown",
  );
  save(row.id, outcome === "sent" ? null : { text: draft.text, state: outcome });
  return outcome;
}

/** Drafts written for other runs of the row's thread, whose own rows may be gone. */
export function useOtherReplyDrafts(row: Pick<ThreadInboxRow, "id" | "key">) {
  const drafts = useDrafts((state) => state.drafts);
  return Object.entries(drafts).flatMap(([rowId, draft]) =>
    draft !== undefined &&
    rowId !== row.id &&
    rowId.startsWith(`${row.key}|`) &&
    draft.state !== "sending"
      ? [{ rowId, ...draft }]
      : [],
  );
}

export const discardReplyDraft = (rowId: string): void => save(rowId, null);
