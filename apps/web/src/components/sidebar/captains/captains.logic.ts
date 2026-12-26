// Custom (tkstang/captains-list): which threads are captains, their order, and what their latest
// reply shows. See fork/features/captains-list.md.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";

import { markdownPlainText } from "../../chat/timelineMinimapItems";

/** A captain coordinates other threads. Its title says so; nothing else does. */
export const CAPTAIN_TITLE = /^\[capt(?:ain)?\]\s*/i;

/** The captain's title without its mark; a title that is only the mark stays as it is. */
export function captainName(title: string): string {
  return title.replace(CAPTAIN_TITLE, "") || title;
}

export interface Captains {
  /** Those waiting on the user first, then the latest activity. */
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly needInput: number;
  readonly needApproval: number;
}

/**
 * Captains of every Space. `listed` and `waiting` are the sidebar's own sections across Spaces,
 * so a snoozed question does not count, as it does not in Needs Input.
 */
export function resolveCaptains(input: {
  /** Every open thread: not settled, archived or listed under a parent. */
  readonly listed: ReadonlyArray<EnvironmentThreadShell>;
  readonly waiting: ReadonlyArray<EnvironmentThreadShell>;
  /** Rows the Filters leave out of every Space. */
  readonly filteredKeys: ReadonlySet<string>;
  readonly keyOf: (thread: EnvironmentThreadShell) => string;
}): Captains {
  const captains = input.listed.filter(
    (thread) => CAPTAIN_TITLE.test(thread.title) && !input.filteredKeys.has(input.keyOf(thread)),
  );
  const waitingKeys = new Set(input.waiting.map(input.keyOf));
  const ranked = captains.map((thread) => ({
    thread,
    waiting: waitingKeys.has(input.keyOf(thread)),
    at: Date.parse(resolveThreadActivityTimestamp(thread) ?? "") || 0,
  }));
  ranked.sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.at - a.at);
  const waiting = ranked.filter((entry) => entry.waiting);
  const needApproval = waiting.filter(
    ({ thread }) => resolveThreadListRowStatus(thread) === "approval",
  ).length;
  return {
    threads: ranked.map((entry) => entry.thread),
    needInput: waiting.length - needApproval,
    needApproval,
  };
}

const PREVIEW_LINES = 2;
// Headings, a bold line alone, rules, table rows and HTML say what follows, not what happened.
const LABEL_LINE = /^(#{1,6}\s|\*\*[^*]+\*\*:?$|([-*_]\s*){3,}$|\||<)/;

/** The first line or two of a reply that say something, as plain text. */
export function replyPreview(markdown: string): string {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const raw of markdown.split("\n")) {
    const line = raw.trim();
    const mark = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark !== undefined && (fence === null || line.startsWith(fence))) {
      fence = fence === null ? mark : null;
      continue;
    }
    if (fence !== null || line === "" || LABEL_LINE.test(line)) continue;
    const text = markdownPlainText(line);
    if (text !== "") lines.push(text);
    if (lines.length === PREVIEW_LINES) break;
  }
  return lines.reduce(
    (preview, line) => `${preview}${/[.!?:;,…]$/.test(preview) ? " " : " · "}${line}`,
    lines.shift() ?? "",
  );
}
