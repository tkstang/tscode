// Custom (tkstang/thread-nesting): which thread started each listed one. Shells don't carry it, so
// it is read once from the server and kept on this device; it never changes.
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { createEnvironmentRpcCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { messageSenderReference, threadReferenceRef } from "@t3tools/client-runtime/thread-origin";
import { type EnvironmentId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { create } from "zustand";

import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { decodeLaunchLinks, type LaunchLinks } from "./threadNesting.logic";

const LAUNCH_LINKS_STORAGE_KEY = "t3code:custom:thread-launch-links:v2";
const MAX_LINKS = 5_000;
const READS_AT_ONCE = 4;
const FIRST_RETRY_MS = 60_000;
const LAST_RETRY_MS = 60 * 60_000;

function read(): LaunchLinks {
  try {
    return decodeLaunchLinks(
      JSON.parse(window.localStorage.getItem(LAUNCH_LINKS_STORAGE_KEY) ?? "null"),
    );
  } catch {
    return {};
  }
}

export const useLaunchLinksStore = create<{
  readonly links: LaunchLinks;
  /** Moves when a machine whose reads failed may be asked again. */
  readonly retries: number;
}>(() => ({ links: read(), retries: 0 }));

/** Only an agent's MCP call launches a thread from another one. */
export const mayHaveLaunchLink = ({ source }: EnvironmentThreadShell) =>
  source.createdBy === "agent" && source.creationSource === "mcp";

// No fields: the server answers with the thread's own record and reads no runs or messages.
const readThreadRecord = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "sidebar-launch-link",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
});

// Servers record `launchedFrom` since nightly 6627. Before, only the first message names its sender.
const readTurnItem = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "sidebar-launch-sender",
  tag: ORCHESTRATION_V2_WS_METHODS.getTurnItem,
});

/** The key of the thread that started this one, null when none did, undefined when a read failed. */
async function readStarter(ref: ScopedThreadRef): Promise<string | null | undefined> {
  const { environmentId, threadId } = ref;
  const options = { reportFailure: false };
  const record = await runAtomCommand(
    appAtomRegistry,
    readThreadRecord,
    { environmentId, input: { threadId, fields: [] } },
    options,
  );
  if (record._tag !== "Success") return undefined;
  let starter = record.value.thread.launchedFrom ?? null;
  if (starter === null) {
    // t3_thread_launch gives the thread and its first message one id, create_threads a matching one.
    const messageId = threadId.replace(/^thread:mcp:/, "message:mcp:");
    const itemId = TurnItemId.make(`turn-item:message:${encodeURIComponent(messageId)}`);
    const first = await runAtomCommand(
      appAtomRegistry,
      readTurnItem,
      { environmentId, input: { threadId, itemId } },
      options,
    );
    if (first._tag !== "Success") return undefined;
    const { item } = first.value;
    starter = item?.type === "user_message" ? messageSenderReference(item) : null;
  }
  return starter && scopedThreadKey(threadReferenceRef(starter, environmentId));
}

const queue: ScopedThreadRef[] = [];
const asked = new Set<string>();
const failedKeys = new Set<string>();
const paused = new Map<EnvironmentId, { readonly waitMs: number; readonly over: boolean }>();
let found: Record<string, string | null> = {};
let readers = 0;

function save() {
  if (Object.keys(found).length === 0) return;
  // Another window may have saved links since this one read them.
  const links = { ...read(), ...useLaunchLinksStore.getState().links, ...found };
  found = {};
  // Only the saved copy is cut. A link dropped here would be asked for again, and drop another.
  useLaunchLinksStore.setState({ links });
  try {
    window.localStorage.setItem(
      LAUNCH_LINKS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(Object.entries(links).slice(-MAX_LINKS))),
    );
  } catch {}
}

/** One failure stops that machine's reads, each time for twice as long. */
function pause(environmentId: EnvironmentId) {
  const last = paused.get(environmentId);
  if (last?.over === false) return;
  const waitMs = Math.min((last?.waitMs ?? FIRST_RETRY_MS / 2) * 2, LAST_RETRY_MS);
  paused.set(environmentId, { waitMs, over: false });
  setTimeout(() => {
    paused.set(environmentId, { waitMs, over: true });
    useLaunchLinksStore.setState((state) => ({ retries: state.retries + 1 }));
  }, waitMs);
}

async function readQueue() {
  readers += 1;
  for (let ref = queue.shift(); ref !== undefined; ref = queue.shift()) {
    const key = scopedThreadKey(ref);
    if (paused.get(ref.environmentId)?.over !== false) {
      const starter = await readStarter(ref);
      if (starter !== undefined) {
        found[key] = starter;
        failedKeys.delete(key);
        if (paused.get(ref.environmentId)?.over) paused.delete(ref.environmentId);
      } else {
        failedKeys.add(key);
        pause(ref.environmentId);
      }
    }
    asked.delete(key);
  }
  readers -= 1;
  // One update for the whole batch, so the list settles once.
  if (readers === 0) save();
}

/** Reads the links of these threads that are not known yet. Safe to call again at any time. */
export function requestLaunchLinks(keys: readonly string[]) {
  const { links } = useLaunchLinksStore.getState();
  const missing = keys.flatMap((key) => {
    const ref = parseScopedThreadKey(key);
    return ref !== null &&
      links[key] === undefined &&
      !asked.has(key) &&
      paused.get(ref.environmentId)?.over !== false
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

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  try {
    // Kept "no link" for the threads that only their first message names a starter for.
    window.localStorage.removeItem("t3code:custom:thread-launch-links:v1");
  } catch {}
  window.addEventListener("storage", (event) => {
    if (event.key === LAUNCH_LINKS_STORAGE_KEY) {
      useLaunchLinksStore.setState((state) => ({ links: { ...state.links, ...read() } }));
    }
  });
}
