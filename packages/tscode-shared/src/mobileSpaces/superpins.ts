/** A separate document so installed readers can keep their strict Spaces parser. */
export interface SuperpinsDocument {
  readonly version: 1;
  readonly threadKeys: readonly string[];
}

export const MAX_SUPERPINS = 200;

export function parseSuperpins(value: unknown): SuperpinsDocument | null {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2) return null;
  if (!("version" in value) || value.version !== 1 || !("threadKeys" in value)) return null;
  const { threadKeys } = value;
  if (!Array.isArray(threadKeys) || threadKeys.length > MAX_SUPERPINS) return null;
  const keys = new Set<string>();
  for (const key of threadKeys) {
    if (
      typeof key !== "string" ||
      key !== key.trim() ||
      !/^[^:]+:.+$/s.test(key) ||
      keys.has(key)
    ) {
      return null;
    }
    keys.add(key);
  }
  return { version: 1, threadKeys: [...keys] };
}

// Rows compare by identity, so a thread keeps its copy until the thread itself changes.
const unpinned = new WeakMap<object, object>();

/** A thread is superpinned or pinned, never both, though another client can still pin a superpin. */
export function withoutServerPins<
  T extends {
    readonly environmentId: string;
    readonly id: string;
    readonly pinnedAt?: string | null | undefined;
  },
>(threads: readonly T[], superpins: ReadonlySet<string>): readonly T[] {
  if (!superpins.size) return threads;
  return threads.map((thread) => {
    if (thread.pinnedAt == null || !superpins.has(`${thread.environmentId}:${thread.id}`))
      return thread;
    const row = (unpinned.get(thread) as T | undefined) ?? {
      ...thread,
      pinnedAt: null,
      pinOrderKey: null,
    };
    unpinned.set(thread, row);
    return row;
  });
}

/** Restore a removed key before the first surviving successor, even after other edits. */
export function placeSuperpin(keys: readonly string[], key: string, before?: readonly string[]) {
  if (keys.includes(key)) return keys;
  const after = before?.slice(before.indexOf(key) + 1);
  const index = after ? keys.findIndex((k) => after.includes(k)) : -1;
  const next = [...keys];
  next.splice(index < 0 ? keys.length : index, 0, key);
  return next;
}
