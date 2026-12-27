// Custom (tkstang/every-space): here and not in @tscode/shared, because the phone's list in T3's
// threadListLayout.ts needs it (mobileSpaceRows.ts).
export interface SpaceRow {
  readonly environmentId: string;
  readonly projectId: string;
  readonly group?: { readonly id: string } | null | undefined;
  /** A thread shell's id. Without it (or `threadId`), only project and group membership apply. */
  readonly id?: string;
  /** A draft's thread id, which the thread keeps when it is sent. */
  readonly threadId?: string;
}

/**
 * A section's rows in the held Space, then the rows it leaves out that list in the same section in
 * another Space: grouped by the first Space that lists them, in Space order (rows in no Space
 * last), each group newest send first as `everySpace` lists them.
 */
export function appendEverySpaceRows<T extends SpaceRow>(input: {
  /** The section as the held Space lists it. */
  readonly listed: readonly T[];
  /** The same section across every Space, newest send first. */
  readonly everySpace: readonly T[];
  /** Every row the held Space lists, in any section, which must not list twice. */
  readonly shownKeys: ReadonlySet<string>;
  /** Rows the filters take out of every Space. */
  readonly filteredKeys: ReadonlySet<string>;
  readonly keyOf: (row: T) => string;
  /** Each Space's membership, in Space order. */
  readonly memberships: ReadonlyArray<(row: SpaceRow) => boolean>;
}): { readonly rows: readonly T[]; readonly elsewhereKeys: ReadonlySet<string> } {
  const elsewhere = input.everySpace.filter((row) => {
    const key = input.keyOf(row);
    return !input.shownKeys.has(key) && !input.filteredKeys.has(key);
  });
  if (elsewhere.length === 0) return { rows: input.listed, elsewhereKeys: new Set() };
  const rank = (row: T) => {
    const index = input.memberships.findIndex((includes) => includes(row));
    return index < 0 ? input.memberships.length : index;
  };
  const ranked = elsewhere.map((row, at) => ({ row, at, rank: rank(row) }));
  ranked.sort((a, b) => a.rank - b.rank || a.at - b.at);
  const rows = ranked.map((entry) => entry.row);
  return { rows: [...input.listed, ...rows], elsewhereKeys: new Set(rows.map(input.keyOf)) };
}
