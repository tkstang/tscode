/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/reply-asks): what each thread's last reply said, per device.
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { create } from "zustand";

import type { SectionMenu } from "../components/sidebar/bulk/openAsSplit";
import { decodeNeeds } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import { environmentThreadShells } from "../state/threads";
import { useQuestionSources } from "../needsYou/questionSources";
import { readLocalApi } from "../localApi";
import {
  useAllThreadQuestions,
  useOpenQuestions,
  useThreadQuestions,
} from "../needsYou/openQuestions";
import {
  answeredLists,
  decodeListedNeeds,
  isCurrentRecord,
  markThread,
  needsReplyRead,
  type ReplyAskRecord,
  type ReplyAskRecords,
} from "./replyAsks.logic";

const STORAGE_KEY = "tkstang:reply-asks:v3";
const V2_STORAGE_KEY = "tkstang:reply-asks:v2";
const SHOWN_KEY = "tkstang:reply-asks:shown";
const MAX_RECORDS = 1000;

function read(): ReplyAskRecords {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const raw: unknown = JSON.parse(saved ?? localStorage.getItem(V2_STORAGE_KEY) ?? "{}");
    if (typeof raw !== "object" || raw === null) return {};
    return Object.fromEntries(
      Object.entries(raw).flatMap(([key, record]): Array<[string, ReplyAskRecord]> => {
        if (typeof record?.runId !== "string" || typeof record.asks !== "boolean") return [];
        // v2 didn't keep what a reply asks for, so its asks are read again.
        if (saved === null && record.asks && record.dismissed !== true) return [];
        const unread = record.unread === true || (saved === null && record.asks);
        const needs = decodeNeeds(record.needs);
        const listed = decodeListedNeeds(record.listed, key, needs?.length ?? 0);
        return [[key, { ...record, needs, listed, ...(unread ? { unread } : {}) }]];
      }),
    );
  } catch {
    return {};
  }
}

function readShown(): boolean {
  try {
    return localStorage.getItem(SHOWN_KEY) !== "false";
  } catch {
    return true;
  }
}

interface ReplyAsksState {
  readonly records: ReplyAskRecords;
  readonly unavailable: ReadonlySet<string>;
  /** Off leaves only real requests in Needs you and Home. Rows still say what they need. */
  readonly shown: boolean;
}

export const useReplyAsksStore = create<ReplyAsksState>(() => ({
  records: read(),
  unavailable: new Set(),
  shown: readShown(),
}));

export function setBlockedThreadsShown(shown: boolean): void {
  useReplyAsksStore.setState({ shown });
  try {
    if (shown) localStorage.removeItem(SHOWN_KEY);
    else localStorage.setItem(SHOWN_KEY, "false");
  } catch {
    // The choice still holds until reload.
  }
}

if (typeof window !== "undefined") {
  // Space and pop-out windows share the records and the choice to show them.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      useReplyAsksStore.setState({ records: read() });
    }
    if (event.key === SHOWN_KEY || event.key === null) {
      useReplyAsksStore.setState({ shown: readShown() });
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

function save(threadKey: string, record: ReplyAskRecord | null): void {
  // Re-inserted last, so the cap drops the threads read longest ago.
  const { [threadKey]: _previous, ...others } = latestRecords();
  const records = Object.fromEntries(
    [...Object.entries(others), ...(record ? [[threadKey, record] as const] : [])].slice(
      -MAX_RECORDS,
    ),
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
export function recordReplyRead(threadKey: string, record: ReplyAskRecord): void {
  if (latestRecords()[threadKey]?.runId !== record.runId) save(threadKey, record);
}

export const replyAskKey = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

const fresh = ({ list, staleSince }: ReturnType<typeof useOpenQuestions.getState>) =>
  list?.truncated === false && staleSince === null;

/** The sidebar's threads, marked. With blocked threads not shown in Needs you, in their places. */
export function useSidebarThreadsWithReplyAsks(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  return useThreadsWithReplyAsks(threads, true);
}

/** The threads, with those whose last reply waits on the user marked while Needs you lists them. */
export function useThreadsWithReplyAsks(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  showInPlace = false,
): ReadonlyArray<EnvironmentThreadShell> {
  const records = useReplyAsksStore((state) =>
    state.shown || showInPlace ? state.records : undefined,
  );
  const shown = useReplyAsksStore((state) => state.shown);
  const questions = useOpenQuestions((state) => state.byThread);
  const all = useOpenQuestions((state) => state.allByThread);
  const ready = useOpenQuestions(fresh);
  const sources = useQuestionSources();
  const answered =
    ready && records
      ? answeredLists(
          threads,
          records,
          { byThread: questions, allByThread: all },
          undefined,
          sources,
        )
      : undefined;
  const marked = threads.map((thread) => {
    const key = replyAskKey(thread);
    return markThread(thread, records?.[key], all.has(key), questions.get(key), !shown, answered);
  });
  return marked.some((thread, index) => thread !== threads[index]) ? marked : threads;
}

/** The threads marked, read once, and those still to be read, for voice (tkstang/voice). */
export function readReplyAsks(threads: ReadonlyArray<EnvironmentThreadShell>) {
  const { records, shown } = useReplyAsksStore.getState();
  const questions = useOpenQuestions.getState();
  const { byThread, allByThread, reader, list, staleSince } = questions;
  const answered =
    shown && fresh(questions)
      ? answeredLists(threads, records, questions, undefined, useQuestionSources.getState())
      : undefined;
  return {
    questionsStale: staleSince !== null || (reader !== null && list === null),
    marked: threads.map((thread) => {
      const key = replyAskKey(thread);
      return markThread(
        thread,
        shown ? records[key] : undefined,
        allByThread.has(key),
        byThread.get(key),
        false,
        answered,
      );
    }),
    unread: shown
      ? threads.filter((thread) => {
          const key = replyAskKey(thread);
          return !allByThread.has(key) && needsReplyRead(thread, records[key]);
        })
      : [],
  };
}

const noThreads = Atom.make<readonly EnvironmentThreadShell[]>([]);

export function useThreadWithReplyAsk(thread: EnvironmentThreadShell): EnvironmentThreadShell;
export function useThreadWithReplyAsk(
  thread: EnvironmentThreadShell | null,
): EnvironmentThreadShell | null;
export function useThreadWithReplyAsk(thread: EnvironmentThreadShell | null) {
  const record = useReplyAsksStore((state) =>
    thread === null ? undefined : state.records[replyAskKey(thread)],
  );
  const shown = useReplyAsksStore((state) => state.shown);
  const key = thread === null ? null : replyAskKey(thread);
  const questions = useThreadQuestions(key);
  const all = useAllThreadQuestions(key);
  // Only report rows depend on changes to other threads.
  const groups = useOpenQuestions((state) => (record?.listed && fresh(state) ? state : undefined));
  const records = useReplyAsksStore((state) => (groups ? state.records : undefined));
  const threads = useAtomValue(groups ? environmentThreadShells.quietThreadShellsAtom : noThreads);
  const sources = useQuestionSources((state) => (groups ? state : undefined));
  const answered =
    groups && records ? answeredLists(threads, records, groups, undefined, sources) : undefined;
  return thread === null
    ? null
    : markThread(thread, record, all.length > 0, questions, !shown, answered);
}

type ReplyAskActionId = "reply-ask-dismiss" | "reply-ask-restore";

/** The row menu's way out of a wrong guess, and back. No item when the reply asks nothing. */
export function replyAskActions(thread: EnvironmentThreadShell) {
  const key = replyAskKey(thread);
  const { records } = useReplyAsksStore.getState();
  const record = records[key];
  const item: { id: ReplyAskActionId; label: string } | null =
    !isCurrentRecord(thread, record) ||
    !record.asks ||
    (record.listed && !record.dismissed && !thread.replyAsks) ||
    // custom: its questions list it, whatever its reply says (tkstang/needs-you-panel)
    useOpenQuestions.getState().allByThread.has(key)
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
      if (latestRecords()[key]?.runId !== record.runId) return true;
      const dismissed = id === "reply-ask-dismiss";
      // Without a record, the reader takes this reply up again.
      save(key, !dismissed && record.unread ? null : { ...record, dismissed });
      return true;
    },
  };
}

/** The Needs you heading's menu, after the items every such heading has (tkstang/section-split). */
export async function openNeedsYouMenu(
  position: { readonly x: number; readonly y: number },
  section?: SectionMenu,
) {
  const { shown } = useReplyAsksStore.getState();
  const clicked = await readLocalApi()?.contextMenu.show<string>(
    [
      ...(section?.items ?? []),
      { id: "show-blocked", label: "Show blocked in Needs you", checked: shown },
    ],
    position,
  );
  if (clicked === "show-blocked") setBlockedThreadsShown(!shown);
  else section?.handle(clicked ?? null);
}
