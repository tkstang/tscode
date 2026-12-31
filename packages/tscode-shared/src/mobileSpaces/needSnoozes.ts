import * as Equal from "effect/Equal";

/** Keys are kind:id. Only the owning kind interprets the choice. */
export interface NeedSnoozeEntry {
  readonly at: number;
  readonly by: string;
  readonly choice: unknown;
}

export interface NeedSnoozes {
  readonly version: 1;
  readonly entries: Readonly<Record<string, NeedSnoozeEntry>>;
}

export const emptyNeedSnoozes: NeedSnoozes = { version: 1, entries: {} };
const limit = 2000;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const instant = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= 8640000000000000;

export function parseNeedSnoozes(value: unknown): NeedSnoozes | null {
  if (
    !record(value) ||
    Object.keys(value).length !== 2 ||
    value.version !== 1 ||
    !record(value.entries) ||
    Object.keys(value.entries).length > limit
  )
    return null;
  const entries: Record<string, NeedSnoozeEntry> = {};
  for (const [key, entry] of Object.entries(value.entries)) {
    if (
      !/^[^:]+:.+$/su.test(key) ||
      !record(entry) ||
      Object.keys(entry).length !== 3 ||
      !Object.hasOwn(entry, "choice")
    )
      return null;
    const { at, by, choice } = entry;
    if (!instant(at) || typeof by !== "string" || !by || by.length > 128) return null;
    if (key.startsWith("space:") && choice !== null && !instant(choice)) return null;
    entries[key] = { at, by, choice };
  }
  return { version: 1, entries };
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const compare = (a: NeedSnoozeEntry, b: NeedSnoozeEntry) =>
  a.at - b.at || order(a.by, b.by) || order(JSON.stringify(a.choice), JSON.stringify(b.choice));

export function mergeNeedSnoozes(local: NeedSnoozes, shared: NeedSnoozes): NeedSnoozes {
  const entries = { ...local.entries };
  for (const [key, entry] of Object.entries(shared.entries)) {
    const known = entries[key];
    if (!known || compare(entry, known) > 0) entries[key] = entry;
  }
  return { version: 1, entries };
}

/** A stale Mac can resurrect a forgotten clear. Make room only when necessary. */
export function fitNeedSnoozes(doc: NeedSnoozes, now: number): NeedSnoozes | null {
  const all = Object.entries(doc.entries);
  const excess = all.length - limit;
  if (excess <= 0) return doc;
  const threads = activeThreadChoices(doc, now);
  const removable = all.filter(
    ([key, { choice, at }]) =>
      (key.startsWith("thread:") && !!threadChoice(choice) && !threads.has(key.slice(7))) ||
      ((key.startsWith("thread:") || key.startsWith("space:")) &&
        (instant(choice) ? choice <= now : choice === null && at < now - 30 * 86400000)),
  );
  if (removable.length < excess) return null;
  removable.sort(([a, x], [b, y]) => compare(x, y) || order(a, b));
  const entries = { ...doc.entries };
  for (const [key] of removable.slice(0, excess)) delete entries[key];
  return { version: 1, entries };
}

export interface NeedEdit {
  readonly key: string;
  readonly choice: unknown;
  /** What the choice was made from: a newer one of another device then stays. Without it this one wins. */
  readonly expected?: NeedSnoozeEntry | undefined;
}

/** The document with these choices, and what was written for each. */
export function applyNeedEdits(
  document: NeedSnoozes,
  edits: readonly NeedEdit[],
  device: string,
  now: number,
) {
  const entries = { ...document.entries };
  const changed = new Map<string, NeedSnoozeEntry>();
  for (const edit of edits) {
    const { key, choice } = edit;
    const prior = entries[key];
    if (
      ("expected" in edit && !Equal.equals(prior, edit.expected)) ||
      (typeof choice === "number" && choice <= now)
    )
      continue;
    const entry = { choice, by: device, at: Math.max(now, (prior?.at ?? 0) + 1) };
    entries[key] = entry;
    changed.set(key, entry);
  }
  return { document: { version: 1, entries } satisfies NeedSnoozes, changed };
}

export function activeSpaceSnoozes(doc: NeedSnoozes, now: number) {
  const active = new Map<string, number>();
  for (const [key, { choice }] of Object.entries(doc.entries)) {
    if (key.startsWith("space:") && instant(choice) && choice > now)
      active.set(key.slice(6), choice);
  }
  return active;
}

// A second action can cover a new request without moving the deadline of the first.
export interface ThreadChoice {
  readonly holds: Readonly<Record<string, number>>;
  readonly awake?: { readonly through: number; readonly until: number };
}

export function threadChoice(choice: unknown): ThreadChoice | undefined {
  if (!record(choice) || !record(choice.holds) || !Object.values(choice.holds).every(instant))
    return;
  const awake = choice.awake;
  if (awake !== undefined && !(record(awake) && instant(awake.through) && instant(awake.until)))
    return;
  return choice as unknown as ThreadChoice;
}

export function activeThreadChoice(choice: ThreadChoice, now: number): ThreadChoice | null {
  const awake = choice.awake && choice.awake.until > now ? choice.awake : undefined;
  const holds = Object.entries(choice.holds).filter(([, until]) => until > now);
  return awake || holds.length
    ? { holds: Object.fromEntries(holds), ...(awake ? { awake } : {}) }
    : null;
}

export function activeThreadChoices(doc: NeedSnoozes, now: number) {
  const active = new Map<string, ThreadChoice>();
  for (const [key, entry] of Object.entries(doc.entries)) {
    if (!key.startsWith("thread:")) continue;
    const choice = threadChoice(entry.choice);
    const current = choice && activeThreadChoice(choice, now);
    if (current) active.set(key.slice(7), current);
  }
  return active;
}
