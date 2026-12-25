import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

/** Custom (tkstang/thread-nesting): threads another thread started, listed under it. */
interface NestableThread {
  readonly group?: ThreadGroup | null | undefined;
  readonly pinnedAt?: string | null | undefined;
}

export interface ThreadNest<T> {
  /** Threads it started that wait or work beside it, in its own section. Folding never hides them. */
  readonly busy: readonly T[];
  /** The threads listed under this one, in list order. */
  readonly nested: readonly T[];
  /** More it started, listed in Needs input or Working for now. Its arrow only names how many. */
  readonly away: readonly T[];
}

export interface ThreadNesting<T> {
  /**
   * The sections as given, with every nested thread right after the one it lists under. Those that
   * list in another section are left out.
   */
  readonly sections: ReadonlyArray<readonly T[]>;
  /** By the key of the thread they list under: nested threads that left their own section for it. */
  readonly carried: ReadonlyMap<string, readonly T[]>;
  /** The keys of the `busy` ones of every nest. */
  readonly busyKeys: ReadonlySet<string>;
  /** By the key of the thread they list under. Only threads with something nested have one. */
  readonly nests: ReadonlyMap<string, ThreadNest<T>>;
  /** The key of the thread each nested one lists under. */
  readonly parentKeys: ReadonlyMap<string, string>;
}

const NO_NESTS: ReadonlyMap<string, never> = new Map<string, never>();
const NO_KEYS: ReadonlySet<string> = new Set<string>();

/**
 * Nests each thread under the topmost ancestor of its group, in whichever section that one lists,
 * so nests are one level deep. A pinned thread keeps the place the user gave it. A waiting or
 * working one stays in that section, so it only nests under one that lists there too. Every thread
 * of a section comes back exactly once, there or in `carried`.
 */
export function nestThreads<T extends NestableThread>(input: {
  readonly sections: ReadonlyArray<readonly T[]>;
  /** The same Space's rows in Needs input and Working. */
  readonly away: readonly T[];
  /** Those of them whose section is open, by section. Only these hold nested threads. */
  readonly hosts: ReadonlyArray<readonly T[]>;
  /** Listed threads that others never nest under, by key. */
  readonly holdsNoRows?: ReadonlySet<string>;
  readonly keyOf: (thread: T) => string;
  /** The thread that started this one, by key. Null when none did, or the user detached it. */
  readonly startedBy: (key: string) => string | null;
}): ThreadNesting<T> {
  const { sections, keyOf, startedBy } = input;
  const listed = new Map<
    string,
    {
      readonly section: number;
      readonly group: string | null;
      readonly pinned: boolean;
      readonly keepsPlace: boolean;
    }
  >();
  const list = (threads: readonly T[], section: number) => {
    for (const thread of threads) {
      listed.set(keyOf(thread), {
        section,
        group: thread.group?.id ?? null,
        pinned: thread.pinnedAt != null,
        keepsPlace: section < 0 || thread.pinnedAt != null,
      });
    }
  };
  for (const [index, section] of sections.entries()) list(section, index);
  for (const [index, host] of input.hosts.entries()) list(host, -1 - index);
  const parentKeys = new Map<string, string>();
  for (const thread of input.hosts.flat()) {
    if (thread.pinnedAt != null) continue;
    const key = keyOf(thread);
    const own = listed.get(key);
    const seen = new Set<string>();
    let parent: string | null = null;
    for (let next = startedBy(key); next !== null && !seen.has(next); next = startedBy(next)) {
      if (next === key) {
        parent = null;
        break;
      }
      seen.add(next);
      const ancestor = listed.get(next);
      if (ancestor === undefined || ancestor.section !== own?.section) continue;
      if (ancestor.group !== own.group || input.holdsNoRows?.has(next)) continue;
      parent = next;
      if (ancestor.pinned) break;
    }
    if (parent !== null) parentKeys.set(key, parent);
  }
  const busyKeys = new Set(parentKeys.keys());
  for (const [key, { group, keepsPlace }] of listed) {
    if (keepsPlace) continue;
    const seen = new Set<string>();
    let parent: string | null = null;
    for (let next = startedBy(key); next !== null && !seen.has(next); next = startedBy(next)) {
      // Links that lead back here would nest two threads under each other and list neither.
      if (next === key) {
        parent = null;
        break;
      }
      seen.add(next);
      const ancestor = listed.get(next);
      if (ancestor?.group !== group || input.holdsNoRows?.has(next)) continue;
      parent = next;
      if (ancestor.keepsPlace) break;
    }
    if (parent !== null) parentKeys.set(key, parentKeys.get(parent) ?? parent);
  }
  if (parentKeys.size === 0) {
    return {
      sections,
      carried: NO_NESTS,
      nests: NO_NESTS,
      parentKeys: NO_NESTS,
      busyKeys: NO_KEYS,
    };
  }
  const nests = new Map<string, { busy: T[]; nested: T[]; away: T[] }>();
  for (const thread of [...input.hosts.flat(), ...sections.flat()]) {
    const key = keyOf(thread);
    const parent = parentKeys.get(key);
    if (parent === undefined) continue;
    const nest = nests.get(parent) ?? { busy: [], nested: [], away: [] };
    (busyKeys.has(key) ? nest.busy : nest.nested).push(thread);
    nests.set(parent, nest);
  }
  for (const thread of input.away) {
    if (busyKeys.has(keyOf(thread))) continue;
    const seen = new Set<string>();
    let next = startedBy(keyOf(thread));
    // Past a waiting or working one that shows no count, to one that does.
    const isPassed = (key: string) =>
      !listed.has(key) || ((listed.get(key)?.section ?? 0) < 0 && !nests.get(key)?.nested.length);
    while (next !== null && !seen.has(next) && isPassed(next)) {
      seen.add(next);
      next = startedBy(next);
    }
    if (next !== null) nests.get(parentKeys.get(next) ?? next)?.away.push(thread);
  }
  const sectionOf = (key: string) => listed.get(key)?.section;
  const carried = new Map<string, readonly T[]>();
  for (const [key, { nested }] of nests) {
    const fromElsewhere = nested.filter((thread) => sectionOf(keyOf(thread)) !== sectionOf(key));
    if (fromElsewhere.length > 0) carried.set(key, fromElsewhere);
  }
  return {
    sections: sections.map((section, index) =>
      section.flatMap((thread) => {
        const key = keyOf(thread);
        if (parentKeys.has(key)) return [];
        const nested = nests.get(key)?.nested ?? [];
        return [thread, ...nested.filter((row) => sectionOf(keyOf(row)) === index)];
      }),
    ),
    carried,
    nests,
    parentKeys,
    busyKeys,
  };
}

/** `rows` of a section, with what lists under each right after it, also from another section. */
export function withNestedBeside<T>(
  { nests, busyKeys, carried }: Pick<ThreadNesting<T>, "nests" | "busyKeys" | "carried">,
  rows: readonly T[],
  keyOf: (thread: T) => string,
): readonly T[] {
  if (carried.size === 0 && busyKeys.size === 0) return rows;
  return rows.flatMap((row) => {
    const key = keyOf(row);
    if (busyKeys.has(key)) return [];
    return [row, ...(nests.get(key)?.busy ?? []), ...(carried.get(key) ?? [])];
  });
}

/**
 * Whether a listed row is drawn: not under a folded parent or in a collapsed group. The open
 * thread always is, with the parent it lists under, and so is one that waits or works.
 */
export function isRowShown(input: {
  readonly key: string;
  readonly openThreadKey: string | null;
  readonly parentKeys: ReadonlyMap<string, string>;
  readonly busyKeys: ReadonlySet<string>;
  readonly groupCollapsed: boolean;
  readonly isUnfolded: (parentKey: string) => boolean;
}): boolean {
  const { key, openThreadKey, parentKeys } = input;
  if (key === openThreadKey || input.busyKeys.has(key)) return true;
  const parent = parentKeys.get(key);
  if (input.groupCollapsed) {
    return parent === undefined && openThreadKey !== null && parentKeys.get(openThreadKey) === key;
  }
  return parent === undefined || input.isUnfolded(parent);
}

export interface NestingSettings {
  readonly enabled: boolean;
  /** Threads whose nested ones show. The rest are folded. */
  readonly unfolded: readonly string[];
  /** Nested threads the user lists on their own on this device. */
  readonly detached: readonly string[];
  /** Threads the user put under another on this device, by key. This wins over who started them. */
  readonly placed: Readonly<Record<string, string>>;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

/** Reads stored settings field by field, so one bad value never resets the others. */
export function decodeNestingSettings(stored: unknown): NestingSettings {
  const { enabled, unfolded, detached, placed } =
    typeof stored === "object" && stored !== null
      ? (stored as Partial<Record<keyof NestingSettings, unknown>>)
      : {};
  return {
    enabled: typeof enabled === "boolean" ? enabled : true,
    unfolded: strings(unfolded),
    detached: strings(detached),
    placed: Object.fromEntries(
      typeof placed === "object" && placed !== null && !Array.isArray(placed)
        ? Object.entries(placed).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          )
        : [],
    ),
  };
}

/** What started each thread, by key. Null means the server recorded nothing, which is final. */
export type LaunchLinks = Readonly<Record<string, string | null>>;

export function decodeLaunchLinks(stored: unknown): LaunchLinks {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  return Object.fromEntries(
    Object.entries(stored).filter(([, value]) => value === null || typeof value === "string"),
  );
}
