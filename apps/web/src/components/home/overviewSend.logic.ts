// Custom (tkstang/overview-send): what a ⌘-clicked Overview line answers. See fork/features/overview-send.md.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import {
  guessThreadLinkRef,
  parseThreadLinkHref,
  replaceThreadLinks,
  threadLinkCandidates,
  threadLinkLabelText,
} from "@t3tools/shared/threadLinks";

const DECISION_LEAD = /^([A-Z]\d+)\b/;
const DECISION_ID = /\b([A-Z]\d+)\b/;
const MAX_CHOICE_LABEL = 60;

/**
 * What the send box starts with for a list item whose bold lead is `lead`; null when the item isn't
 * a choice. `ancestorLeads` are the enclosing items' text, nearest first. "A (recommended):" under
 * "D3, …" gives "D3: A"; a decision's own line ("D2:", "D3, …?") gives "D2: " to finish.
 */
export function choicePrefill(lead: string, ancestorLeads: readonly string[]): string | null {
  const text = lead.trim();
  const decision = DECISION_LEAD.exec(text);
  if (decision) return `${decision[1]}: `;
  if (!text.endsWith(":")) return null;
  const label = text
    .slice(0, -1)
    .replace(/\s*\([^)]*\)$/, "")
    .trim();
  if (label === "" || label.length > MAX_CHOICE_LABEL) return null;
  for (const ancestor of ancestorLeads) {
    const id = DECISION_ID.exec(ancestor);
    if (id) return `${id[1]}: ${label}`;
  }
  return label;
}

/** One report's sent mark for one choice, at `path` in the report: a new report starts with none. */
export function sentKey(
  source: { readonly environmentId: string; readonly threadId: string; readonly runId: string },
  path: string,
  prefill: string,
): string {
  return JSON.stringify([
    source.environmentId,
    source.threadId,
    source.runId,
    path,
    prefill.trim(),
  ]);
}

/**
 * The thread a chip's copy text links to. Thread chips copy a link on the hosted app, so only that
 * origin counts: images and file links carry copy text too.
 */
export function threadRefFromCopy(copy: string, hostedAppUrl: string) {
  const href = /\]\(([^)\s]+)\)$/.exec(copy)?.[1] ?? copy.trim();
  let origin: string;
  try {
    origin = new URL(hostedAppUrl).origin;
  } catch {
    return null;
  }
  const link = parseThreadLinkHref(href, [origin]);
  return link?.environmentId
    ? { environmentId: link.environmentId, threadId: link.threadId }
    : null;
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

/** The modes a send keeps: a thread this client hasn't loaded gets the narrowest, never more access. */
export function sendModes<I extends string>(
  shell: { readonly runtimeMode: RuntimeMode; readonly interactionMode: I } | null,
): { runtimeMode: RuntimeMode; interactionMode: I | "default" } {
  return shell
    ? { runtimeMode: shell.runtimeMode, interactionMode: shell.interactionMode }
    : { runtimeMode: "approval-required", interactionMode: "default" };
}

export type SendBoxState = "idle" | "sending" | "failed" | "unknown";

/** An unconfirmed send may have arrived: only the Send button, after checking, sends it again. */
export function enterMaySend(state: SendBoxState): boolean {
  return state === "idle" || state === "failed";
}

/** Editing clears a failure, but not the warning that the last send may have arrived. */
export function stateAfterEdit(state: SendBoxState): SendBoxState {
  return state === "failed" ? "idle" : state;
}
