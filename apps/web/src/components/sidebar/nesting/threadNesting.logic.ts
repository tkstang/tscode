import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

/** Custom (tkstang/thread-nesting): threads another thread started, listed under it. */
interface NestableThread {
  readonly group?: ThreadGroup | null | undefined;
  readonly pinnedAt?: string | null | undefined;
}

export interface ThreadNest<T> {
  /** Threads it started that wait or work as it does, under its row there. Never folded. */
  readonly busy: readonly T[];
  /** The quiet threads under this one, in its place in the list, in list order. */
  readonly nested: readonly T[];
  /** More it started, in Needs input or Working for now. Its arrow only names how many. */
  readonly away: readonly T[];
}

export interface ThreadNesting<T> {
  /**
   * The sections as given, with every nested thread right after the one it lists under. Those that
   * list in another section are left out, and so are the `away` ones that nothing nests under.
   */
  readonly sections: ReadonlyArray<readonly T[]>;
  /** By the key of the thread they list under: nested threads that left their own section for it. */
  readonly carried: ReadonlyMap<string, readonly T[]>;
  /** The keys of the `busy` ones of every nest. */
  readonly busyKeys: ReadonlySet<string>;
  /** Threads in Needs input or Working that also keep a row in their place, for what is under it. */
  readonly keptKeys: ReadonlySet<string>;
  /** By the key of the thread they list under. Only threads with something nested have one. */
  readonly nests: ReadonlyMap<string, ThreadNest<T>>;
  /** The key of the thread each nested one lists under. */
  readonly parentKeys: ReadonlyMap<string, string>;
}

/**
 * Nests each quiet thread under the topmost ancestor of its group, at that one's place, where one
 * that waits or works then keeps a row. Those that wait or work only nest in their own section, and
 * pinned ones never. Every quiet thread comes back exactly once, in `sections` or in `carried`.
 */
export function nestThreads<T extends NestableThread>(input: {
  /** With the `away` threads that belong there, at their places. */
  readonly sections: ReadonlyArray<readonly T[]>;
  /** The same Space's rows in Needs input and Working. */
  readonly away: readonly T[];
  /** Those of them whose section is open, by section. Only there do they nest. */
  readonly hosts: ReadonlyArray<readonly T[]>;
  /** Listed threads that others never nest under, by key. */
  readonly holdsNoRows?: ReadonlySet<string>;
  readonly keyOf: (thread: T) => string;
  /** The thread that started this one, by key. Null when none did, or the user detached it. */
  readonly startedBy: (key: string) => string | null;
  /** Custom (tkstang/metas-view): threads of different families never nest, whatever their group. */
  readonly familyOf?: ((thread: T) => string | undefined) | undefined;
}): ThreadNesting<T> {
  const { keyOf, startedBy } = input;
  /** The topmost thread of `rows` that started this one, and that it can list under. */
  const parentIn = (rows: ReadonlyMap<string, T>, key: string, thread: T): string | null => {
    if (thread.pinnedAt != null) return null;
    const seen = new Set<string>();
    let parent: string | null = null;
    for (let next = startedBy(key); next !== null && !seen.has(next); next = startedBy(next)) {
      // Links that lead back here would nest two threads under each other and list neither.
      if (next === key) return null;
      seen.add(next);
      const ancestor = rows.get(next);
      if (ancestor === undefined || (ancestor.group?.id ?? null) !== (thread.group?.id ?? null))
        continue;
      if (input.familyOf && input.familyOf(ancestor) !== input.familyOf(thread)) continue;
      if (input.holdsNoRows?.has(next)) continue;
      parent = next;
      if (ancestor.pinnedAt != null) break;
    }
    return parent;
  };
  const byKey = (threads: readonly T[]) =>
    new Map(threads.map((thread) => [keyOf(thread), thread] as const));
  const awayKeys = new Set(input.away.map(keyOf));
  const parentKeys = new Map<string, string>();
  const nests = new Map<string, { busy: T[]; nested: T[]; away: T[] }>();
  const nestUnder = (parent: string, kind: "busy" | "nested", key: string, thread: T) => {
    const nest = nests.get(parent) ?? { busy: [], nested: [], away: [] };
    nest[kind].push(thread);
    nests.set(parent, nest);
    parentKeys.set(key, parent);
  };
  for (const host of input.hosts) {
    const rows = byKey(host);
    for (const [key, thread] of rows) {
      const parent = parentIn(rows, key, thread);
      if (parent !== null) nestUnder(parent, "busy", key, thread);
    }
  }
  const busyKeys = new Set(parentKeys.keys());
  const listed = byKey(input.sections.flat());
  for (const [key, thread] of listed) {
    if (awayKeys.has(key)) continue;
    const parent = parentIn(listed, key, thread);
    if (parent !== null) nestUnder(parent, "nested", key, thread);
  }
  const holdsQuiet = (key: string) => (nests.get(key)?.nested.length ?? 0) > 0;
  const keptKeys = new Set([...awayKeys].filter((key) => listed.has(key) && holdsQuiet(key)));
  for (const thread of input.away) {
    const seen = new Set<string>();
    let next = startedBy(keyOf(thread));
    // Past one that has no row in its place, to one that shows a count.
    while (next !== null && !seen.has(next) && (!listed.has(next) || awayKeys.has(next))) {
      if (keptKeys.has(next)) break;
      seen.add(next);
      next = startedBy(next);
    }
    if (next !== null) nests.get(parentKeys.get(next) ?? next)?.away.push(thread);
  }
  const sectionOf = new Map(
    input.sections.flatMap((section, index) =>
      section.map((thread) => [keyOf(thread), index] as const),
    ),
  );
  const carried = new Map<string, readonly T[]>();
  for (const [key, { nested }] of nests) {
    const fromElsewhere = nested.filter(
      (thread) => sectionOf.get(keyOf(thread)) !== sectionOf.get(key),
    );
    if (fromElsewhere.length > 0) carried.set(key, fromElsewhere);
  }
  return {
    sections: input.sections.map((section, index) =>
      section.flatMap((thread) => {
        const key = keyOf(thread);
        if (awayKeys.has(key) ? !keptKeys.has(key) : parentKeys.has(key)) return [];
        const nested = nests.get(key)?.nested ?? [];
        return [thread, ...nested.filter((row) => sectionOf.get(keyOf(row)) === index)];
      }),
    ),
    carried,
    nests,
    parentKeys,
    busyKeys,
    keptKeys,
  };
}

/** `rows` of a section, with the ones each row carries from another section right after it. */
export function withCarriedRows<T>(
  { carried }: Pick<ThreadNesting<T>, "carried">,
  rows: readonly T[],
  keyOf: (thread: T) => string,
): readonly T[] {
  if (carried.size === 0) return rows;
  return rows.flatMap((row) => [row, ...(carried.get(keyOf(row)) ?? [])]);
}

/** `rows` of Needs input or Working, with the busy ones that list under another after it. */
export function withBusyRows<T>(
  { nests, busyKeys }: Pick<ThreadNesting<T>, "nests" | "busyKeys">,
  rows: readonly T[],
  keyOf: (thread: T) => string,
): readonly T[] {
  if (busyKeys.size === 0) return rows;
  return rows.flatMap((row) => {
    const key = keyOf(row);
    return busyKeys.has(key) ? [] : [row, ...(nests.get(key)?.busy ?? [])];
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
