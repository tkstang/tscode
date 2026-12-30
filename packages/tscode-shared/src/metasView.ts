// Custom (tkstang/metas-view): which threads belong to a Meta, and the Metas arranged by area,
// project, mission and portfolio. Shared by the sidebar and the phone.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";

import { threadRoots } from "./threadRoots.ts";

export type MetaKind = "area" | "project" | "mission" | "portfolio";
/** The order they list in. */
export const META_KINDS: readonly MetaKind[] = ["area", "project", "mission", "portfolio"];
// A Meta with several parents lists once, under the most specific one.
const PARENT_ORDER: readonly MetaKind[] = ["mission", "project", "area", "portfolio"];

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

/** Every lead above each attached thread. The sidebar's single display parent would miss other leads. */
export function questionMetas(metas: ReadonlyMap<string, MetaEntry>) {
  const attached = new Map<string, ReadonlyMap<string, MetaPlace>>();
  for (const meta of metas.values()) {
    if (!meta.closed) attached.set(meta.id, attachedThreads([meta]));
  }
  const owners = new Map<string, Set<string>>();
  for (const [id, threads] of attached) {
    const above = new Set([id]);
    const leads = new Set<string>();
    for (const next of above) {
      const sessions = attached.get(next);
      if (!sessions) continue;
      for (const [key, { role }] of sessions) if (role === "lead") leads.add(key);
      for (const parent of metas.get(next)!.parents) above.add(parent);
    }
    for (const key of threads.keys()) {
      const all = owners.get(key) ?? new Set<string>();
      for (const lead of leads) all.add(lead);
      owners.set(key, all);
    }
  }
  return owners;
}

/** The kind of Meta that each leading thread leads. */
export function leadKinds(metas: ReadonlyMap<string, MetaEntry>): ReadonlyMap<string, MetaKind> {
  return new Map(
    [...attachedThreads(metas.values())].flatMap(([key, { metaId, role }]) =>
      role === "lead" ? [[key, metas.get(metaId)!.kind] as const] : [],
    ),
  );
}

export const KIND_NAMES: Readonly<Record<MetaKind, string>> = {
  area: "Area",
  project: "Project",
  mission: "Mission",
  portfolio: "Portfolio",
};

/** How the kind can stand beside a name as a word: with these around it, or one between the two. */
export const KIND_WRAPPERS = ["()", "[]", "{}"] as const;
// oxlint-disable-next-line t3code/no-em-dash-copy -- a separator the user can pick for their own names
export const KIND_SEPARATORS = ["-", "\u2014", "\u00b7", "|", "/", ":"] as const;
export type KindStyle = (typeof KIND_WRAPPERS)[number] | (typeof KIND_SEPARATORS)[number];
export const KIND_PLACES = ["after", "before"] as const;
export type KindPlace = (typeof KIND_PLACES)[number];

/** What stands beside the name, with its space: " (Area)" or ": Area" after it, "Area: " before it. */
export function kindWords(kind: MetaKind, style: KindStyle, place: KindPlace): string {
  const name = KIND_NAMES[kind];
  const isBefore = place === "before";
  if (style.length === 2) {
    const wrapped = `${style[0]}${name}${style[1]}`;
    return isBefore ? `${wrapped} ` : ` ${wrapped}`;
  }
  const between = style === ":" ? ": " : ` ${style} `;
  return isBefore ? name + between : between + name;
}

function saidKind(kind: MetaKind) {
  const wrapped = `(?:\\(${kind}\\)|\\[${kind}\\]|\\{${kind}\\})`;
  // oxlint-disable-next-line t3code/no-em-dash-copy -- what the user may have typed
  const between = "(?:\\s+[-\u2013\u2014\u00b7\u2022|/]|:)\\s+";
  return [
    new RegExp(`^(.*\\S)(?:\\s+${wrapped}|${between}${kind})\\s*$`, "isu"),
    new RegExp(`^\\s*(?:${wrapped}\\s+|${kind}${between})(\\S.*)$`, "isu"),
  ];
}
const SAID_KINDS: Readonly<Record<MetaKind, readonly RegExp[]>> = {
  area: saidKind("area"),
  project: saidKind("project"),
  mission: saidKind("mission"),
  portfolio: saidKind("portfolio"),
};
/** "Bakery (Area)" without what the list adds itself. A title that says another kind keeps it. */
export function titleWithoutKind(title: string, kind: MetaKind): string {
  for (const said of SAID_KINDS[kind]) {
    const rest = said.exec(title)?.[1];
    if (rest !== undefined) return rest;
  }
  return title;
}

/**
 * Adds the threads that an attached one started, directly or through others. One with a Meta of its
 * own belongs to that Meta only. `startedBy` answers undefined while that is not known yet: those
 * keys come back in `unknown`, and the threads below them have no place until it is.
 */
export function placeMetaThreads(
  attached: ReadonlyMap<string, MetaPlace>,
  threadKeys: Iterable<string>,
  startedBy: (key: string) => string | null | undefined,
): { readonly places: ReadonlyMap<string, MetaPlace>; readonly unknown: ReadonlySet<string> } {
  const places = new Map(attached);
  const { roots, unknown } = threadRoots(threadKeys, (key) => attached.get(key)?.metaId, startedBy);
  for (const [key, metaId] of roots) {
    if (!attached.has(key)) places.set(key, { metaId, role: "started" });
  }
  return { places, unknown };
}

/** Each open Meta's place in the tree. One with several parents has the most specific. */
function metaTree(metas: ReadonlyMap<string, MetaEntry>) {
  const open = [...metas.values()].filter((meta) => !meta.closed);
  const openIds = new Set(open.map((meta) => meta.id));
  const parentOf = (meta: MetaEntry) =>
    PARENT_ORDER.flatMap((kind) =>
      meta.parents.filter((id) => openIds.has(id) && metas.get(id)?.kind === kind),
    )[0];
  const childrenOf = new Map<string, MetaEntry[]>();
  const roots: MetaEntry[] = [];
  const rootOf = new Map<string, MetaEntry>();
  for (const meta of open) {
    const above = new Set([meta.id]);
    let top = meta;
    let up = parentOf(meta);
    const parent = up;
    for (; up !== undefined && !above.has(up); up = parentOf(top)) {
      above.add(up);
      top = metas.get(up)!;
    }
    // Metas whose parents form a loop have no top, so each lists by itself.
    if (parent === undefined || up !== undefined) {
      roots.push(meta);
      rootOf.set(meta.id, meta);
    } else {
      childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), meta]);
      rootOf.set(meta.id, top);
    }
  }
  return { roots, childrenOf, rootOf };
}

export interface MetaGroup {
  readonly id: string;
  readonly name: string;
}

const META_GROUP = "meta:";
/** A Meta standing in for a thread group. Nothing may save it, or send it to a server. */
export const isMetaGroup = (groupId: string) => groupId.startsWith(META_GROUP);
export const metaGroupId = (metaId: string) => META_GROUP + metaId;

/**
 * The Metas as thread groups, for a list that knows groups only: a Meta without a parent holds its
 * threads and those of the Metas below it. It is a group only when that brings threads together. One
 * that leads itself, alone, stays a row. A Meta below is a group inside it when several work on it.
 */
export function groupMetas(input: {
  readonly metas: ReadonlyMap<string, MetaEntry>;
  readonly places: ReadonlyMap<string, MetaPlace>;
  /** The threads the list could show. */
  readonly threadKeys: ReadonlySet<string>;
}) {
  const { rootOf } = metaTree(input.metas);
  const attached = new Map<string, number>();
  const below = new Set<string>();
  for (const [key, { metaId, role }] of input.places) {
    const root = rootOf.get(metaId);
    if (role === "started" || !root || !input.threadKeys.has(key)) continue;
    attached.set(metaId, (attached.get(metaId) ?? 0) + 1);
    if (root.id !== metaId) below.add(root.id);
  }
  const groups = new Map<string, MetaGroup | null>();
  /** The outer group of each inner one, by group ID. */
  const links: Record<string, string> = {};
  /** Those outer groups, for a list where none of their own threads show. */
  const outers = new Map<string, MetaGroup>();
  const groupOf = (meta: MetaEntry): MetaGroup => ({
    id: metaGroupId(meta.id),
    name: meta.name,
  });
  const isShared = (id: string) => (attached.get(id) ?? 0) > 1;
  for (const root of new Set(rootOf.values())) {
    groups.set(root.id, below.has(root.id) || isShared(root.id) ? groupOf(root) : null);
  }
  for (const [id, root] of rootOf) {
    if (id === root.id) continue;
    const outer = groups.get(root.id) ?? null;
    if (outer === null || !isShared(id)) {
      groups.set(id, outer);
      continue;
    }
    const group = groupOf(input.metas.get(id)!);
    groups.set(id, group);
    links[group.id] = outer.id;
    outers.set(outer.id, outer);
  }
  return { groups, links, outers, rootOf };
}

export interface MetaNode<T> {
  readonly meta: MetaEntry;
  readonly lead: T | null;
  /** Why there is no lead to open: nobody leads it, its thread isn't loaded, or it is left out. */
  readonly leadMissing: "none" | "unloaded" | "hidden" | null;
  readonly children: ReadonlyArray<MetaNode<T>>;
  readonly contributors: readonly T[];
  readonly started: readonly T[];
  /** Something here or below waits on the user. */
  readonly waits: boolean;
  readonly waitsBelow: boolean;
}

export interface MetaSection<T> {
  readonly kind: MetaKind;
  readonly nodes: ReadonlyArray<MetaNode<T>>;
}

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
  const { roots, childrenOf } = metaTree(metas);

  const rowsOf = new Map<string, { key: string; role: MetaRole; thread: T }[]>();
  for (const [key, { metaId, role }] of places) {
    const thread = threads.get(key);
    if (thread === undefined) continue;
    rowsOf.set(metaId, [...(rowsOf.get(metaId) ?? []), { key, role, thread }]);
  }

  type Ranked = MetaNode<T> & { readonly at: number; readonly listed: boolean };
  const byRank = (a: Ranked, b: Ranked) =>
    Number(b.waits) - Number(a.waits) ||
    Number(b.leadMissing !== "none" || b.children.length > 0) -
      Number(a.leadMissing !== "none" || a.children.length > 0) ||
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
    const waitsBelow =
      [...contributors, ...started].some((row) => input.waitingKeys.has(row.key)) ||
      children.some((child) => child.waits);
    return {
      meta,
      lead: leadListed ? lead.thread : null,
      leadMissing: leadListed
        ? null
        : lead
          ? "hidden"
          : meta.sessions.some((session) => session.role === "lead")
            ? "unloaded"
            : "none",
      children,
      contributors: contributors.map((row) => row.thread),
      started: started.map((row) => row.thread),
      waits: (leadListed && input.waitingKeys.has(lead.key)) || waitsBelow,
      waitsBelow,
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
  return META_KINDS.flatMap((kind) => {
    const listed = nodes.filter((node) => node.meta.kind === kind);
    return listed.length > 0 ? [{ kind, nodes: listed }] : [];
  });
}

/** One line for each level above a row. The started threads hang from a dashed one. */
export type MetaRail = "solid" | "dashed";

export type MetaRow<T> =
  | {
      readonly type: "meta-kind";
      readonly key: string;
      readonly kind: MetaKind;
      readonly count?: number;
    }
  | {
      readonly type: "meta";
      readonly key: string;
      readonly node: MetaNode<T>;
      readonly rails: readonly MetaRail[];
      /** How many rows it can open, or 0 without an arrow. */
      readonly below: number;
      readonly unfolded: boolean;
    }
  | {
      readonly type: "meta-thread";
      readonly key: string;
      readonly thread: T;
      readonly role: "contributor" | "started";
      readonly rails: readonly MetaRail[];
    };

/** Started threads alone stay folded, because one Meta can have started many. */
export const startsUnfolded = ({ children, contributors }: MetaNode<unknown>) =>
  children.length + contributors.length > 0;

/** The tree as rows, for a list that shows only what is on screen. */
export function metaRows<T>(
  sections: ReadonlyArray<MetaSection<T>>,
  unfolded: Readonly<Record<string, boolean>>,
  keyOf: (thread: T) => string,
): MetaRow<T>[] {
  const rows: MetaRow<T>[] = [];
  const add = (node: MetaNode<T>, rails: readonly MetaRail[]) => {
    const { meta, children, contributors, started } = node;
    const below = children.length + contributors.length + started.length;
    const chosen = unfolded[meta.id];
    const isOpen = below > 0 && (typeof chosen === "boolean" ? chosen : startsUnfolded(node));
    rows.push({ type: "meta", key: `meta:${meta.id}`, node, rails, below, unfolded: isOpen });
    if (!isOpen) return;
    const inside = [...rails, "solid" as const];
    for (const child of children) add(child, inside);
    const addThreads = (
      threads: readonly T[],
      role: "contributor" | "started",
      own: readonly MetaRail[],
    ) => {
      for (const thread of threads)
        rows.push({
          type: "meta-thread",
          key: `meta:${meta.id}:${keyOf(thread)}`,
          thread,
          role,
          rails: own,
        });
    };
    addThreads(contributors, "contributor", inside);
    addThreads(started, "started", [...rails, "dashed"]);
  };
  for (const { kind, nodes } of sections) {
    rows.push({ type: "meta-kind", key: `meta-kind:${kind}`, kind, count: nodes.length });
    for (const node of nodes) add(node, []);
  }
  return rows;
}

export const META_ARRANGEMENTS = ["metas", "by-meta", "groups"] as const;
export type MetasArrangement = (typeof META_ARRANGEMENTS)[number];

export const KIND_LABELS = ["icon", "word", "none"] as const;
export const KIND_ICON_SIZES = ["small", "medium", "large"] as const;
export type KindIconSize = (typeof KIND_ICON_SIZES)[number];
export const KIND_ICON_COLORS = ["normal", "muted"] as const;
/** The one of these that a stored or picked value is, else the first. */
export const oneOf = <T extends string>(options: readonly [T, ...T[]], value: unknown): T =>
  options.find((option) => option === value) ?? options[0];

/** How a device shows the Metas. */
export interface MetasViewChoices {
  /**
   * "metas" is the tree of Metas. The other two are the thread list with only their threads: with the
   * Metas in place of groups, or in the user's own groups.
   */
  readonly arrangement: MetasArrangement;
  readonly showStarted: boolean;
  /** Metas folded or unfolded by hand, by ID. */
  readonly unfolded: Readonly<Record<string, boolean>>;
  /** What stands beside the name of a thread that leads a Meta, in every view. */
  readonly kindLabel: (typeof KIND_LABELS)[number];
  readonly kindPlace: KindPlace;
  readonly kindStyle: KindStyle;
  readonly kindIconSize: KindIconSize;
  readonly kindIconColor: (typeof KIND_ICON_COLORS)[number];
}

/** Saved choices, with the defaults for whatever is missing or damaged. */
export function decodeMetasView(value: unknown): MetasViewChoices {
  const saved = (typeof value === "object" && value !== null ? value : {}) as Partial<
    Record<keyof MetasViewChoices, unknown>
  >;
  return {
    arrangement:
      META_ARRANGEMENTS.find((arrangement) => arrangement === saved.arrangement) ?? "metas",
    showStarted: saved.showStarted !== false,
    unfolded: Object.fromEntries(
      Object.entries(
        typeof saved.unfolded === "object" &&
          saved.unfolded !== null &&
          !Array.isArray(saved.unfolded)
          ? saved.unfolded
          : {},
      ).filter(([, own]) => typeof own === "boolean"),
    ),
    kindLabel: oneOf(KIND_LABELS, saved.kindLabel),
    kindPlace: oneOf(KIND_PLACES, saved.kindPlace),
    kindStyle: oneOf([...KIND_WRAPPERS, ...KIND_SEPARATORS], saved.kindStyle),
    kindIconSize: KIND_ICON_SIZES.find((size) => size === saved.kindIconSize) ?? "medium",
    kindIconColor: oneOf(KIND_ICON_COLORS, saved.kindIconColor),
  };
}
