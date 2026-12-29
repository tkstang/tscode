/** Only choices made by hand. Folds, display settings and recorded links belong to the reader. */
export interface ThreadNests {
  readonly placed: Readonly<Record<string, string>>;
  readonly detached: readonly string[];
}

/** A scoped parent key, "detached" or "cleared" (use the recorded link again). */
export interface NestEntry {
  readonly choice: string;
  readonly at: number;
  readonly by: string;
}

export interface ThreadNestsDocument {
  readonly version: 1;
  readonly entries: Readonly<Record<string, NestEntry>>;
}

export const MAX_THREAD_NESTS = 2000;
export const emptyNests: ThreadNestsDocument = { version: 1, entries: {} };

const scoped = (key: unknown): key is string =>
  typeof key === "string" && key === key.trim() && /^[^:]+:.+$/s.test(key);

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseThreadNests(value: unknown): ThreadNestsDocument | null {
  if (
    !record(value) ||
    Object.keys(value).length !== 2 ||
    value.version !== 1 ||
    !record(value.entries)
  )
    return null;
  const entries: Record<string, NestEntry> = {};
  if (Object.keys(value.entries).length > MAX_THREAD_NESTS) return null;
  for (const [key, entry] of Object.entries(value.entries)) {
    if (!scoped(key) || !record(entry) || Object.keys(entry).length !== 3) return null;
    const { choice, at, by } = entry;
    if (choice !== "cleared" && choice !== "detached" && (!scoped(choice) || choice === key))
      return null;
    if (
      typeof at !== "number" ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      typeof by !== "string" ||
      !by ||
      by.length > 128
    )
      return null;
    entries[key] = { choice, at, by };
  }
  return { version: 1, entries };
}

export function nestChoices({ entries }: ThreadNestsDocument): ThreadNests {
  const placed: Record<string, string> = {};
  const detached: string[] = [];
  for (const [child, { choice }] of Object.entries(entries)) {
    if (choice === "detached") detached.push(child);
    else if (choice !== "cleared") placed[child] = choice;
  }
  return { placed, detached };
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// Two windows of one device may stamp different choices in the same millisecond.
const compare = (a: NestEntry, b: NestEntry) =>
  a.at - b.at || order(a.by, b.by) || order(a.choice, b.choice);

export function mergeThreadNests(
  local: ThreadNestsDocument,
  shared: ThreadNestsDocument,
): ThreadNestsDocument {
  const entries = { ...local.entries };
  for (const [child, entry] of Object.entries(shared.entries)) {
    const known = entries[child];
    if (!known || compare(entry, known) > 0) entries[child] = entry;
  }
  return { version: 1, entries };
}

/** Keep eviction outside the merge. It forgets a clear that an offline device may still need. */
export function fitThreadNests(document: ThreadNestsDocument): ThreadNestsDocument | null {
  const all = Object.entries(document.entries);
  const excess = all.length - MAX_THREAD_NESTS;
  if (excess <= 0) return document;
  const cleared = all.filter(([, entry]) => entry.choice === "cleared");
  if (cleared.length < excess) return null;
  cleared.sort(([a, x], [b, y]) => compare(x, y) || order(a, b));
  const entries = { ...document.entries };
  for (const [child] of cleared.slice(0, excess)) delete entries[child];
  return { version: 1, entries };
}

/** Keep the recorded lookup lazy. An unknown link may cost the reader a server request. */
export function effectiveParent<T extends string | null | undefined>(
  key: string,
  placed: Readonly<Record<string, string>> | undefined,
  detached: ReadonlySet<string> | undefined,
  present: (parent: string) => boolean,
  recorded: (key: string) => T,
): string | null | T {
  const parent = placed?.[key];
  if (parent !== undefined && present(parent)) return parent;
  return detached?.has(key) ? null : recorded(key);
}

export interface NestEdit {
  readonly now: number;
  readonly by: string;
}

function stamp(known: NestEntry | undefined, choice: string, { now, by }: NestEdit): NestEntry {
  return { choice, at: Math.max(now, (known?.at ?? -1) + 1), by };
}

/** Older builds trim to 500. Only a choice they still have can be a new edit. */
export function importThreadNests(
  local: ThreadNestsDocument | null,
  old: ThreadNests,
  edit: NestEdit,
): ThreadNestsDocument {
  const entries = { ...local?.entries };
  const add = (child: string, choice: string) => {
    const known = entries[child];
    if (scoped(child) && known?.choice !== choice)
      entries[child] = stamp(known, choice, local ? edit : { ...edit, now: 0 });
  };
  for (const child of old.detached) add(child, "detached");
  for (const [child, parent] of Object.entries(old.placed))
    if (scoped(parent) && parent !== child) add(child, parent);
  return { version: 1, entries };
}

export function clearDeletedNests(
  document: ThreadNestsDocument,
  deleted: (key: string) => boolean,
  edit: NestEdit,
): ThreadNestsDocument {
  const entries = { ...document.entries };
  for (const [child, entry] of Object.entries(entries)) {
    if (entry.choice !== "cleared" && (deleted(child) || deleted(entry.choice)))
      entries[child] = stamp(entry, "cleared", edit);
  }
  return { version: 1, entries };
}

export function withThreadNest(
  document: ThreadNestsDocument,
  key: string,
  choice: string,
  edit: NestEdit,
  links?: Readonly<Record<string, string | null>>,
): ThreadNestsDocument {
  const current = document.entries[key];
  if (current?.choice === choice && !links) return document;
  const entries = { ...document.entries };
  if (current?.choice !== choice) entries[key] = stamp(current, choice, edit);
  const reopened = links && reopenNest(entries, key, links, edit);
  if (!reopened && current?.choice === choice) return document;
  return { version: 1, entries };
}

/** Undo or Put back can close a circle. End the newest other placement first. */
function reopenNest(
  entries: Record<string, NestEntry>,
  key: string,
  links: Readonly<Record<string, string | null>>,
  edit: NestEdit,
) {
  const above = (child: string) => {
    const choice = entries[child]?.choice;
    if (choice === "detached") return null;
    return choice && choice !== "cleared" ? choice : (links[child] ?? null);
  };
  let reopened = false;
  for (;;) {
    const others = new Set<string>();
    let parent = above(key);
    let last;
    let newest: string | undefined;
    while (parent !== null && parent !== key && !others.has(parent)) {
      others.add(parent);
      last = parent;
      const entry = entries[parent];
      if (entry && entry.choice !== "cleared" && (!newest || compare(entry, entries[newest]!) > 0))
        newest = parent;
      parent = above(parent);
    }
    if (parent !== key || last === undefined) return reopened;
    reopened = true;
    const end = newest ?? last;
    entries[end] = stamp(entries[end], newest ? "cleared" : "detached", edit);
  }
}
