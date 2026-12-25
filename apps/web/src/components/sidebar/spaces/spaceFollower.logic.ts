import {
  parseGroupLinks,
  type GroupLinksDocument,
} from "@t3tools/client-runtime/mobile-spaces/groupLinks";
import {
  parseSpaceSnapshot,
  type SpaceSnapshot,
} from "@t3tools/client-runtime/mobile-spaces/snapshot";

import { documentUrl, type SpaceDocument } from "./spacePublisher.logic";

type Failure = "unavailable" | "rejected" | "damaged";

interface FollowProfile {
  readonly endpoint: string;
  readonly token: string;
}

export interface PublishedSpaces {
  readonly snapshot: SpaceSnapshot;
  readonly links: GroupLinksDocument | null;
}

/** `null` when nothing is published there yet. */
async function fetchDocument<T>(
  { endpoint, token }: FollowProfile,
  name: SpaceDocument,
  parse: (value: unknown) => T | null,
  signal: AbortSignal,
): Promise<{ readonly value: T | null } | Failure> {
  try {
    const response = await fetch(documentUrl(endpoint, name), {
      headers: { Accept: "application/json", Authorization: "Bearer " + token },
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (response.status === 404) return { value: null };
    if (!response.ok) return response.status < 500 ? "rejected" : "unavailable";
    const body = await response.text();
    try {
      const value = parse(JSON.parse(body));
      return value === null ? "damaged" : { value };
    } catch {
      return "damaged";
    }
  } catch {
    return "unavailable";
  }
}

/**
 * Nothing unless both can be read, so a failing service changes nothing here. They are published one
 * after the other, so one can be a refresh ahead. Missing links leave the ones here alone: the
 * publisher sends them only once there are some.
 */
export async function fetchPublishedSpaces(
  profile: FollowProfile,
  signal: AbortSignal,
): Promise<PublishedSpaces | "empty" | Failure> {
  const [spaces, groups] = await Promise.all([
    fetchDocument(profile, "spaces", parseSpaceSnapshot, signal),
    fetchDocument(profile, "groups", parseGroupLinks, signal),
  ]);
  if (typeof spaces === "string") return spaces;
  if (typeof groups === "string") return groups;
  return spaces.value === null ? "empty" : { snapshot: spaces.value, links: groups.value };
}
