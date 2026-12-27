/* oxlint-disable t3code/no-untranslated-copy -- personal English-only customization */
// Custom (tkstang/voice): ported from Switchboard src/core/voice/presentation.ts at 782442c.
import type { HandleTable } from "./handles.logic.ts";
import { redact } from "./redact.logic.ts";

/** What each tool is doing while it runs, in plain words; never its raw arguments or result. */
const STEPS: Readonly<Record<string, string>> = {
  get_attention: "Checking what's waiting…",
  find_threads: "Looking for the thread…",
  get_open_thread: "Checking which thread is open…",
  get_thread_status: "Reading the thread…",
  read_thread: "Reading the thread…",
  get_activity: "Gathering recent activity…",
  focus_thread: "Opening the thread…",
  watch_thread: "Watching the thread…",
  take_action: "Doing it…",
  stay_silent: "Listening…",
};

export function toolStep(name: string): string {
  return STEPS[name] ?? "Working…";
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** Only the read tools' existing safe projection fields enter the panel. */
export function toolPresentation(
  name: string,
  value: unknown,
  handles: HandleTable,
): {
  readonly selectedKey?: string;
  readonly coverage?: { readonly title: string; readonly sentence: string };
} {
  const result = record(value);
  if ("error" in result) return {};
  let selectedKey: string | undefined;
  if (name === "find_threads" && Array.isArray(result.candidates)) {
    if (result.candidates.length === 1 && result.ambiguous !== true) {
      const thread = record(result.candidates[0]);
      if (typeof thread.handle === "string") selectedKey = handles.itemKey(thread.handle);
    }
  } else if (name === "get_thread_status" || name === "read_thread" || name === "focus_thread") {
    const thread = record(name === "focus_thread" ? result.focused : result.thread);
    if (typeof thread.handle === "string") selectedKey = handles.itemKey(thread.handle);
  }
  const coverage =
    (name === "get_activity" || name === "get_attention") &&
    result.coverage !== "full" &&
    typeof result.coverageSentence === "string"
      ? {
          title: name === "get_activity" ? "Recap is partial" : "Coverage is partial",
          sentence: redact(result.coverageSentence, 12000),
        }
      : undefined;
  return {
    ...(selectedKey === undefined ? {} : { selectedKey }),
    ...(coverage === undefined ? {} : { coverage }),
  };
}
