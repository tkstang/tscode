// Custom (tkstang/needs-you-panel): the questions agents left open in Switchboard, read for every
// pane at once, and closed there once the user has answered. See the maintainer page needs-you-panel.md.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  closeOutcome,
  isQuestionSnoozed,
  type OpenQuestion,
  orderQuestions,
  parseQuestions,
  type QuestionList,
  questionsUrl,
} from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { create } from "zustand";

import { readReaderAccess, subscribeReaderAccess } from "../components/home/homeReader";
import { useSpaceWindowStore } from "../spaceWindowStore";
import { useThreadPopoutStore } from "../threadPopoutStore";
import {
  type Closings,
  type Closing,
  answerOutranks,
  newOp,
  readClosing,
  readClosingEvent,
  readClosings,
  replaceClosing,
  writeClosing,
} from "./closings";

const POLL_MS = 3_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_ANSWER = 4_000;
/** Long enough for any list Switchboard still held to run out. */
const CLOSED_FOR_MS = 60_000;

interface OpenQuestionsState {
  /** The address the list is from. */
  readonly reader: string | null;
  readonly list: QuestionList | null;
  /** Since when, in ms, Switchboard has not answered. The list is from then. */
  readonly staleSince: number | null;
  /** What is open here, in order, by thread key. */
  readonly byThread: ReadonlyMap<string, readonly OpenQuestion[]>;
  /** Includes snoozed questions for their own panel and archive cleanup. */
  readonly allByThread: ReadonlyMap<string, readonly OpenQuestion[]>;
}

const NONE: ReadonlyMap<string, readonly OpenQuestion[]> = new Map();

export const useOpenQuestions = create<OpenQuestionsState>(() => ({
  reader: null,
  list: null,
  staleSince: null,
  byThread: NONE,
  allByThread: NONE,
}));

export const questionThreadKey = (question: Pick<OpenQuestion, "environmentId" | "threadId">) =>
  `${question.environmentId}:${question.threadId}`;
export const threadKeyOf = (ref: ScopedThreadRef) =>
  scopedThreadKey(scopeThreadRef(ref.environmentId, ref.threadId));

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The saved address and token. Another object after each change, so late answers can be told. */
interface Access {
  readonly url: string;
  readonly token: string;
}
let access: Access | null = null;
let lastAnswerAt: number | null = null;
let reading: { readonly access: Access; readonly done: Promise<boolean> } | null = null;

/** Sends under way in this window, whose questions stay in its panel. */
const ownSends = new Set<string>();

/**
 * Revisions that are over, until this window itself has read the list again. Another window's newer
 * list can clear the entry in storage while this one still holds the old question.
 */
const over = new Map<string, Pick<Closing, "revision" | "at">>();

function noteOver(id: string, closing: Closing | null | undefined) {
  if (closing?.state !== "closed" && closing?.state !== "rejected") return;
  const known = over.get(id) ?? closing;
  // An answer to an older revision can be confirmed after the newer one was closed.
  over.set(id, {
    revision: Math.max(closing.revision, known.revision),
    at: Math.max(closing.at, known.at),
  });
}

/** Counts the snoozes and wakes that went through. A list asked for before one can lack it. */
let confirmed = 0;

function group(questions: readonly OpenQuestion[], previous: OpenQuestionsState["byThread"]) {
  const grouped = new Map<string, readonly OpenQuestion[]>();
  for (const question of questions) {
    const key = questionThreadKey(question);
    grouped.set(key, [...(grouped.get(key) ?? []), question]);
  }
  for (const [key, entries] of grouped) {
    const ordered = orderQuestions(entries);
    const known = previous.get(key);
    grouped.set(key, known && same(known, ordered) ? known : ordered);
  }
  return grouped.size === previous.size &&
    [...grouped].every(([key, entries]) => previous.get(key) === entries)
    ? previous
    : grouped;
}

/** Applies a change, keeping each thread's questions the same object while they are equal. */
function update(patch: Partial<Omit<OpenQuestionsState, "byThread" | "allByThread">> = {}) {
  const state = { ...useOpenQuestions.getState(), ...patch };
  const closings: Closings = state.reader === null ? {} : readClosings(state.reader);
  for (const [id, closing] of Object.entries(closings)) noteOver(id, closing);
  const now = Date.now();
  const all: OpenQuestion[] = [];
  const open: OpenQuestion[] = [];
  for (const question of state.list?.questions ?? []) {
    if (question.revision <= (over.get(question.id)?.revision ?? -Infinity)) continue;
    const closing = closings[question.id];
    if (closing && question.revision <= closing.revision && !ownSends.has(closing.op)) continue;
    const isSnoozed = isQuestionSnoozed(question, now);
    const current =
      isSnoozed || question.snoozedUntil === null ? question : { ...question, snoozedUntil: null };
    if (!isSnoozed) open.push(current);
    all.push(current);
  }
  const byThread = group(open, state.byThread);
  const allByThread = open.length === all.length ? byThread : group(all, state.allByThread);
  if (
    byThread === state.byThread &&
    allByThread === state.allByThread &&
    Object.keys(patch).length === 0
  )
    return;
  useOpenQuestions.setState({ ...state, byThread, allByThread });
}

const request = ({ url, token }: Access, init: RequestInit = {}) =>
  fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    // A redirect would carry the token past the address the user saved.
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

/** The access as saved now. Drops what an address or token that is no longer saved gave. */
function syncAccess(): Access | null {
  const { endpoint, token } = readReaderAccess();
  const url = questionsUrl(endpoint);
  const current = url === undefined || token === "" ? null : { url, token };
  if (current?.url !== access?.url || current?.token !== access?.token) {
    access = current;
    lastAnswerAt = null;
    reading = null;
    over.clear();
    update({ reader: current?.url ?? null, list: null, staleSince: null });
  }
  return access;
}

/** One read. False when Switchboard didn't answer, which keeps the last list. */
async function read(own: Access): Promise<boolean> {
  const before = confirmed;
  const startedAt = Date.now();
  let list: QuestionList | null = null;
  try {
    const response = await request(own);
    if (response.ok) list = parseQuestions(await response.json());
  } catch {
    // The list keeps its time, which says enough.
  }
  if (syncAccess() !== own) return false;
  if (list !== null && confirmed !== before) return read(own);
  if (list === null) {
    // Without a list there is nothing to date, and the chat doesn't complain.
    if (lastAnswerAt !== null && useOpenQuestions.getState().staleSince !== lastAnswerAt)
      update({ staleSince: lastAnswerAt });
    // What another window took and never sent comes back by itself.
    else update();
    return false;
  }
  lastAnswerAt = Date.now();
  const listed = new Set(list.questions.map(({ id }) => id));
  for (const [id, { at }] of over) if (at < startedAt) over.delete(id);
  for (const [id, { op, state, at }] of Object.entries(readClosings(own.url))) {
    if (at >= startedAt) continue;
    const isGone = !listed.has(id) && !list.truncated;
    if (state === "rejected" || (state === "closed" && (isGone || startedAt > at + CLOSED_FOR_MS)))
      replaceClosing(own.url, id, op, null);
  }
  const state = useOpenQuestions.getState();
  update(same(state.list, list) && state.staleSince === null ? {} : { list, staleSince: null });
  return true;
}

function readOnce(own: Access): Promise<boolean> {
  if (reading?.access === own) return reading.done;
  const current = {
    access: own,
    done: read(own).finally(() => {
      if (reading === current) reading = null;
    }),
  };
  reading = current;
  return current.done;
}

/** A read that starts now, for right before a send. */
export async function readQuestionsNow(): Promise<void> {
  await reading?.done;
  const own = syncAccess();
  if (own !== null) await readOnce(own);
}

const posting = new Set<string>();

/** Tells Switchboard what is closed here. A failure waits for the next round. */
async function sendClosings(): Promise<void> {
  const own = syncAccess();
  if (own === null) return;
  const now = Date.now();
  const due = Object.entries(readClosings(own.url)).filter(
    ([, { op, state, at }]) =>
      (state === "answered" || state === "dismissed") && at <= now && !posting.has(op),
  );
  await Promise.all(
    due.map(async ([id, { op, revision, state, answer }]) => {
      posting.add(op);
      try {
        const response = await request(own, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            v: 1,
            id,
            revision,
            status: state,
            ...(answer === undefined ? {} : { answer: answer.slice(0, MAX_ANSWER) }),
          }),
        });
        const outcome = closeOutcome(
          response.status,
          response.status === 409 ? await response.json().catch(() => null) : null,
        );
        if (outcome === "retry") return;
        replaceClosing(own.url, id, op, {
          state: outcome === "closed" ? "closed" : "rejected",
          at: Date.now(),
        });
        update();
        // Shows a changed question as it is now.
        if (outcome === "open") void readQuestionsNow();
      } catch {
        // Closing one twice is safe, so the next round tries again.
      } finally {
        posting.delete(op);
      }
    }),
  );
}

/** Whether the list still has exactly this question, open in this window. */
const isOpen = (question: OpenQuestion) =>
  readThreadQuestions(questionThreadKey(question)).some(
    ({ id, revision }) => id === question.id && revision === question.revision,
  );

export interface QuestionSend {
  /** Whether each question is still as the user saw it. */
  readonly isCurrent: () => boolean;
  /** The message is in the thread: closes its questions. */
  readonly sent: () => void;
  /** Gives the questions back. */
  readonly failed: () => void;
}

/** Takes questions for a send, so that no other window answers them meanwhile. Null when one is taken. */
export function takeQuestions(
  answers: ReadonlyArray<{ readonly question: OpenQuestion; readonly answer: string }>,
): QuestionSend | null {
  update();
  const own = access;
  if (own === null || !answers.every(({ question }) => isOpen(question))) return null;
  const taken = answers.map(({ question, answer }) => ({ question, answer, op: newOp() }));
  for (const { question, op } of taken) {
    ownSends.add(op);
    const { id, revision } = question;
    writeClosing(own.url, id, { op, revision, state: "sending", at: Date.now() });
  }
  const isOurs = ({ question, op }: (typeof taken)[number]) =>
    readClosing(own.url, question.id)?.op === op;
  return {
    isCurrent: () =>
      syncAccess()?.url === own.url &&
      taken.every((entry) => isOurs(entry) && isOpen(entry.question)),
    sent: () => {
      for (const { question, answer, op } of taken) {
        const { id, revision } = question;
        ownSends.delete(op);
        // The question can have changed meanwhile, and another window answered that.
        if (!answerOutranks({ op, revision }, readClosing(own.url, id))) continue;
        writeClosing(own.url, id, {
          op,
          revision,
          state: "answered",
          answer,
          at: Date.now(),
        });
      }
      update();
      void sendClosings();
    },
    failed: () => {
      for (const { question, op } of taken) {
        replaceClosing(own.url, question.id, op, null);
        ownSends.delete(op);
      }
      update();
    },
  };
}

export function currentQuestion(question: OpenQuestion) {
  return useOpenQuestions
    .getState()
    .allByThread.get(questionThreadKey(question))
    ?.find((item) => item.id === question.id && item.revision === question.revision);
}

/**
 * Sends the change once, since a late retry could undo a later choice on another device. Gives the
 * status Switchboard has now, which can be a closed one.
 */
export async function setQuestionSnooze(
  question: OpenQuestion,
  until: string | null,
  reader: string | null,
) {
  const own = syncAccess();
  // A menu or Undo can outlive its reader or be for an earlier snooze.
  if (
    !own ||
    own.url !== reader ||
    currentQuestion(question)?.snoozedUntil !== question.snoozedUntil
  )
    return "changed";
  const { id, revision } = question;
  const status = until === null ? "open" : "snoozed";
  const response = await request(own, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ v: 1, id, revision, status, until: until ?? undefined }),
  }).catch(() => null);
  const body = response?.status === 200 ? await response.json().catch(() => null) : null;
  if (syncAccess() !== own || !currentQuestion(question)) return "changed";
  if (body?.id !== id || typeof body.status !== "string") {
    void readQuestionsNow();
    // An older Switchboard doesn't know the status. A current one refuses a time that has passed.
    const isOutdated = response?.status === 400 && until !== null && Date.parse(until) > Date.now();
    return isOutdated ? "outdated" : "failed";
  }
  confirmed += 1;
  const { list } = useOpenQuestions.getState();
  const questions = (list?.questions ?? []).flatMap((item) =>
    item.id !== id ? [item] : body.status === status ? [{ ...item, snoozedUntil: until }] : [],
  );
  update({ list: list && { ...list, questions } });
  return body.status as string;
}

/** Closes a question without an answer. Within `delayMs`, the returned function takes it back. */
export function dismissQuestion(question: OpenQuestion, delayMs = 0): () => void {
  const { id, revision } = question;
  const op = newOp();
  // Another window can have taken it just now.
  update();
  const reader = access?.url;
  if (reader === undefined || !currentQuestion(question)) return () => {};
  writeClosing(reader, id, { op, revision, state: "dismissed", at: Date.now() + delayMs });
  update();
  if (delayMs === 0) void sendClosings();
  return () => {
    if (posting.has(op) || readClosing(reader, id)?.state !== "dismissed") return;
    replaceClosing(reader, id, op, null);
    update();
  };
}

function isAnyWindowVisible(): boolean {
  const windows = [
    window,
    ...useThreadPopoutStore.getState().popouts.map((popout) => popout.window),
    ...useSpaceWindowStore.getState().windows.map((entry) => entry.window),
  ];
  return windows.some((view) => !view.closed && view.document.visibilityState === "visible");
}

/** Reads while voice runs or a window can be seen. One reader serves every pane and pop-out of this page. */
export function startOpenQuestionReads(voiceRunning: () => boolean): () => void {
  const tick = () => {
    const own = syncAccess();
    // A snooze ends on time also while Switchboard doesn't answer.
    update();
    if (own !== null && (voiceRunning() || isAnyWindowVisible()))
      void readOnce(own).then(sendClosings);
  };
  tick();
  const timer = setInterval(tick, POLL_MS);
  const stopAccess = subscribeReaderAccess(tick);
  document.addEventListener("visibilitychange", tick);
  const onStorage = (event: StorageEvent) => {
    const change = readClosingEvent(event);
    if (change === null) return;
    if (change.reader === access?.url) noteOver(change.id, change.before);
    update();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    clearInterval(timer);
    stopAccess();
    document.removeEventListener("visibilitychange", tick);
    window.removeEventListener("storage", onStorage);
  };
}

const NO_QUESTIONS: readonly OpenQuestion[] = [];

export const useAllThreadQuestions = (key: string | null): readonly OpenQuestion[] =>
  useOpenQuestions((state) =>
    key === null ? NO_QUESTIONS : (state.allByThread.get(key) ?? NO_QUESTIONS),
  );
export const useThreadQuestions = (threadKey: string | null): readonly OpenQuestion[] =>
  useOpenQuestions((state) =>
    threadKey === null ? NO_QUESTIONS : (state.byThread.get(threadKey) ?? NO_QUESTIONS),
  );
export const readThreadQuestions = (threadKey: string): readonly OpenQuestion[] =>
  useOpenQuestions.getState().byThread.get(threadKey) ?? NO_QUESTIONS;
