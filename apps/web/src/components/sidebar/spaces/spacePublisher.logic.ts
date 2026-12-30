import { parseSpaceSnapshot, type SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import type { SpaceDocument } from "@tscode/shared/mobile-spaces/spaceEditing";
import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { publisherEndpoint } from "@tscode/shared/mobile-spaces/endpoint";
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

export interface SpaceService {
  readonly endpoint: string;
  readonly token: string;
}

/** What he typed, or null when it can't be a service's address and token. */
export function parseService({ endpoint, token }: SpaceService): SpaceService | null {
  const url = publisherEndpoint(endpoint);
  return url && /^[a-zA-Z0-9._~+/-]+=*$/.test(token) ? { endpoint: url, token } : null;
}

/** The service keeps group links apart: iPhone builds reject a snapshot with fields they don't know. */
export function documentUrl(
  endpoint: string,
  name: SpaceDocument | "nests" | "thread-icons" | "need-snoozes",
) {
  return new URL(`/${name}`, endpoint).href;
}

export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** Null without an answer. The service may have taken the document all the same. */
export function putDocument(
  profile: SpaceService,
  name: SpaceDocument | "nests" | "thread-icons" | "need-snoozes",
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
