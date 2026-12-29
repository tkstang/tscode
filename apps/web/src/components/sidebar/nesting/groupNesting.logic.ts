import type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";
import { MAX_GROUP_LINKS } from "@tscode/shared/mobile-spaces/groupLinks";
export type { GroupLinks } from "@t3tools/client-runtime/state/group-nesting";

/**
 * Custom (tkstang/group-nesting): thread groups inside groups, two levels deep. T3 stores one flat
 * group per thread, so which group an inner one belongs to is kept here, by group id.
 */

/** Reads stored links leniently, and keeps them two levels deep whatever an edit elsewhere left. */
export function decodeGroupLinks(value: unknown): GroupLinks {
  const outer = value && typeof value === "object" && "outer" in value ? value.outer : null;
  if (!outer || typeof outer !== "object" || Array.isArray(outer)) return {};
  const entries = Object.entries(outer).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === "string" && entry[1] !== "" && entry[0] !== entry[1],
  );
  const inner = new Set(entries.map(([id]) => id));
  return Object.fromEntries(entries.filter(([, id]) => !inner.has(id)).slice(-MAX_GROUP_LINKS));
}

export {
  withGroupLink,
  withoutGroupLinkChange,
  liveGroupLinks,
  canPutInside,
} from "@tscode/shared/mobile-spaces/groupLinks";

/**
 * `order`, plus the keys only `full` lists, each before the key it stands before in `full`. The moved
 * rows anchor none, since they would go along with them.
 */
export function withKeysInPlace(
  order: readonly string[],
  full: readonly string[],
  moved: ReadonlySet<string>,
): string[] {
  const known = new Set(order);
  const before = new Map<string, string[]>();
  let waiting: string[] = [];
  for (const key of full) {
    if (!known.has(key)) waiting.push(key);
    else if (!moved.has(key) && waiting.length > 0) {
      before.set(key, waiting);
      waiting = [];
    }
  }
  return [...order.flatMap((key) => [...(before.get(key) ?? []), key]), ...waiting];
}

/** `order` with the items of `siblings` in their new sequence, in the places they hold now. */
export function withSiblingsReordered(
  order: readonly string[],
  siblings: readonly string[],
): string[] {
  const moved = new Set(siblings);
  let next = 0;
  return order.map((key) => (moved.has(key) ? siblings[next++]! : key));
}
