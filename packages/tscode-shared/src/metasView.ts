// Custom (tkstang/metas-view): which threads belong to a Meta, and the Metas arranged by area,
// project, mission and portfolio. Shared by the sidebar and the phone.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";

export type MetaKind = "area" | "project" | "mission" | "portfolio";
export type MetaRole = "lead" | "contributor" | "started";

/** What the Metas reader's index says about one Meta. */
export interface MetaEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: MetaKind;
  readonly closed: unknown;
  readonly lastActivityAt: string | null;
  readonly parents: readonly string[];
  readonly sessions: ReadonlyArray<{
    readonly role: "lead" | "contributor";
    readonly since: string;
    readonly threadLink: string | null;
  }>;
}

export interface MetaPlace {
  readonly metaId: string;
  readonly role: MetaRole;
}

function sessionKey(threadLink: string | null): string | null {
  const link = threadLink === null ? null : parseThreadLinkHref(threadLink);
  if (!link || link.environmentId === null) return null;
  return scopedThreadKey({
    environmentId: link.environmentId,
    threadId: link.threadId,
  } satisfies ScopedThreadRef);
}

/** The threads that lead or contribute to an open Meta. A lead wins, then the newest attachment. */
export function attachedThreads(metas: Iterable<MetaEntry>): ReadonlyMap<string, MetaPlace> {
  const found = new Map<string, MetaPlace & { readonly since: number }>();
  for (const meta of metas) {
    if (meta.closed) continue;
    for (const { role, since: at, threadLink } of meta.sessions) {
      const key = sessionKey(threadLink);
      if (key === null) continue;
      const since = Date.parse(at);
      const current = found.get(key);
      if (
        current === undefined ||
        (current.role === role ? since > current.since : role === "lead")
      ) {
        found.set(key, { metaId: meta.id, role, since });
      }
    }
  }
  return found;
}

/**
 * Adds the threads that an attached one started, directly or through others. One with a Meta of its
 * own belongs to that Meta only.
 */
export function placeMetaThreads(
  attached: ReadonlyMap<string, MetaPlace>,
  threadKeys: Iterable<string>,
  startedBy: (key: string) => string | null | undefined,
): ReadonlyMap<string, MetaPlace> {
  const places = new Map(attached);
  for (const key of threadKeys) {
    if (attached.has(key)) continue;
    const seen = new Set([key]);
    for (let next = startedBy(key); next && !seen.has(next); next = startedBy(next)) {
      const starter = attached.get(next);
      if (starter) {
        places.set(key, { metaId: starter.metaId, role: "started" });
        break;
      }
      seen.add(next);
    }
  }
  return places;
}

export interface MetaNode<T> {
  readonly meta: MetaEntry;
  /** Null when no thread leads it, or when this device has not loaded the one that does. */
  readonly lead: T | null;
  readonly hasLead: boolean;
  readonly children: ReadonlyArray<MetaNode<T>>;
  readonly contributors: readonly T[];
  readonly started: readonly T[];
  /** Something here or below waits on the user. */
  readonly waits: boolean;
}

export interface MetaSection<T> {
  readonly kind: MetaKind;
  readonly nodes: ReadonlyArray<MetaNode<T>>;
}

const SECTIONS: readonly MetaKind[] = ["area", "project", "mission", "portfolio"];
// A Meta with several parents lists once, under the most specific one.
const PARENT_ORDER: readonly MetaKind[] = ["mission", "project", "area", "portfolio"];

/** Metas without an open parent, by kind, each with its children and threads. */
export function arrangeMetas<T>(input: {
  readonly metas: ReadonlyMap<string, MetaEntry>;
  readonly places: ReadonlyMap<string, MetaPlace>;
  /** Every loaded thread, by key. */
  readonly threads: ReadonlyMap<string, T>;
  /** The contributors and started threads that may list: open ones, not listed under a parent. */
  readonly openKeys: ReadonlySet<string>;
  readonly waitingKeys: ReadonlySet<string>;
  /** Whether the held Space and the Filters list this thread. */
  readonly includes: (thread: T) => boolean;
  /** Every Space shows, so Metas without a thread do too. */
  readonly everySpace: boolean;
  readonly showStarted: boolean;
  readonly activityOf: (thread: T) => number;
}): ReadonlyArray<MetaSection<T>> {
  const { metas, places, threads } = input;
  const open = [...metas.values()].filter((meta) => !meta.closed);
  const openIds = new Set(open.map((meta) => meta.id));
  const parentOf = (meta: MetaEntry) =>
    PARENT_ORDER.flatMap((kind) =>
      meta.parents.filter((id) => openIds.has(id) && metas.get(id)?.kind === kind),
    )[0];
  const childrenOf = new Map<string, MetaEntry[]>();
  const roots: MetaEntry[] = [];
  for (const meta of open) {
    const above = new Set([meta.id]);
    let up = parentOf(meta);
    const parent = up;
    for (; up !== undefined && !above.has(up); up = parentOf(metas.get(up)!)) above.add(up);
    // Metas whose parents form a loop have no top, so each lists by itself.
    if (parent === undefined || up !== undefined) roots.push(meta);
    else childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), meta]);
  }

  const rowsOf = new Map<string, { key: string; role: MetaRole; thread: T }[]>();
  for (const [key, { metaId, role }] of places) {
    const thread = threads.get(key);
    if (thread === undefined) continue;
    rowsOf.set(metaId, [...(rowsOf.get(metaId) ?? []), { key, role, thread }]);
  }

  type Ranked = MetaNode<T> & { readonly at: number; readonly listed: boolean };
  const byRank = (a: Ranked, b: Ranked) =>
    Number(b.waits) - Number(a.waits) ||
    Number(b.hasLead || b.children.length > 0) - Number(a.hasLead || a.children.length > 0) ||
    b.at - a.at ||
    a.meta.name.localeCompare(b.meta.name);
  const nodeOf = (meta: MetaEntry): Ranked => {
    const rows = rowsOf.get(meta.id) ?? [];
    const lead = rows.find((row) => row.role === "lead");
    const listed = (role: MetaRole) =>
      rows
        .filter((row) => row.role === role && input.openKeys.has(row.key))
        .filter((row) => input.includes(row.thread))
        .sort(
          (a, b) =>
            Number(input.waitingKeys.has(b.key)) - Number(input.waitingKeys.has(a.key)) ||
            input.activityOf(b.thread) - input.activityOf(a.thread),
        );
    const contributors = listed("contributor");
    const started = input.showStarted ? listed("started") : [];
    const children = (childrenOf.get(meta.id) ?? [])
      .map(nodeOf)
      .filter((child) => child.listed)
      .sort(byRank);
    const leadListed = lead !== undefined && input.includes(lead.thread);
    return {
      meta,
      lead: lead?.thread ?? null,
      hasLead: meta.sessions.some((session) => session.role === "lead"),
      children,
      contributors: contributors.map((row) => row.thread),
      started: started.map((row) => row.thread),
      waits:
        (leadListed && input.waitingKeys.has(lead.key)) ||
        [...contributors, ...started].some((row) => input.waitingKeys.has(row.key)) ||
        children.some((child) => child.waits),
      at: lead ? input.activityOf(lead.thread) : Date.parse(meta.lastActivityAt ?? "") || 0,
      listed:
        leadListed ||
        contributors.length + started.length + children.length > 0 ||
        // A lead the Filters or the Space leave out takes its Meta along.
        (input.everySpace && lead === undefined),
    };
  };
  const nodes = roots
    .map(nodeOf)
    .filter((node) => node.listed)
    .sort(byRank);
  return SECTIONS.flatMap((kind) => {
    const listed = nodes.filter((node) => node.meta.kind === kind);
    return listed.length > 0 ? [{ kind, nodes: listed }] : [];
  });
}
