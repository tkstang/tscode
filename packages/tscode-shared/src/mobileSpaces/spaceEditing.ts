/**
 * Editing the same Spaces on several devices (tkstang/edit-spaces): what a device remembers about the
 * shared copies and what it does with each document. No network, storage or stores here.
 */
import * as Equal from "effect/Equal";

import { parseGroupLinks, type GroupLinksDocument } from "./groupLinks.ts";
import type { SidebarSpace, SidebarSpaceSelection } from "./sidebarSpaces.logic.ts";
import { parseSpaceSnapshot, type SpaceSnapshot } from "./snapshot.ts";
import { parseSuperpins, type SuperpinsDocument } from "./superpins.ts";

export interface SpaceContents {
  readonly spaces: SpaceSnapshot;
  readonly groups: GroupLinksDocument;
  readonly superpins: SuperpinsDocument;
}
export type SpaceDocument = keyof SpaceContents;
export const SPACE_DOCUMENTS = ["spaces", "groups", "superpins"] as const;

/** A document as the service has it. */
export interface SharedCopy<T> {
  readonly version: string;
  readonly content: T;
}

export type ProjectGrouping = Pick<SpaceSnapshot, "projectGrouping" | "projectGroupingOverrides">;

/** Written down before the request goes out, so a restart can find out what became of it. */
export interface SpaceSend<K extends SpaceDocument = SpaceDocument> {
  readonly document: K;
  /** The version it replaces, or null for a first copy. */
  readonly version: string | null;
  readonly content: SpaceContents[K];
  readonly id: string;
}

/** Everything a takeover stores, so that one cut short ends the same way. Not the project grouping. */
export interface SpaceTakeover {
  readonly documents: Partial<SpaceContents>;
  /** The copy put aside, coming back as a new edit instead of as what the service has. */
  readonly restore: boolean;
  /** What stays this device's own but is stored in the same places. */
  readonly own: {
    readonly temporary: readonly SidebarSpace[];
    readonly selection: SidebarSpaceSelection | null;
  };
}

/** "unknown" when the service has the document, but nobody can tell what this device last shared. */
export type SharedContents = { readonly [K in SpaceDocument]?: SpaceContents[K] | "unknown" };

export interface EditingRecord {
  /** Stays with the device, also while editing is off. */
  readonly device: string;
  readonly on: boolean;
  readonly endpoint: string;
  /** What this device and the service last agreed on. */
  readonly shared: SharedContents;
  /** The project grouping it last agreed on, apart from the Spaces. Null when that isn't known. */
  readonly grouping: ProjectGrouping | null;
  readonly sent: SpaceSend | null;
  readonly takeover: SpaceTakeover | null;
  /** This device's copies that the user last turned down in a clash. */
  readonly putAside: Partial<SpaceContents> | null;
}

const parsers: { [K in SpaceDocument]: (value: unknown) => SpaceContents[K] | null } = {
  spaces: parseSpaceSnapshot,
  groups: parseGroupLinks,
  superpins: parseSuperpins,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isDocument = (value: unknown): value is SpaceDocument =>
  SPACE_DOCUMENTS.some((name) => name === value);

function areContents(value: unknown): value is Partial<SpaceContents> {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([name, content]) => isDocument(name) && parsers[name](content) !== null,
    )
  );
}

function isSend(value: unknown): value is SpaceSend {
  return (
    isRecord(value) &&
    isDocument(value.document) &&
    (value.version === null || typeof value.version === "string") &&
    typeof value.id === "string" &&
    parsers[value.document](value.content) !== null
  );
}

/** What only the reader of temporary Spaces can tell is checked where that reader is. */
function isTakeover(value: unknown): value is SpaceTakeover {
  return (
    isRecord(value) &&
    areContents(value.documents) &&
    typeof value.restore === "boolean" &&
    isRecord(value.own)
  );
}

/** Null for a damaged record: guessing at a part of it could drop an edit. */
export function parseEditingRecord(value: unknown): EditingRecord | null {
  return isRecord(value) &&
    typeof value.device === "string" &&
    typeof value.on === "boolean" &&
    typeof value.endpoint === "string" &&
    isRecord(value.shared) &&
    areContents(
      Object.fromEntries(
        Object.entries(value.shared).filter(
          ([name, content]) => !(isDocument(name) && content === "unknown"),
        ),
      ),
    ) &&
    (value.grouping === null || isRecord(value.grouping)) &&
    (value.sent === null || isSend(value.sent)) &&
    (value.takeover === null || isTakeover(value.takeover)) &&
    (value.putAside === null || areContents(value.putAside))
    ? (value as unknown as EditingRecord)
    : null;
}

/**
 * What became of a send without an answer. Only the service's list proves that it arrived: the same
 * content can also come from another device.
 */
export function settleSend(
  sent: Pick<SpaceSend, "id" | "version">,
  device: string,
  now: { readonly version: string | null; readonly accepted: readonly string[] },
): "arrived" | "again" | "unknown" {
  if (now.accepted.includes(`${device}.${sent.id}`)) return "arrived";
  return now.version === sent.version ? "again" : "unknown";
}

export type DocumentStep = "nothing" | "send" | "take" | "clash";

/** `own` is "unused" when this device never had one. `now` is undefined when the service has none. */
export function nextStep(input: {
  readonly own: SpaceContents[SpaceDocument] | "unused";
  readonly shared: SpaceContents[SpaceDocument] | "unknown" | undefined;
  readonly now: SpaceContents[SpaceDocument] | undefined;
}): DocumentStep {
  const { own, shared, now } = input;
  if (own === "unused") return now ? "take" : "nothing";
  if (!now) return "send";
  if (Equal.equals(own, now)) return "nothing";
  if (!shared || shared === "unknown") return "clash";
  if (Equal.equals(own, shared)) return "take";
  // The other content is still the one this edit was made on, whatever happened in between.
  return Equal.equals(now, shared) ? "send" : "clash";
}

const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Names every kind of thing that differs, because a choice between the two replaces all of it. */
export function describeDifference(
  mine: Partial<SpaceContents>,
  theirs: Partial<SpaceContents>,
): string {
  const differ = (part: (contents: Partial<SpaceContents>) => unknown) =>
    !Equal.equals(part(mine), part(theirs));
  const [here, there] = [mine, theirs].map(
    (contents) => new Map(contents.spaces?.spaces.map((space) => [space.id, space])),
  ) as [Map<string, SidebarSpace>, Map<string, SidebarSpace>];
  const names = new Set<string>();
  for (const id of new Set([...here.keys(), ...there.keys()])) {
    const [one, other] = [here.get(id), there.get(id)];
    if (!Equal.equals(one, other)) names.add((one ?? other)!.name);
  }
  const both = (ids: Map<string, SidebarSpace>) =>
    [...ids.keys()].filter((id) => here.has(id) && there.has(id));
  const spaces = [...names];
  const parts = [
    ...(spaces.length > 4 ? [...spaces.slice(0, 3), `${spaces.length - 3} more Spaces`] : spaces),
    !Equal.equals(both(here), both(there)) && "the order of Spaces",
    differ(({ spaces: s }) => s && [s.hiddenRules, s.hiddenProjectKeys, s.hiddenThreadKeys]) &&
      "hidden items",
    differ(({ spaces: s }) => s?.automationsSpaceEnabled) && "the Automations Space",
    differ(({ groups }) => groups) && "groups inside groups",
    differ(({ superpins }) => superpins) && "superpins",
  ].filter((part) => part !== false);
  // oxlint-disable-next-line t3code/no-untranslated-copy -- English-only fork
  return `Different: ${listed(parts)}.`;
}

export function acceptedSends(headers: Headers) {
  return (headers.get("Spaces-Accepted") ?? "").split(",").map((entry) => entry.trim());
}

/** Without the quotes, and without the `W/` a compressing proxy may put before them. */
export function readVersion(headers: Headers): string | null {
  return /^(?:W\/)?"([^"]+)"$/.exec(headers.get("ETag") ?? "")?.[1] ?? null;
}
