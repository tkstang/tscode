/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): Keep. It marks a result read and stops T3 from settling the thread
// by itself; marking it unread or settling it puts that setting back as it was.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironmentSupportsAutoSettleOptOut, readThreadShell } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { markThreads } from "../sidebar/bulk/bulkRead";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { threadRowKey } from "./homeInbox.logic";

const KEPT_KEY = "tkstang:home:kept";
const MAX_KEPT = 1000;

/**
 * `off` while Keep is what holds automatic settling off, so only then is it turned on again. Such
 * a record is the only trace of that, so it goes only once T3 has turned the setting back on.
 */
interface KeptThread {
  readonly off: boolean;
}
type KeptThreads = Readonly<Record<string, KeptThread>>;

/** Null when storage can't be read. */
function readKept(): KeptThreads | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEPT_KEY) ?? "{}");
    if (typeof value !== "object" || value === null) return {};
    return Object.fromEntries(
      Object.entries(value).filter(([, kept]) => typeof kept?.off === "boolean"),
    );
  } catch {
    return null;
  }
}

const useKept = create<{ readonly kept: KeptThreads }>(() => ({ kept: readKept() ?? {} }));

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === KEPT_KEY || event.key === null) useKept.setState({ kept: readKept() ?? {} });
  });

/** The threads kept by hand on this device. */
export function useKeptKeys(): ReadonlySet<string> {
  return new Set(Object.keys(useKept((state) => state.kept)));
}

let lastWriteFailed = false;

/** Another window may have kept or released threads since, so a write starts from storage. */
function keptNow(): KeptThreads {
  const { kept } = useKept.getState();
  const stored = readKept();
  if (stored === null) return kept;
  // After a failed write this window knows more than storage does.
  return lastWriteFailed ? { ...stored, ...kept } : stored;
}

function saveKept(key: string, value: KeptThread | undefined): void {
  // Written again last, so the cap drops the threads kept longest ago.
  const { [key]: _previous, ...others } = keptNow();
  const entries = [...Object.entries(others), ...(value ? [[key, value] as const] : [])];
  const dropped = new Set(
    entries.filter(([, { off }]) => !off).slice(0, Math.max(0, entries.length - MAX_KEPT)),
  );
  const kept = Object.fromEntries(entries.filter((entry) => !dropped.has(entry)));
  useKept.setState({ kept });
  try {
    localStorage.setItem(KEPT_KEY, JSON.stringify(kept));
    lastWriteFailed = false;
  } catch {
    lastWriteFailed = true;
  }
}

const lanes = new Map<string, Promise<unknown>>();

/** One change at a time per thread, so an Undo never overtakes what it undoes. */
function inTurn<A>(key: string, change: () => Promise<A>): Promise<A> {
  const turn = (lanes.get(key) ?? Promise.resolve()).then(change);
  const settled = turn.catch(() => {});
  lanes.set(key, settled);
  void settled.then(() => {
    if (lanes.get(key) === settled) lanes.delete(key);
  });
  return turn;
}

const refOf = (thread: EnvironmentThreadShell) => scopeThreadRef(thread.environmentId, thread.id);

async function setAutoSettle(ref: ScopedThreadRef, enabled: boolean): Promise<boolean> {
  const result = await runAtomCommand(appAtomRegistry, threadEnvironment.setAutoSettle, {
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, enabled },
  });
  if (result._tag === "Success") return true;
  const error = squashAtomCommandFailure(result);
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title: enabled
        ? "Couldn’t turn automatic settling back on"
        : "Kept, but T3 may settle it by itself",
      description: error instanceof Error ? error.message : String(error),
    }),
  );
  return false;
}

/** Records a Keep and, with `turnOff`, holds automatic settling off for it. */
async function hold(ref: ScopedThreadRef, key: string, turnOff: boolean): Promise<void> {
  const owned = keptNow()[key]?.off === true;
  // Before the command, so a reload while it runs can't lose track of what it turned off. It stays
  // after a failure too, which may only be a lost answer: `release` looks at the setting itself.
  saveKept(key, { off: turnOff || owned });
  if (turnOff) await setAutoSettle(ref, false);
}

/**
 * Turns automatic settling back on if Keep holds it off, then puts `after` in place of the record.
 * The record stays when T3 refuses or can't be reached, for the next try. Returns the record it
 * replaced and whether the setting changed; null when there was none, or it stayed.
 */
async function release(ref: ScopedThreadRef, key: string, after?: KeptThread) {
  const record = keptNow()[key];
  if (record === undefined) return null;
  const shell = readThreadShell(ref);
  // Someone may have turned it on since. A thread this device can't see now may still be off.
  const turnsOn = record.off && (shell === null || shell.autoSettleDisabledAt != null);
  if (turnsOn && !(await setAutoSettle(ref, true))) return null;
  saveKept(key, after);
  return { turnsOn };
}

/** False when the thread couldn't be marked read, which has then said so. */
export async function keepThread(
  thread: EnvironmentThreadShell,
  onUndone: () => void,
): Promise<boolean> {
  const ref = refOf(thread);
  const key = threadRowKey(thread.environmentId, thread.id);
  const before = keptNow()[key];
  const turnsOff =
    readEnvironmentSupportsAutoSettleOptOut(thread.environmentId) &&
    thread.autoSettleDisabledAt == null;
  const read = await markThreads([thread], "Read", async () => {
    onUndone();
    await inTurn(key, async () => {
      // An opt-out from before this Keep isn't this Undo's to end.
      if (turnsOff) await release(ref, key, before && { off: false });
      else saveKept(key, before);
    });
  });
  if (!read) return false;
  await inTurn(key, () => hold(ref, key, turnsOff));
  return true;
}

/** Ends a Keep and puts automatic settling back. Returns what brings the Keep back. */
export function releaseKept(ref: ScopedThreadRef): () => Promise<void> {
  const key = threadRowKey(ref.environmentId, ref.threadId);
  const released = inTurn(key, () => release(ref, key));
  return () =>
    inTurn(key, async () => {
      const ended = await released;
      if (ended !== null) await hold(ref, key, ended.turnsOn);
    });
}

/**
 * Gives the setting back on kept threads that were settled without it: in the sidebar, on another
 * device, or here while the machine was away.
 */
export function releaseSettledKeeps(threads: ReadonlyArray<EnvironmentThreadShell>): void {
  const kept = keptNow();
  for (const thread of threads) {
    const record = kept[threadRowKey(thread.environmentId, thread.id)];
    if (record?.off && thread.settledOverride === "settled") releaseKept(refOf(thread));
  }
}

export async function markKeptUnread(thread: EnvironmentThreadShell): Promise<boolean> {
  let keepAgain = async () => {};
  const unread = await markThreads([thread], "Unread", () => keepAgain());
  if (unread) keepAgain = releaseKept(refOf(thread));
  return unread;
}
