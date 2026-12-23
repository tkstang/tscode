import type { ThreadGroup } from "@t3tools/contracts";

/** Custom (tkstang/thread-nesting): threads another thread started, listed under it. */
interface NestableThread {
  readonly group?: ThreadGroup | null | undefined;
  readonly pinnedAt?: string | null | undefined;
}

export interface ThreadNest<T> {
  /** The threads listed under this one, in list order. */
  readonly nested: readonly T[];
  /** More it started, listed in Needs input or Working for now. They only color its count. */
  readonly away: readonly T[];
}

export interface ThreadNesting<T> {
  /** The sections as given, with every nested thread right after the one it lists under. */
  readonly sections: ReadonlyArray<readonly T[]>;
  /** By the key of the thread they list under. Only threads with something nested have one. */
  readonly nests: ReadonlyMap<string, ThreadNest<T>>;
  /** The key of the thread each nested one lists under. */
  readonly parentKeys: ReadonlyMap<string, string>;
}

const NO_NESTS: ReadonlyMap<string, never> = new Map<string, never>();

/**
 * Nests each thread under the topmost ancestor listed in the same section and group, so nests are
 * one level deep. A pinned thread keeps the place the user gave it. Every thread of a section
 * comes back in that section exactly once.
 */
export function nestThreads<T extends NestableThread>(input: {
  readonly sections: ReadonlyArray<readonly T[]>;
  /** The same Space's rows in Needs input and Working. */
  readonly away: readonly T[];
  /** Listed threads that others never nest under, by key. */
  readonly holdsNoRows?: ReadonlySet<string>;
  readonly keyOf: (thread: T) => string;
  /** The thread that started this one, by key. Null when none did, or the user detached it. */
  readonly startedBy: (key: string) => string | null;
}): ThreadNesting<T> {
  const { sections, keyOf, startedBy } = input;
  const listed = new Map<string, { readonly place: string; readonly pinned: boolean }>();
  for (const [index, section] of sections.entries()) {
    for (const thread of section) {
      listed.set(keyOf(thread), {
        place: `${index}:${thread.group?.id ?? ""}`,
        pinned: thread.pinnedAt != null,
      });
    }
  }
  const parentKeys = new Map<string, string>();
  for (const [key, { place, pinned }] of listed) {
    if (pinned) continue;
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
      if (ancestor?.place !== place || input.holdsNoRows?.has(next)) continue;
      parent = next;
      if (ancestor.pinned) break;
    }
    if (parent !== null) parentKeys.set(key, parent);
  }
  if (parentKeys.size === 0) return { sections, nests: NO_NESTS, parentKeys: NO_NESTS };
  const nests = new Map<string, { nested: T[]; away: T[] }>();
  for (const thread of sections.flat()) {
    const parent = parentKeys.get(keyOf(thread));
    if (parent === undefined) continue;
    const nest = nests.get(parent);
    if (nest) nest.nested.push(thread);
    else nests.set(parent, { nested: [thread], away: [] });
  }
  for (const thread of input.away) {
    const seen = new Set<string>();
    let next = startedBy(keyOf(thread));
    while (next !== null && !seen.has(next) && !listed.has(next)) {
      seen.add(next);
      next = startedBy(next);
    }
    if (next !== null) nests.get(parentKeys.get(next) ?? next)?.away.push(thread);
  }
  return {
    sections: sections.map((section) =>
      section.flatMap((thread) => {
        const key = keyOf(thread);
        return parentKeys.has(key) ? [] : [thread, ...(nests.get(key)?.nested ?? [])];
      }),
    ),
    nests,
    parentKeys,
  };
}

/**
 * Whether a listed row is drawn: not under a folded parent or in a collapsed group. The open
 * thread always is, with the parent it lists under.
 */
export function isRowShown(input: {
  readonly key: string;
  readonly openThreadKey: string | null;
  readonly parentKeys: ReadonlyMap<string, string>;
  readonly groupCollapsed: boolean;
  readonly isUnfolded: (parentKey: string) => boolean;
}): boolean {
  const { key, openThreadKey, parentKeys } = input;
  if (key === openThreadKey) return true;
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
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

/** Reads stored settings field by field, so one bad value never resets the others. */
export function decodeNestingSettings(stored: unknown): NestingSettings {
  const { enabled, unfolded, detached } =
    typeof stored === "object" && stored !== null
      ? (stored as Partial<Record<keyof NestingSettings, unknown>>)
      : {};
  return {
    enabled: typeof enabled === "boolean" ? enabled : true,
    unfolded: strings(unfolded),
    detached: strings(detached),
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
