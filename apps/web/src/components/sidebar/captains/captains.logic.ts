import { markdownPlainText } from "../../chat/timelineMinimapItems";
export {
  CAPTAIN_TITLE,
  captainName,
  resolveCaptains,
  type Captains,
} from "@t3tools/client-runtime/mobile-spaces/captains.logic";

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
