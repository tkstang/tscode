import { parseGroupLinks, type GroupLinksDocument } from "@tscode/shared/mobile-spaces/groupLinks";
import { parseSpaceSnapshot, type SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";

import type {
  SharedCopy,
  SpaceContents,
  SpaceDocument,
} from "@tscode/shared/mobile-spaces/spaceEditing";
import { parseSuperpins, type SuperpinsDocument } from "@tscode/shared/mobile-spaces/superpins";
import { documentUrl } from "./spacePublisher.logic";

type Failure = "unavailable" | "rejected" | "damaged";

interface FollowProfile {
  readonly endpoint: string;
  readonly token: string;
}

export interface PublishedSpaces {
  readonly snapshot: SpaceSnapshot;
  readonly links: GroupLinksDocument | null;
  readonly superpins: SuperpinsDocument | null;
}

/** `null` when nothing is published there yet. */
async function fetchDocument<T>(
  { endpoint, token }: FollowProfile,
  name: SpaceDocument,
  parse: (value: unknown) => T | null,
  signal: AbortSignal,
): Promise<{ readonly value: T | null; readonly headers: Headers } | Failure> {
  try {
    const response = await fetch(documentUrl(endpoint, name), {
      headers: { Accept: "application/json", Authorization: "Bearer " + token },
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    const { headers } = response;
    if (response.status === 404) return { value: null, headers };
    if (!response.ok) return response.status < 500 ? "rejected" : "unavailable";
    const body = await response.text();
    try {
      const value = parse(JSON.parse(body));
      return value === null ? "damaged" : { value, headers };
    } catch {
      return "damaged";
    }
  } catch {
    return "unavailable";
  }
}

/** Nothing unless all three can be read, so a failing service changes nothing here. */
async function fetchDocuments(profile: FollowProfile, signal: AbortSignal) {
  const [spaces, groups, superpins] = await Promise.all([
    fetchDocument(profile, "spaces", parseSpaceSnapshot, signal),
    fetchDocument(profile, "groups", parseGroupLinks, signal),
    fetchDocument(profile, "superpins", parseSuperpins, signal),
  ]);
  if (typeof spaces === "string") return spaces;
  if (typeof groups === "string") return groups;
  if (typeof superpins === "string") return superpins;
  return { spaces, groups, superpins };
}

/**
 * The documents are published one after the other, so one can be a refresh ahead. Missing links or
 * superpins leave the ones here alone: the publisher sends them only once there are some.
 */
export async function fetchPublishedSpaces(
  profile: FollowProfile,
  signal: AbortSignal,
): Promise<PublishedSpaces | "empty" | Failure> {
  const read = await fetchDocuments(profile, signal);
  if (typeof read === "string") return read;
  const { spaces, groups, superpins } = read;
  return spaces.value === null
    ? "empty"
    : { snapshot: spaces.value, links: groups.value, superpins: superpins.value };
}

/** Without the quotes, and without the `W/` a compressing proxy may put before them. */
export function readVersion(headers: Headers): string | null {
  return /^(?:W\/)?"([^"]+)"$/.exec(headers.get("ETag") ?? "")?.[1] ?? null;
}

export interface SharedDocument<T> {
  /** Null when the service has no such document. */
  readonly copy: SharedCopy<T> | null;
  /** The last accepted `<device>.<send>` of each device. */
  readonly accepted: readonly string[];
}
export type SharedSpaces = { readonly [K in SpaceDocument]: SharedDocument<SpaceContents[K]> };

/** Custom (tkstang/edit-spaces): all three with their versions, or why they can't be used. */
export async function fetchSharedSpaces(
  profile: FollowProfile,
  signal: AbortSignal,
): Promise<SharedSpaces | Failure | "unversioned" | "readOnly"> {
  const read = await fetchDocuments(profile, signal);
  if (typeof read === "string") return read;
  const answers = Object.values(read);
  // Without this, another app may replace a document no matter what it has seen.
  if (
    answers.some(
      ({ value, headers }) =>
        headers.get("Spaces-Versions") !== "required" ||
        (value !== null && readVersion(headers) === null),
    )
  )
    return "unversioned";
  // Only the write token gets this one. It is there even when it is empty.
  if (answers.some(({ headers }) => !headers.has("Spaces-Accepted"))) return "readOnly";
  const versioned = <T>({ value, headers }: { value: T | null; headers: Headers }) => ({
    copy: value === null ? null : { version: readVersion(headers)!, content: value },
    accepted: (headers.get("Spaces-Accepted") ?? "").split(",").map((entry) => entry.trim()),
  });
  return {
    spaces: versioned(read.spaces),
    groups: versioned(read.groups),
    superpins: versioned(read.superpins),
  };
}
