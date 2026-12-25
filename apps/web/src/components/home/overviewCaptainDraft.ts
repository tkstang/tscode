// Custom (tkstang/overview-send): the floating composer's state lives beyond its mount.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import type { SendOutcome } from "./overviewSend";
import { enterMaySend, type SendBoxState, stateAfterEdit } from "./overviewSend.logic";
import type { OverviewSendTarget } from "./OverviewSendBox";

interface CaptainDraft {
  readonly text: string;
  // Keep the thread itself so a new report cannot redirect the draft.
  readonly picked: OverviewSendTarget | null;
  // Switching away from a thread must preserve its unconfirmed send warning.
  readonly states: Readonly<Partial<Record<string, SendBoxState>>>;
}

const emptyDraft: CaptainDraft = { text: "", picked: null, states: {} };
const useDrafts = create<{ readonly drafts: Readonly<Partial<Record<string, CaptainDraft>>> }>(
  () => ({ drafts: {} }),
);

export function useOverviewCaptainDraft(captain: ScopedThreadRef): CaptainDraft {
  const key = scopedThreadKey(captain);
  return useDrafts(({ drafts }) => drafts[key] ?? emptyDraft);
}

export function readOverviewCaptainDraft(captain: ScopedThreadRef): CaptainDraft {
  return useDrafts.getState().drafts[scopedThreadKey(captain)] ?? emptyDraft;
}

function updateDraft(captain: ScopedThreadRef, update: Partial<CaptainDraft>): void {
  const key = scopedThreadKey(captain);
  useDrafts.setState(({ drafts }) => ({
    drafts: { ...drafts, [key]: { ...(drafts[key] ?? emptyDraft), ...update } },
  }));
}

export function pickOverviewCaptainTarget(
  captain: ScopedThreadRef,
  picked: OverviewSendTarget | null,
): void {
  const draft = readOverviewCaptainDraft(captain);
  if (draft.states[scopedThreadKey(draft.picked?.ref ?? captain)] === "sending") return;
  updateDraft(captain, { picked });
}

export function editOverviewCaptainDraft(captain: ScopedThreadRef, text: string): void {
  const draft = readOverviewCaptainDraft(captain);
  const key = scopedThreadKey(draft.picked?.ref ?? captain);
  const state = draft.states[key] ?? "idle";
  if (state === "sending") return;
  // An emptied box no longer holds the unconfirmed message, so Enter can't repeat it.
  const next = text.trim() === "" ? "idle" : stateAfterEdit(state);
  updateDraft(captain, { text, states: { ...draft.states, [key]: next } });
}

export async function sendOverviewCaptainDraft(
  captain: ScopedThreadRef,
  via: "enter" | "button",
  send: (ref: ScopedThreadRef, text: string) => Promise<SendOutcome>,
): Promise<SendOutcome | undefined> {
  const draft = readOverviewCaptainDraft(captain);
  const ref = draft.picked?.ref ?? captain;
  const key = scopedThreadKey(ref);
  const state = draft.states[key] ?? "idle";
  const text = draft.text.trim();
  if (!text || state === "sending" || (via === "enter" && !enterMaySend(state))) return;

  updateDraft(captain, { states: { ...draft.states, [key]: "sending" } });
  // The state outlives the composer, so a throw must not leave it on "sending" until a reload.
  const outcome = await send(ref, text).catch((): SendOutcome => "unknown");
  const { states } = readOverviewCaptainDraft(captain);
  updateDraft(
    captain,
    outcome === "sent"
      ? { states: { ...states, [key]: "idle" }, text: "" }
      : { states: { ...states, [key]: outcome } },
  );
  return outcome;
}
