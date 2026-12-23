/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/reply-asks): what each thread's last reply said, per device.
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { create } from "zustand";

import {
  isCurrentRecord,
  markReplyAsk,
  type ReplyAskRecord,
  type ReplyAskRecords,
} from "./replyAsks.logic";

const STORAGE_KEY = "tkstang:reply-asks:v1";
const MAX_RECORDS = 1000;

function read(): ReplyAskRecords {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (typeof raw !== "object" || raw === null) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([, record]) => typeof record?.runId === "string" && typeof record.asks === "boolean",
      ),
    );
  } catch {
    return {};
  }
}

export const useReplyAsksStore = create<{ readonly records: ReplyAskRecords }>(() => ({
  records: read(),
}));

if (typeof window !== "undefined") {
  // Space and pop-out windows share the records.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      useReplyAsksStore.setState({ records: read() });
    }
  });
}

let lastWriteFailed = false;

/** Every window reads replies, so start from what the others saved, dismissals included. */
function latestRecords(): ReplyAskRecords {
  const { records } = useReplyAsksStore.getState();
  // With storage full, what this window knows is newer than what it could save.
  return lastWriteFailed ? { ...read(), ...records } : { ...records, ...read() };
}

function save(threadKey: string, record: ReplyAskRecord): void {
  // Re-inserted last, so the cap drops the threads read longest ago.
  const { [threadKey]: _previous, ...others } = latestRecords();
  const records = Object.fromEntries(
    [...Object.entries(others), [threadKey, record] as const].slice(-MAX_RECORDS),
  );
  useReplyAsksStore.setState({ records });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    lastWriteFailed = false;
  } catch {
    lastWriteFailed = true;
    // The marks still work until reload.
  }
}

/** Saves what a run's reply said, unless another window already did. */
export function recordReplyRead(threadKey: string, runId: string, asks: boolean): void {
  if (latestRecords()[threadKey]?.runId !== runId) save(threadKey, { runId, asks });
}

export const replyAskKey = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** The threads, with those whose last reply waits on the user marked. */
export function useThreadsWithReplyAsks(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  const records = useReplyAsksStore((state) => state.records);
  const marked = threads.map((thread) => markReplyAsk(thread, records[replyAskKey(thread)]));
  return marked.some((thread, index) => thread !== threads[index]) ? marked : threads;
}

export function useThreadWithReplyAsk(thread: EnvironmentThreadShell): EnvironmentThreadShell;
export function useThreadWithReplyAsk(
  thread: EnvironmentThreadShell | null,
): EnvironmentThreadShell | null;
export function useThreadWithReplyAsk(thread: EnvironmentThreadShell | null) {
  const record = useReplyAsksStore((state) =>
    thread === null ? undefined : state.records[replyAskKey(thread)],
  );
  return thread === null ? null : markReplyAsk(thread, record);
}

type ReplyAskActionId = "reply-ask-dismiss" | "reply-ask-restore";

/** The row menu's way out of a wrong guess, and back. No item when the reply asks nothing. */
export function replyAskActions(thread: EnvironmentThreadShell) {
  const key = replyAskKey(thread);
  const record = useReplyAsksStore.getState().records[key];
  const item: { id: ReplyAskActionId; label: string } | null =
    !isCurrentRecord(thread, record) || !record.asks
      ? null
      : record.dismissed
        ? { id: "reply-ask-restore", label: "Blocked on me" }
        : { id: "reply-ask-dismiss", label: "Not blocked on me" };
  return {
    item,
    handle(id: string | null): id is ReplyAskActionId {
      if (record === undefined || (id !== "reply-ask-dismiss" && id !== "reply-ask-restore")) {
        return false;
      }
      save(key, { ...record, dismissed: id === "reply-ask-dismiss" });
      return true;
    },
  };
}
