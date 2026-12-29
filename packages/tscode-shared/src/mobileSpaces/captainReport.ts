// Custom (tkstang/captains-list)
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  guessThreadLinkRef,
  replaceThreadLinks,
  threadLinkCandidates,
  threadLinkLabelText,
} from "@t3tools/shared/threadLinks";

const PREVIEW_LINES = 2;
// Headings, a bold line alone, rules, table rows and HTML say what follows, not what happened.
const LABEL_LINE = /^(#{1,6}\s|\*\*[^*]+\*\*:?$|([-*_]\s*){3,}$|\||<)/;

/** The first line or two of a reply that say something, as plain text. */
export function replyPreview(
  markdown: string,
  markdownPlainText: (line: string) => string,
): string {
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

/**
 * The threads a report links to, in order and once each, with the text each link shows. As in the
 * chat, a link that names no environment means the report's own, or else the one match in `known`.
 */
export function threadsMentioned(
  report: string,
  reportEnvironmentId: EnvironmentId,
  known: ReadonlyArray<ScopedThreadRef>,
): ReadonlyArray<{ readonly ref: ScopedThreadRef; readonly label: string }> {
  const found = new Map<string, { ref: ScopedThreadRef; label: string }>();
  replaceThreadLinks(report, (link, label) => {
    const candidates = threadLinkCandidates(link, reportEnvironmentId);
    const ref =
      candidates.find((candidate) =>
        known.some(
          (thread) =>
            thread.environmentId === candidate.environmentId &&
            thread.threadId === candidate.threadId,
        ),
      ) ??
      guessThreadLinkRef(link, known) ??
      candidates[0]!;
    const key = `${ref.environmentId}/${ref.threadId}`;
    if (!found.has(key)) found.set(key, { ref, label: threadLinkLabelText(label ?? "").trim() });
    return undefined;
  });
  return [...found.values()];
}

/** Only links in this report, with live waits first and stable report order within each group. */
export function reportThreads(
  report: string,
  environmentId: EnvironmentId,
  captainKey: string,
  known: readonly ScopedThreadRef[],
  waitingKeys: ReadonlySet<string>,
) {
  const waits = (ref: ScopedThreadRef) => Number(waitingKeys.has(scopedThreadKey(ref)));
  return threadsMentioned(report, environmentId, known)
    .filter(({ ref }) => scopedThreadKey(ref) !== captainKey)
    .sort((a, b) => waits(b.ref) - waits(a.ref));
}
