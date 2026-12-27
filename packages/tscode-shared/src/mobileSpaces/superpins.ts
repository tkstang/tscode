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
