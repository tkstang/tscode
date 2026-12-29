// Custom (tkstang/bulk-send): one message to several threads. Outside React, so a send goes on when
// the dialog closes, and a second Enter finds the first already running.

import type { SendResult, SendSource } from "./bulkSend.logic.ts";

/** A send without an answer by then counts as unknown, so a machine that is gone holds nothing up. */
export const SEND_TIMEOUT_MS = 15_000;

export interface BulkSendState {
  /** Null while the dialog is closed; a new number each time it opens. */
  readonly openId: number | null;
  /** The threads it opened with, chips taken out included. */
  readonly openedWith: ReadonlyArray<string>;
  readonly source: SendSource;
  readonly threadKeys: ReadonlyArray<string>;
  readonly text: string;
  /** Skills picked from the list for this message. */
  readonly pickedSkills: ReadonlyArray<string>;
  readonly sending: boolean;
  /** What became of the message, by thread, since the dialog opened. Read it with `currentResults`. */
  readonly results: Readonly<Record<string, SendResult>>;
  /** The text each of those threads was sent. */
  readonly sentTexts: Readonly<Record<string, string>>;
  /** Deliveries before the dialog reopened, by thread and exact message text. */
  readonly earlier: Readonly<Record<string, ReadonlyMap<string, SendResult>>>;
}

const NO_DRAFT = { text: "", pickedSkills: [], results: {}, sentTexts: {}, earlier: {} } as const;

export const initialBulkSend: BulkSendState = {
  openId: null,
  openedWith: [],
  source: "threads",
  threadKeys: [],
  sending: false,
  ...NO_DRAFT,
};
/** What the message as it reads now did, by thread. */
export function currentResults(
  state: Pick<BulkSendState, "text" | "results" | "earlier">,
): Readonly<Record<string, SendResult>> {
  const text = state.text.trim();
  const results = { ...state.results };
  // A failed rewrite can't undo delivery of the text restored for Retry.
  for (const [key, history] of Object.entries(state.earlier)) {
    const delivered = history.get(text);
    if (delivered) results[key] = delivered;
  }
  return results;
}

/** The threads the next send goes to: all of them at first, then only the ones that failed. */
export function dueThreadKeys(
  state: Pick<BulkSendState, "threadKeys" | "text" | "results" | "earlier">,
): ReadonlyArray<string> {
  const results = currentResults(state);
  return state.threadKeys.filter((key) => results[key] === undefined || results[key] === "failed");
}

/** A phone keeps the results on screen, but a completed message is never the next draft. */
export function completedBulkSend(state: BulkSendState) {
  if (state.sending || !Object.values(state.sentTexts).includes(state.text.trim())) return false;
  const results = currentResults(state);
  return state.threadKeys.every((key) => {
    const result = results[key];
    return result === "sent" || result === "queued" || result === "skipped";
  });
}

async function settleSend(send: Promise<"sent" | "failed" | "unknown">) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"unknown">((resolve) => {
    // oxlint-disable-next-line effecttsgo/global-timers -- bound a single promise outside Effect, including during socket loss
    timer = setTimeout(() => resolve("unknown"), SEND_TIMEOUT_MS);
  });
  const outcome = await Promise.race([send.catch(() => "unknown" as const), late]);
  clearTimeout(timer);
  return outcome;
}

export function createBulkSendStore(
  get: () => BulkSendState,
  set: (patch: Partial<BulkSendState> | ((state: BulkSendState) => Partial<BulkSendState>)) => void,
  // The phone shows even a successful delivery by thread until dismissed.
  keepResults = false,
) {
  let lastOpenId = 0;

  /** What each thread got, or may have got, and the text it was. */
  function deliveries(state: BulkSendState): BulkSendState["earlier"] {
    const earlier = { ...state.earlier };
    for (const [key, result] of Object.entries(state.results)) {
      if (result === "failed" || result === "skipped") continue;
      earlier[key] = new Map(earlier[key]).set(state.sentTexts[key]!, result);
    }
    return earlier;
  }

  function openBulkSend(threadKeys: ReadonlyArray<string>, source: SendSource = "threads") {
    const openId = ++lastOpenId;
    // A send that is still running shows again instead: its threads must not change under it.
    if (get().sending) return set({ openId });
    const keys = [...new Set(threadKeys)];
    if (keys.length === 0) return;
    set((state) => ({
      openId,
      openedWith: keys,
      source,
      threadKeys: keys,
      ...(state.text.trim() === ""
        ? NO_DRAFT
        : {
            // A kept message skips the threads that have it, or may have it, unless it is changed.
            results: {},
            sentTexts: {},
            earlier: deliveries(state),
          }),
    }));
  }

  /** Opens the dialog again as it was left, to retry. */
  const reopenBulkSend = () => set({ openId: ++lastOpenId });

  function closeBulkSend() {
    const state = get();
    if (keepResults) {
      set(completedBulkSend(state) ? initialBulkSend : { openId: null });
      return;
    }
    const done =
      !state.sending &&
      Object.values(state.sentTexts).includes(state.text.trim()) &&
      !Object.values(currentResults(state)).includes("failed");
    set({ openId: null, ...(done ? NO_DRAFT : {}) });
  }

  function editBulkSend(text: string) {
    if (get().sending) return;
    // Emptied, the next text is a new message for every thread, unless Undo brings this one back.
    set(text === "" ? { ...NO_DRAFT, earlier: deliveries(get()) } : { text });
  }

  function pickBulkSkill(name: string, text: string) {
    if (!get().sending) set((state) => ({ text, pickedSkills: [...state.pickedSkills, name] }));
  }

  function leaveOutOfBulkSend(threadKey: string) {
    if (get().sending) return;
    set((state) => ({ threadKeys: state.threadKeys.filter((key) => key !== threadKey) }));
  }

  /** Starts a new message to the same threads. */
  function startBulkSendOver() {
    if (!get().sending) set(NO_DRAFT);
  }

  /**
   * Sends the message to every due thread at once. `check` reads each thread as it is now, not as
   * the dialog last drew it. Returns what this send did, or null when nothing was sent.
   */
  async function runBulkSend(deps: {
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
      sentTexts: { ...state.sentTexts, ...Object.fromEntries(ready.map(({ key }) => [key, text])) },
    });
    await Promise.all(
      ready.map(async ({ key, working }) => {
        const outcome = await settleSend(deps.send(key, text));
        const result: SendResult = outcome === "sent" && working ? "queued" : outcome;
        set(({ results }) => ({ results: { ...results, [key]: result } }));
      }),
    );
    const { threadKeys } = get();
    const results = currentResults(get());
    const outcomes = threadKeys.flatMap((key) => results[key] ?? []);
    if (keepResults) {
      const finished = { ...get(), sending: false };
      set(finished.openId === null && completedBulkSend(finished) ? initialBulkSend : finished);
      return outcomes;
    }
    const delivered = !outcomes.includes("failed") && !outcomes.includes("unknown");
    const closed = get().openId === null;
    set({
      sending: false,
      ...(delivered ? { openId: null } : {}),
      // Nobody is looking at an unconfirmed send any more, and only a failed one can be retried.
      ...(delivered || (closed && !outcomes.includes("failed")) ? NO_DRAFT : {}),
    });
    return due.map(({ key }) => results[key]!);
  }

  return {
    openBulkSend,
    reopenBulkSend,
    closeBulkSend,
    editBulkSend,
    pickBulkSkill,
    leaveOutOfBulkSend,
    startBulkSendOver,
    runBulkSend,
  };
}
