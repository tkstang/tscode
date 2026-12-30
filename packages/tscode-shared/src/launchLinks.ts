// Custom (tkstang/thread-nesting): which thread started each listed one. Shells don't carry it, so
// it is read once from the server and kept on the device; it never changes. Each app gives it a store.
import type { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createEnvironmentRpcCommand,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { messageSenderReference, threadReferenceRef } from "@t3tools/client-runtime/thread-origin";
import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2GetThreadProjectionError,
} from "@t3tools/contracts/orchestrationV2";
import type * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";

const isRefusal = Schema.is(OrchestrationV2GetThreadProjectionError);
const REFUSED = Symbol("refused");
const MAX_LINKS = 5_000;
const READS_AT_ONCE = 4;
const FIRST_RETRY_MS = 60_000;
const LAST_RETRY_MS = 60 * 60_000;

export type LaunchLinks = Readonly<Record<string, string | null>>;

export function decodeLaunchLinks(stored: unknown): LaunchLinks {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  return Object.fromEntries(
    Object.entries(stored).filter(([, value]) => value === null || typeof value === "string"),
  );
}

export interface LaunchLinksState {
  readonly links: LaunchLinks;
  /** Moves when a failed read can be tried again. */
  readonly retries: number;
}

/** Only an agent's MCP call launches a thread from another one. */
export const mayHaveLaunchLink = ({ source }: EnvironmentThreadShell) =>
  source.createdBy === "agent" && source.creationSource === "mcp";

export function createLaunchLinks<R, ER>(input: {
  readonly runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, ER>;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly get: () => LaunchLinksState;
  /** Mobile may have left the page while earlier reads were in flight. */
  readonly canRead?: (key: string) => boolean;
  readonly set: (next: LaunchLinksState) => void;
  /** The saved copy, which another window may have added to. */
  readonly read: () => LaunchLinks;
  readonly write: (links: LaunchLinks) => void;
}) {
  // No fields: the server answers with the thread's own record and reads no runs or messages.
  const readThreadRecord = createEnvironmentRpcCommand(input.runtime, {
    label: "sidebar-launch-link",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  });

  // Servers record `launchedFrom` since nightly 6627. Before, only the first message names its sender.
  const readTurnItem = createEnvironmentRpcCommand(input.runtime, {
    label: "sidebar-launch-sender",
    tag: ORCHESTRATION_V2_WS_METHODS.getTurnItem,
  });

  const failure = (result: Parameters<typeof squashAtomCommandFailure>[0]) =>
    isRefusal(squashAtomCommandFailure(result)) ? REFUSED : undefined;

  /** A starter key, null for no starter, REFUSED for a thread error or undefined for a failed connection. */
  async function readStarter(
    ref: ScopedThreadRef,
  ): Promise<string | null | typeof REFUSED | undefined> {
    const { environmentId, threadId } = ref;
    const options = { reportFailure: false };
    const record = await runAtomCommand(
      input.registry,
      readThreadRecord,
      { environmentId, input: { threadId, fields: [] } },
      options,
    );
    if (record._tag !== "Success") return failure(record);
    let starter = record.value.thread.launchedFrom ?? null;
    if (starter === null) {
      if (input.canRead?.(scopedThreadKey(ref)) === false) return undefined;
      // t3_thread_launch gives the thread and its first message one id, create_threads a matching one.
      const messageId = threadId.replace(/^thread:mcp:/, "message:mcp:");
      const itemId = TurnItemId.make(`turn-item:message:${encodeURIComponent(messageId)}`);
      const first = await runAtomCommand(
        input.registry,
        readTurnItem,
        { environmentId, input: { threadId, itemId } },
        options,
      );
      if (first._tag !== "Success") return failure(first);
      const { item } = first.value;
      starter = item?.type === "user_message" ? messageSenderReference(item) : null;
    }
    return starter && scopedThreadKey(threadReferenceRef(starter, environmentId));
  }

  const queue: ScopedThreadRef[] = [];
  const asked = new Set<string>();
  const failedKeys = new Set<string>();
  // A machine ID has no colon. A scoped thread key always has one.
  const paused = new Map<string, { readonly waitMs: number; readonly over: boolean }>();
  let found: Record<string, string | null> = {};
  let readers = 0;

  function save() {
    if (Object.keys(found).length === 0) return;
    // Another window may have saved links since this one read them.
    const links = { ...input.read(), ...input.get().links, ...found };
    found = {};
    // Only the saved copy is cut. A link dropped here would be asked for again, and drop another.
    input.set({ ...input.get(), links });
    input.write(Object.fromEntries(Object.entries(links).slice(-MAX_LINKS)));
  }

  /** A failure stops that machine's reads, or that thread's alone, each time for twice as long. */
  function pause(scope: string) {
    const last = paused.get(scope);
    if (last?.over === false) return;
    const waitMs = Math.min((last?.waitMs ?? FIRST_RETRY_MS / 2) * 2, LAST_RETRY_MS);
    paused.set(scope, { waitMs, over: false });
    // oxlint-disable-next-line effecttsgo/global-timers -- a plain store, outside Effect
    setTimeout(() => {
      paused.set(scope, { waitMs, over: true });
      const state = input.get();
      input.set({ ...state, retries: state.retries + 1 });
    }, waitMs);
  }

  async function readQueue() {
    readers += 1;
    for (let ref = queue.shift(); ref !== undefined; ref = queue.shift()) {
      const key = scopedThreadKey(ref);
      if (input.canRead?.(key) !== false && paused.get(ref.environmentId)?.over !== false) {
        const starter = await readStarter(ref);
        if (starter !== undefined && paused.get(ref.environmentId)?.over)
          paused.delete(ref.environmentId);
        if (starter !== undefined && starter !== REFUSED) {
          found[key] = starter;
          failedKeys.delete(key);
          paused.delete(key);
        } else if (input.canRead?.(key) !== false) {
          failedKeys.add(key);
          pause(starter === REFUSED ? key : ref.environmentId);
        }
      }
      asked.delete(key);
    }
    readers -= 1;
    // One update for the whole batch, so the list settles once.
    if (readers === 0) save();
  }

  /** Reads the links of these threads that are not known yet. Safe to call again at any time. */
  function requestLaunchLinks(keys: readonly string[]) {
    const { links } = input.get();
    const missing = keys.flatMap((key) => {
      const ref = parseScopedThreadKey(key);
      return ref !== null &&
        links[key] === undefined &&
        found[key] === undefined &&
        !asked.has(key) &&
        paused.get(ref.environmentId)?.over !== false &&
        paused.get(key)?.over !== false
        ? [ref]
        : [];
    });
    for (const ref of missing) asked.add(scopedThreadKey(ref));
    // Threads that failed before go last, so one bad record can't hold up the others.
    const failedBefore = (ref: ScopedThreadRef) => Number(failedKeys.has(scopedThreadKey(ref)));
    queue.push(...missing.sort((left, right) => failedBefore(left) - failedBefore(right)));
    for (let free = READS_AT_ONCE - readers; free > 0 && queue.length > 0; free -= 1) {
      void readQueue();
    }
  }

  return { requestLaunchLinks };
}
