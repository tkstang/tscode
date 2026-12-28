// Custom (tkstang/needs-you-panel): the questions the user is done with, until Switchboard has them
// closed too. One storage entry each, always read from storage, so windows can't undo each other.
import { randomUUID } from "../lib/utils";

const PREFIX = "tkstang:needs-you:closing:v1:";
/** Switchboard forgets a closed question after 30 days, and an unreachable one can wait that long. */
const MAX_AGE_MS = 30 * 24 * 60 * 60_000;
/** Longer than a send can take, so that a window that closed mid-send gives its question back. */
const SENDING_MS = 5 * 60_000;

export interface Closing {
  /** Of this one act. An answer to an earlier one must not touch a later one. */
  readonly op: string;
  readonly revision: number;
  /**
   * - sending: its answer is on the way to the thread. Nothing is closed yet.
   * - answered, dismissed: to tell Switchboard.
   * - closed: Switchboard has it. Kept until its list says so too.
   * - rejected: this revision can't be closed. Kept until the list was read again.
   */
  readonly state: "sending" | "answered" | "dismissed" | "closed" | "rejected";
  readonly answer?: string;
  /** In ms: since when it is in this state, or not before when to tell Switchboard. */
  readonly at: number;
}

export type Closings = Readonly<Record<string, Closing>>;

/** What storage refused, which counts in this window until another one closes the question. */
const unsaved = new Map<
  string,
  { readonly closing: Closing | null; readonly over: string | null }
>();

const STATES: readonly unknown[] = ["sending", "answered", "dismissed", "closed", "rejected"];

function parseClosing(raw: string | null): Closing | null {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<Closing> | null;
    return typeof value?.op === "string" &&
      typeof value.revision === "number" &&
      typeof value.at === "number" &&
      STATES.includes(value.state) &&
      value.at > Date.now() - (value.state === "sending" ? SENDING_MS : MAX_AGE_MS)
      ? (value as Closing)
      : null;
  } catch {
    return null;
  }
}

/**
 * Whether an answer that went out takes the place of another act's entry. Only a newer revision, or
 * one that is answered or closed already, stays.
 */
export const answerOutranks = (
  answer: Pick<Closing, "op" | "revision">,
  entry: Closing | null,
): boolean =>
  entry === null ||
  entry.op === answer.op ||
  entry.revision < answer.revision ||
  (entry.revision === answer.revision &&
    (entry.state === "sending" || entry.state === "dismissed"));

// An address has no spaces. A question belongs to one Switchboard, and is closed there and nowhere else.
const keyOf = (reader: string, id: string) => `${PREFIX}${reader} ${id}`;

function readKey(key: string): Closing | null {
  const own = unsaved.get(key);
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return own?.closing ?? null;
  }
  const stored = parseClosing(raw);
  if (own === undefined) return stored;
  // What it lies over can run out, or be cleared by a window that never saw this one.
  if (own.over === raw || stored === null) return own.closing;
  if (own.closing?.state === "answered" && answerOutranks(own.closing, stored)) return own.closing;
  unsaved.delete(key);
  return stored;
}

function writeKey(key: string, closing: Closing | null): void {
  let over: string | null = null;
  try {
    over = window.localStorage.getItem(key);
    if (closing === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(closing));
    unsaved.delete(key);
  } catch {
    unsaved.set(key, { closing, over });
  }
}

export const readClosing = (reader: string, id: string) => readKey(keyOf(reader, id));
export const writeClosing = (reader: string, id: string, closing: Closing | null) =>
  writeKey(keyOf(reader, id), closing);

/** All of one Switchboard's, by question. */
export function readClosings(reader: string): Closings {
  const keys = new Set(unsaved.keys());
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(PREFIX)) keys.add(key);
    }
  } catch {
    // Only what this window holds, then.
  }
  const start = keyOf(reader, "");
  return Object.fromEntries(
    [...keys].flatMap((key) => {
      const closing = readKey(key);
      // Too old to count, or taken back.
      if (closing === null) writeKey(key, null);
      return closing === null || !key.startsWith(start) ? [] : [[key.slice(start.length), closing]];
    }),
  );
}

/** Changes the entry only while it is still this act's. */
export function replaceClosing(
  reader: string,
  id: string,
  op: string,
  change: Partial<Closing> | null,
): void {
  const own = readClosing(reader, id);
  if (own?.op !== op) return;
  writeClosing(reader, id, change === null ? null : { ...own, ...change });
}

/** What another window did to an entry, or null when the event is about something else. */
export function readClosingEvent({ key, oldValue }: StorageEvent) {
  if (key === null) return { reader: "", id: "", before: null };
  if (!key.startsWith(PREFIX)) return null;
  const [reader = "", id = ""] = key.slice(PREFIX.length).split(" ");
  return { reader, id, before: parseClosing(oldValue) };
}
export const newOp = randomUUID;
