/** Which thread group sits inside which, shared beside the Spaces in a document of its own. */
export interface GroupLinksDocument {
  readonly version: 1;
  /** The outer group of each inner one, by group id. Two levels deep. */
  readonly outer: Readonly<Record<string, string>>;
}

export const MAX_GROUP_LINKS = 200;

/** Reject a damaged document as a whole, as `parseSpaceSnapshot` does. */
export function parseGroupLinks(value: unknown): GroupLinksDocument | null {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2) return null;
  if (!("version" in value) || value.version !== 1 || !("outer" in value)) return null;
  const { outer } = value;
  if (!outer || typeof outer !== "object" || Array.isArray(outer)) return null;
  const entries = Object.entries(outer);
  if (entries.length > MAX_GROUP_LINKS) return null;
  const inner = new Set(entries.map(([id]) => id));
  const links: Array<[string, string]> = [];
  for (const [id, outerId] of entries) {
    if (id === "" || typeof outerId !== "string" || outerId === "" || inner.has(outerId)) {
      return null;
    }
    links.push([id, outerId]);
  }
  return { version: 1, outer: Object.fromEntries(links) };
}
