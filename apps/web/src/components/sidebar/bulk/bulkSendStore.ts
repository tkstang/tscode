// Custom (tkstang/bulk-send): one message to several threads. Outside React, so a send goes on when
// the dialog closes, and a second Enter finds the first already running.
import { create } from "zustand";

import type { SendResult } from "./bulkSend.logic";

/** A send without an answer by then counts as unknown, so a machine that is gone holds nothing up. */
export const SEND_TIMEOUT_MS = 15_000;

interface BulkSendState {
  /** Null while the dialog is closed; a new number each time it opens. */
  readonly openId: number | null;
  /** The threads it opened with, chips taken out included. */
  readonly openedWith: ReadonlyArray<string>;
  readonly threadKeys: ReadonlyArray<string>;
  readonly text: string;
  /** Skills picked from the list for this message. */
  readonly pickedSkills: ReadonlyArray<string>;
  readonly sending: boolean;
  /** What became of this message, by thread. A thread sent to never gets it again. */
  readonly results: Readonly<Record<string, SendResult>>;
}

const NO_DRAFT = { text: "", pickedSkills: [], results: {} } as const;

export const useBulkSendStore = create<BulkSendState>(() => ({
  openId: null,
  openedWith: [],
  threadKeys: [],
  sending: false,
  ...NO_DRAFT,
}));

const { getState: get, setState: set } = useBulkSendStore;
let lastOpenId = 0;

export function openBulkSend(threadKeys: ReadonlyArray<string>) {
  const openId = ++lastOpenId;
  // A send that is still running shows again instead: its threads must not change under it.
  if (get().sending) return set({ openId });
  const keys = [...new Set(threadKeys)];
  if (keys.length === 0) return;
  set(({ text, results }) => ({
    openId,
    openedWith: keys,
    threadKeys: keys,
    ...(text.trim() === ""
      ? NO_DRAFT
      : {
          // A kept message skips the threads that have it, or may have it.
          results: Object.fromEntries(
            Object.entries(results).filter(
              ([, result]) => result !== "failed" && result !== "skipped",
            ),
          ),
        }),
  }));
}

/** Opens the dialog again as it was left, to retry. */
export const reopenBulkSend = () => set({ openId: ++lastOpenId });

export function closeBulkSend() {
  const { sending, results } = get();
  const outcomes = Object.values(results);
  // Everything that could go out has, so there is no draft to keep.
  const done = !sending && outcomes.length > 0 && !outcomes.includes("failed");
  set({ openId: null, ...(done ? NO_DRAFT : {}) });
}

export function editBulkSend(text: string) {
  if (!get().sending) set({ text });
}

export function pickBulkSkill(name: string, text: string) {
  if (!get().sending) set((state) => ({ text, pickedSkills: [...state.pickedSkills, name] }));
}

export function leaveOutOfBulkSend(threadKey: string) {
  if (get().sending) return;
  set((state) => ({ threadKeys: state.threadKeys.filter((key) => key !== threadKey) }));
}

/** Starts a new message to the same threads. */
export function startBulkSendOver() {
  if (!get().sending) set(NO_DRAFT);
}

/** The threads the next send goes to: all of them at first, then only the ones that failed. */
export function dueThreadKeys(
  state: Pick<BulkSendState, "threadKeys" | "results">,
): ReadonlyArray<string> {
  return state.threadKeys.filter(
    (key) => state.results[key] === undefined || state.results[key] === "failed",
  );
}

async function settleSend(send: Promise<"sent" | "failed" | "unknown">) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"unknown">((resolve) => {
    timer = setTimeout(() => resolve("unknown"), SEND_TIMEOUT_MS);
  });
  const outcome = await Promise.race([send.catch(() => "unknown" as const), late]);
  clearTimeout(timer);
  return outcome;
}

/**
 * Sends the message to every due thread at once. `check` reads each thread as it is now, not as
 * the dialog last drew it. Returns this message's results, or null when nothing was sent.
 */
export async function runBulkSend(deps: {
  readonly check: (threadKey: string) => { readonly skipped: boolean; readonly working: boolean };
  readonly send: (threadKey: string, text: string) => Promise<"sent" | "failed" | "unknown">;
}): Promise<ReadonlyArray<SendResult> | null> {
  const state = get();
  const text = state.text.trim();
  if (state.sending || text === "") return null;
  const due = dueThreadKeys(state).map((key) => ({ key, ...deps.check(key) }));
  const ready = due.filter((thread) => !thread.skipped);
  if (ready.length === 0) return null;
  set({
    sending: true,
    results: {
      ...state.results,
      ...Object.fromEntries(
        due.map(({ key, skipped }) => [key, skipped ? "skipped" : ("sending" as const)]),
      ),
    },
  });
  await Promise.all(
    ready.map(async ({ key, working }) => {
      const outcome = await settleSend(deps.send(key, text));
      const result: SendResult = outcome === "sent" && working ? "queued" : outcome;
      set(({ results }) => ({ results: { ...results, [key]: result } }));
    }),
  );
  const { threadKeys, results } = get();
  const outcomes = threadKeys.flatMap((key) => results[key] ?? []);
  const delivered = !outcomes.includes("failed") && !outcomes.includes("unknown");
  const closed = get().openId === null;
  set({
    sending: false,
    ...(delivered ? { openId: null } : {}),
    // Nobody is looking at an unconfirmed send any more, and only a failed one can be retried.
    ...(delivered || (closed && !outcomes.includes("failed")) ? NO_DRAFT : {}),
  });
  return outcomes;
}
