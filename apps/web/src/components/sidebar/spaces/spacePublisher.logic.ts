import { parseSpaceSnapshot, type SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import type { SpaceContents, SpaceDocument } from "@tscode/shared/mobile-spaces/spaceEditing";
import type { GroupLinksDocument } from "@tscode/shared/mobile-spaces/groupLinks";
import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { publisherEndpoint } from "@tscode/shared/mobile-spaces/endpoint";
import * as Hex from "effect/encoding/Hex";
import * as Equal from "effect/Equal";
import type { SidebarSpace, SidebarSpacesState } from "./sidebarSpaces.logic";
import { splitStoredSpaces } from "./spaceDots.logic";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Reopening the sidebar omits empty member lists and a disabled temporary dot.
function sameSpaces(value: unknown, expected: readonly SidebarSpace[]) {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    value.every(
      (entry: unknown, index) =>
        record(entry) &&
        Equal.equals(
          { groupIds: [], threadKeys: [], keepDot: false, ...entry },
          { groupIds: [], threadKeys: [], keepDot: false, ...expected[index] },
        ),
    )
  );
}

export function storedSpaceSnapshot(
  state: SidebarSpacesState & { readonly removedLast: boolean },
  sources: { sidebar: unknown; dots: unknown },
  settings: ProjectGroupingSettings,
): SpaceSnapshot | null {
  const { sidebar, dots } = sources;
  if (
    !record(sidebar) ||
    !record(dots) ||
    sidebar.revision !== dots.revision ||
    (sidebar.revision !== undefined && typeof sidebar.revision !== "string")
  )
    return null;
  // Compare the inverse join. A lenient round trip alone hides dropped entries and stale takes.
  const expected = splitStoredSpaces(state.spaces);
  if (
    !sameSpaces(sidebar.spaces, expected.permanent) ||
    !sameSpaces(dots.temporary, expected.dots.temporary) ||
    !Equal.equals(dots.spaces, expected.dots.spaces) ||
    !Equal.equals(sidebar.hiddenProjectKeys, state.hiddenProjectKeys) ||
    !Equal.equals(sidebar.hiddenThreadKeys, state.hiddenThreadKeys) ||
    !Equal.equals(sidebar.hiddenRules, state.hiddenRules) ||
    sidebar.automationsSpaceEnabled !== state.automationsSpaceEnabled ||
    (expected.permanent.length === 0 && !(state.removedLast && sidebar.removedLast === true))
  )
    return null;

  return parseSpaceSnapshot({
    version: 1,
    spaces: state.spaces.filter((space) => !space.temporary),
    hiddenRules: state.hiddenRules,
    hiddenProjectKeys: state.hiddenProjectKeys,
    hiddenThreadKeys: state.hiddenThreadKeys,
    automationsSpaceEnabled: state.automationsSpaceEnabled,
    projectGrouping: settings.sidebarProjectGroupingMode,
    projectGroupingOverrides: settings.sidebarProjectGroupingOverrides,
  });
}

export { publisherEndpoint };

/** The service keeps group links apart: iPhone builds reject a snapshot with fields they don't know. */
export function documentUrl(endpoint: string, name: SpaceDocument) {
  return new URL(`/${name}`, endpoint).href;
}

export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** Null without an answer. The service may have taken the document all the same. */
export function putDocument(
  profile: { readonly endpoint: string; readonly token: string },
  name: SpaceDocument,
  body: string,
  signal: AbortSignal,
  headers: Readonly<Record<string, string>> = {},
): Promise<Response | null> {
  return fetch(documentUrl(profile.endpoint, name), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + profile.token,
      ...headers,
    },
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    body,
  }).catch(() => null);
}

interface PublishAttempt {
  readonly last: string;
  readonly force?: boolean;
  readonly save: (checkpoint: string) => void;
  readonly readProfile: () => Promise<{ endpoint: string; token: string } | null>;
  readonly signal: AbortSignal;
  readonly stale: () => boolean;
  readonly sending: () => void;
}

export async function publishSpaceSnapshot(snapshot: SpaceSnapshot, attempt: PublishAttempt) {
  if (snapshot.spaces.length === 0 && attempt.last === "new") return "empty";
  return publishDocument("spaces", snapshot, attempt);
}

/** Sends nothing until there is a first link, so a new profile can't clear the published ones. */
export async function publishGroupLinks(
  outer: GroupLinksDocument["outer"],
  attempt: PublishAttempt,
) {
  if (Object.keys(outer).length === 0 && attempt.last === "new") return "published";
  return publishDocument("groups", { version: 1, outer }, attempt);
}

export async function publishSuperpins(threadKeys: readonly string[], attempt: PublishAttempt) {
  if (threadKeys.length === 0 && attempt.last === "new") return "published";
  return publishDocument("superpins", { version: 1, threadKeys }, attempt);
}

async function publishDocument(
  name: SpaceDocument,
  value: SpaceContents[SpaceDocument],
  attempt: PublishAttempt,
) {
  const { last, signal } = attempt;
  const body = JSON.stringify(value);
  const bytes = new TextEncoder().encode(body);
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) return "oversized";
  const fingerprint = Hex.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  if (attempt.stale()) return null;
  if (!attempt.force && fingerprint === last) return "published";
  const profile = await attempt.readProfile();
  if (attempt.stale()) return null;
  if (!profile || !publisherEndpoint(profile.endpoint)) return "storage";

  // A lost response may still have replaced the remote document. Even reverting
  // to the last acknowledged value must send again after an uncertain PUT.
  attempt.save("pending");
  attempt.sending();
  const response = await putDocument(profile, name, body, signal);
  if (signal.aborted) return null;
  if (response?.ok && !response.redirected) {
    attempt.save(fingerprint);
    return "published";
  }
  return response && response.status < 500 ? "rejected" : "unavailable";
}
