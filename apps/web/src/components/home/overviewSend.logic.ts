// Custom (tkstang/overview-send): what a ⌘-clicked Overview line answers. See fork/features/overview-send.md.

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

/** One report's sent mark for one choice: a new report starts with none. */
export function sentKey(
  source: { readonly environmentId: string; readonly threadId: string; readonly runId: string },
  prefill: string,
): string {
  return JSON.stringify([source.environmentId, source.threadId, source.runId, prefill.trim()]);
}
