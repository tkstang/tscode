// Custom (tkstang/listed-questions): a report names the threads whose live questions take its place.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  hasThreadLinks,
  replaceThreadLinks,
  threadLinkCandidates,
  threadLinkLabelText,
  type ThreadLink,
} from "@t3tools/shared/threadLinks";
import { readClosingNeeds } from "./replyNeeds.logic.ts";

/** A link in the middle of a request names another thread without handing it the answer. */
function leadingThread(detail: string) {
  if (!hasThreadLinks(detail) || detail.includes("\0")) return undefined;
  let first: { link: ThreadLink; label: string | undefined } | undefined;
  const marked = replaceThreadLinks(detail, (link, label) => {
    first ??= { link, label };
    return "\0";
  });
  if (!first) return undefined;
  const prefix = marked.slice(0, marked.indexOf("\0")).trimStart();
  return /^(?:(?:[-*+]|\d+[.)])(?=\s))?[*_\s]*(?:D\d+[*_]*[:.][*_\s]*)?$/u.test(prefix)
    ? first
    : undefined;
}

/** Read in report order before the card sorts by urgency. */
export function readListedNeeds(message: string, owner: ScopedThreadRef) {
  if (!hasThreadLinks(message)) return null;
  const closing = readClosingNeeds(
    message,
    () => [],
    (line) => leadingThread(line) !== undefined,
  );
  if (!closing) return null;
  const links: { keys: string[]; label: string }[] = [];
  const details = new Set<string>();
  let all = true;
  for (const need of closing.needs) {
    const first = need.onPage ? undefined : leadingThread(need.detail);
    const link = first?.link;
    // Only v2 names the machine and thread directly. A v1 link may open on a different machine.
    const keys =
      link?.environmentId && !link.hosted
        ? threadLinkCandidates(link, owner.environmentId).map(scopedThreadKey)
        : [];
    if (!first || !keys.length || keys.includes(scopedThreadKey(owner))) {
      all = false;
      continue;
    }
    links.push({ keys, label: threadLinkLabelText(first.label ?? "").trim() });
    details.add(need.detail);
  }
  if (!links.length) return null;
  // A literal percent escape can be part of the ID. Only try decoding if the written ID has no questions.
  const openThreads = (hasQuestions: (key: string) => boolean) => {
    const threads = new Map<string, string>();
    for (const { keys, label } of links) {
      const key = keys.find(hasQuestions);
      if (key && !threads.has(key)) threads.set(key, label);
    }
    return threads;
  };
  const { others, after, hasListedContinuation } = closing;
  return { openThreads, details, all, others, links, after, hasListedContinuation };
}
