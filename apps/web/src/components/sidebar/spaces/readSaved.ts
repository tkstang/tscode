// custom: recover damaged local companion documents without losing the original (tkstang/thread-icons)
import { randomUUID } from "~/lib/utils";

export function readSaved<T>(
  key: string,
  parse: (value: Record<string, unknown>) => T | null,
  raw = window.localStorage.getItem(key),
) {
  if (raw === null) return null;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  const parsed = value && typeof value === "object" && !Array.isArray(value) ? parse(value) : null;
  if (parsed !== null) return parsed;
  // Preserve the original before making room for a clean copy. A late storage event may
  // refer to a value that another window has already replaced.
  if (window.localStorage.getItem(key) === raw) {
    window.localStorage.setItem(key + ":damaged:" + randomUUID(), raw);
    if (window.localStorage.getItem(key) === raw) window.localStorage.removeItem(key);
  }
  return null;
}
