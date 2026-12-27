// Custom (tkstang/home-recaps): Switchboard's recaps in Home's Inbox. Which recap belongs to a
// row, the one line of text a row gets, and what goes under each thing a thread needs. Pure.
import type { ThreadNeed } from "@t3tools/client-runtime/state/models";
import { needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

import type { InboxRow, ThreadInboxRow } from "./homeInbox.logic";

export interface RecapDecision {
  /** The thread's own label for it, such as D1. */
  readonly label?: string;
  readonly question: string;
  readonly clearCut: boolean;
  readonly why: string;
  readonly suggestion?: { readonly choice: string; readonly reason: string };
}

export interface ReaderRecap {
  readonly environmentId: string;
  readonly threadId: string;
  /** Of a pending request, not of a finished run. */
  readonly asks: boolean;
  /** T3's own time: when the request was raised, or when the run ended. */
  readonly since: string;
  readonly requestId?: string;
  readonly summary: string;
  readonly nextSteps: ReadonlyArray<string>;
  readonly decisions: ReadonlyArray<RecapDecision>;
}

export type RecapPlacement = "both" | "preview" | "off";

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const list = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : []);

function parseDecision(value: unknown): RecapDecision[] {
  const item = record(value);
  const question = text(item.question);
  const why = text(item.clarityReason);
  if (question === undefined || why === undefined) return [];
  const label = text(item.label)?.toUpperCase();
  const choice = text(record(item.recommendation).choice);
  return [
    {
      question,
      why,
      clearCut: item.clarity === "clear-cut",
      ...(label === undefined ? {} : { label }),
      ...(choice === undefined
        ? {}
        : { suggestion: { choice, reason: text(record(item.recommendation).reason) ?? "" } }),
    },
  ];
}

/** An owner that sends none, or one this build can't read, leaves Home as it is without them. */
export function parseRecaps(value: unknown): ReadonlyArray<ReaderRecap> {
  return list(value).flatMap((entry): ReaderRecap[] => {
    const item = record(entry);
    const recap = record(item.recap);
    const environmentId = text(item.environmentId);
    const threadId = text(item.threadId);
    const since = text(item.since);
    const summary = text(recap.summary);
    if (!environmentId || !threadId || !since || !summary) return [];
    const requestId = text(item.requestId);
    return [
      {
        environmentId,
        threadId,
        asks: item.kind !== "finished",
        since,
        summary,
        ...(requestId === undefined ? {} : { requestId }),
        nextSteps: list(recap.nextSteps).flatMap((step) => text(step) ?? []),
        decisions: list(recap.decisions).flatMap(parseDecision),
      },
    ];
  });
}

/**
 * The recap of what the row stands for: by request when both sides name one, else by T3's own time.
 * Once the thread has moved on nothing matches, so an old recap never describes new work. A
 * subagent's question lists with its parent's time and no request, so its kind keeps the recap of
 * the parent's last run off it.
 */
export function recapFor(
  row: InboxRow,
  recaps: ReadonlyArray<ReaderRecap>,
): ReaderRecap | undefined {
  // The report of an earlier run stands in for a quiet check, and the recap is of the check.
  if (row.kind === "app" || row.group === "stopped" || row.reportAt !== undefined) return undefined;
  const asks = row.group === "needs" && row.reason !== "blocked";
  return recaps.find(
    (recap) =>
      recap.asks === asks &&
      recap.threadId === row.threadId &&
      recap.environmentId === row.environmentId &&
      (row.requestId !== null && recap.requestId !== undefined
        ? recap.requestId === row.requestId
        : row.at !== null && Date.parse(recap.since) === Date.parse(row.at)),
  );
}

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Up to the first full stop that a new sentence follows, so "3.5" and "v2.1 is" don't cut it. */
export const firstSentence = (summary: string): string =>
  /^.+?[.!?](?=\s+[\p{Lu}\p{N}"“]|\s*$)/su.exec(summary)?.[0] ?? summary;

/** How long a need takes and whether it waits, as the sidebar Inbox says it. */
export const needFacts = (need: ThreadNeed): string[] => [
  ...(need.time === null ? [] : [need.time]),
  ...(need.noRush ? ["no rush"] : []),
];

export interface RowLine {
  readonly text: string;
  /** From Switchboard, not from the thread itself. */
  readonly recap: boolean;
}

/**
 * The one line under a row's title, from one source, so a row never says a thing twice (Thomas,
 * 2026-12-27). Questions and approvals get none: he finds their text there noisy (dec_kvb6p7wwyp23).
 */
export function rowLine(
  row: Pick<ThreadInboxRow, "reason" | "needs">,
  recap: ReaderRecap | undefined,
): RowLine | null {
  if (row.reason === "finished")
    return recap ? { text: firstSentence(recap.summary), recap: true } : null;
  if (row.reason !== "blocked") return null;
  // What the thread says about itself wins: a recap can get it wrong.
  const [need, ...others] = row.needs ?? [];
  if (need !== undefined && (need.what !== "" || !recap?.decisions.length)) {
    const words = [
      ...needFacts(need),
      ...(need.what === "" ? [] : [capitalized(need.what)]),
      ...(others.length === 0 ? [] : [`Also: ${others.map(needName).join(", ")}`]),
    ].join(" · ");
    return words === "" ? null : { text: capitalized(words), recap: false };
  }
  return recap
    ? { text: recap.decisions[0]?.question ?? firstSentence(recap.summary), recap: true }
    : null;
}

export interface NeedWithRecap {
  readonly need: ThreadNeed;
  readonly decision?: RecapDecision;
}

const labelNumber = (need: ThreadNeed) => Number(need.label?.slice(1) ?? Number.NaN);

/**
 * The thread's own needs, in the order it numbered them, each with the recap's thoughts on it.
 * They are joined by label. Without labels only a single need and a single decision are certain to
 * be the same, and a decision that matches none is left out: the thread knows what it asked.
 */
export function needsWithRecap(
  needs: ReadonlyArray<ThreadNeed>,
  decisions: ReadonlyArray<RecapDecision>,
): ReadonlyArray<NeedWithRecap> {
  const ordered = needs.every((need) => need.label !== undefined)
    ? needs.toSorted((a, b) => labelNumber(a) - labelNumber(b))
    : needs;
  const only = needs.length === 1 && decisions.length === 1 ? decisions[0] : undefined;
  return ordered.map((need) => {
    const labelled = decisions.filter(
      (decision) => decision.label !== undefined && decision.label === need.label,
    );
    const isUnique = needs.filter((other) => other.label === need.label).length === 1;
    const decision =
      labelled.length === 1 && isUnique
        ? labelled[0]
        : only !== undefined && (only.label === undefined || need.label === undefined)
          ? only
          : undefined;
    return decision === undefined ? { need } : { need, decision };
  });
}
