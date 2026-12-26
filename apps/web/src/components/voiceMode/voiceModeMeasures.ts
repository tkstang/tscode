// Custom (tkstang/voice): recent sessions' measurements, in this browser's storage only. See
// fork/features/voice-internals.md.
import { useSyncExternalStore } from "react";

import type { SessionMeasures } from "@t3tools/client-runtime/voice-mode/measure.logic";

const STORAGE_KEY = "t3code:custom:voice-mode:measures:v1";
const KEPT_SESSIONS = 50;

const NONE: readonly SessionMeasures[] = [];
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached = NONE;

function parse(raw: string | null): readonly SessionMeasures[] {
  if (raw === null) return NONE;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter(
          (entry): entry is SessionMeasures =>
            typeof entry === "object" && entry !== null && (entry as { v?: unknown }).v === 1,
        )
      : NONE;
  } catch {
    return NONE;
  }
}

/** Oldest first. */
export function readVoiceMeasures(): readonly SessionMeasures[] {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  return cached;
}

export function recordVoiceMeasures(measures: SessionMeasures): void {
  try {
    const kept = [...readVoiceMeasures(), measures].slice(-KEPT_SESSIONS);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}

export function clearVoiceMeasures(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useVoiceMeasures(): readonly SessionMeasures[] {
  return useSyncExternalStore(subscribe, readVoiceMeasures, () => NONE);
}
