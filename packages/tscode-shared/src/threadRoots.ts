// A view follows starters only as far as its own roots. Cache the answer along each path so
// even a long chain is walked once. A provisional null also ends cycles.
export function threadRoots(
  keys: Iterable<string>,
  rootOf: (key: string) => string | undefined,
  startedBy: (key: string) => string | null | undefined,
) {
  const known = new Map<string, string | null>();
  const unknown = new Set<string>();
  const roots = new Map<string, string>();
  for (const key of keys) {
    const path: string[] = [];
    let next: string | null = key;
    while (next !== null && rootOf(next) === undefined && !known.has(next)) {
      known.set(next, null);
      path.push(next);
      const starter = startedBy(next);
      if (starter === undefined) unknown.add(next);
      next = starter ?? null;
    }
    const root = next === null ? null : (rootOf(next) ?? known.get(next) ?? null);
    for (const passed of path) known.set(passed, root);
    if (root !== null) roots.set(key, root);
  }
  return { roots, unknown };
}
