import {
  parseSpaceSnapshot,
  type SpaceSnapshot,
} from "@t3tools/client-runtime/mobile-spaces/snapshot";
import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { publisherEndpoint } from "@t3tools/client-runtime/mobile-spaces/endpoint";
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
  const { last, signal } = attempt;
  const empty = snapshot.spaces.length === 0;
  if (empty && last === "new") return "empty";
  const body = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(body);
  if (bytes.byteLength > 1024 * 1024) return "oversized";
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
  const response = await fetch(profile.endpoint, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + profile.token,
    },
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    body,
  }).catch(() => null);
  if (signal.aborted) return null;
  if (response?.ok && !response.redirected) {
    attempt.save(fingerprint);
    return "published";
  }
  return response && response.status < 500 ? "rejected" : "unavailable";
}
