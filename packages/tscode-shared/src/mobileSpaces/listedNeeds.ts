// Custom (tkstang/listed-questions): a report names the threads whose live questions take its place.
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Atom from "effect/reactivity/Atom";
import {
  hasThreadLinks,
  replaceThreadLinks,
  threadLinkCandidates,
  threadLinkLabelText,
  type ThreadLink,
} from "@t3tools/shared/threadLinks";
import { type CaptainTeam, isClosedThread, teamPlaces } from "./captainTeams.logic.ts";
import {
  orderQuestions,
  type OpenQuestion,
  type QuestionGroups,
  threadsUnder,
} from "./openQuestions.logic.ts";
import { aroundClosingNeeds, newestWithNeeds, readClosingNeeds } from "./replyNeeds.logic.ts";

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

export const startsWithThreadLink = (line: string) => leadingThread(line) !== undefined;

/** Read in report order before the card sorts by urgency. */
export function readListedNeeds(message: string, owner: ScopedThreadRef) {
  if (!hasThreadLinks(message)) return null;
  const closing = readClosingNeeds(message, () => [], startsWithThreadLink);
  if (!closing) return null;
  const links: { keys: string[]; label: string; detail: string }[] = [];
  const targets: string[][] = [];
  const details = new Set<string>();
  const own = new Set<string>();
  for (const need of closing.needs) {
    const first = need.onPage ? undefined : leadingThread(need.detail);
    const link = first?.link;
    // Only v2 names the machine and thread directly. A v1 link may open on a different machine.
    const keys =
      link?.environmentId && !link.hosted
        ? threadLinkCandidates(link, owner.environmentId).map(scopedThreadKey)
        : [];
    if (!first || !keys.length || keys.includes(scopedThreadKey(owner))) {
      targets.push([]);
      own.add(need.detail);
      continue;
    }
    targets.push(keys);
    links.push({ keys, detail: need.detail, label: threadLinkLabelText(first.label ?? "").trim() });
    details.add(need.detail);
  }
  if (!links.length) return null;
  // A literal percent escape can be part of the ID. Only try decoding if the written ID has no questions.
  const openThreads = (
    hasQuestions: (key: string) => boolean,
    related?: ReadonlyMap<string, unknown>,
  ) => {
    const threads = new Map<string, string>();
    for (const { keys, label } of links) {
      const key = keys.find(hasQuestions);
      if (key && (!related || related.has(key)) && !threads.has(key)) threads.set(key, label);
    }
    return threads;
  };
  const { others, after, hasListedContinuation } = closing;
  return {
    openThreads,
    details,
    own,
    all: own.size === 0,
    others,
    links,
    targets,
    after,
    hasListedContinuation,
  };
}

/** One that was cut off can end in half a line. */
export const isFinishedReply = (streaming: boolean, status: string | undefined) =>
  !streaming && (status === undefined || status === "completed");

// The panel follows the owner’s isolated timeline even when the row is off screen.
export function createListedNeedsAtom(
  rowsFor: (ref: ScopedThreadRef) => Atom.Atom<OrchestrationV2ThreadProjection["visibleTurnItems"]>,
) {
  return Atom.family((key: string | null) => {
    const ref = key && parseScopedThreadKey(key);
    if (!ref) return Atom.make(null);
    const rows = rowsFor(ref);
    const newest = Atom.make(
      (get) =>
        newestWithNeeds(get(rows), ({ item }) =>
          item.type === "assistant_message" && isFinishedReply(item.streaming, item.status)
            ? item
            : null,
        )?.item,
    );
    return Atom.make((get) => {
      const item = get(newest);
      if (item?.type !== "assistant_message") return null;
      return { messageId: item.messageId, listed: readListedNeeds(item.text, ref) };
    });
  });
}

export interface QuestionSources {
  readonly shells: ReadonlyMap<
    string,
    Pick<EnvironmentThreadShell, "title"> & Parameters<typeof isClosedThread>[0]
  >;
  readonly parentOf: (key: string, lead: string) => string | null | undefined;
  readonly teams: readonly CaptainTeam[];
  readonly rest?: ReadonlyMap<string, boolean> | undefined;
  readonly metas?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
}

export function relatedQuestionThreads(
  lead: string,
  keys: readonly string[],
  { shells, parentOf, teams, rest, metas }: QuestionSources,
) {
  const parent = (key: string) => parentOf(key, lead);
  const related = new Map<string, "under" | "crew">();
  for (const key of threadsUnder(lead, keys, parent, metas)) related.set(key, "under");
  if (teams.some(({ captain }) => captain === lead)) {
    const { places } = teamPlaces(
      teams,
      keys,
      parent,
      (key) => shells.get(key)?.title,
      rest,
      (key) => isClosedThread(shells.get(key)),
    );
    for (const [key, place] of places) if (place.captain === lead) related.set(key, "crew");
  }
  related.delete(lead);
  return related;
}

type Report = ReturnType<typeof readListedNeeds>;

/** Resolve an ambiguous ID before testing membership, so another spelling can't hide the wrong row. */
export function relatedListedNeeds(
  report: Report,
  byThread: QuestionGroups["byThread"],
  sources: QuestionSources,
  lead: string,
  hasOwnQuestions = false,
) {
  if (!report) return null;
  const related = relatedQuestionThreads(
    lead,
    report.links.flatMap(({ keys }) => keys),
    sources,
  );
  const links = report.links.filter(({ keys }) => {
    const key = keys.find((id) => byThread.has(id)) ?? keys.find((id) => sources.shells.has(id));
    return key ? related.has(key) : keys.some((id) => related.has(id));
  });
  const details = new Set(links.map(({ detail }) => detail));
  // The lead's own questions still replace its reminders, never a request about an unrelated thread.
  if (hasOwnQuestions) for (const detail of report.own) details.add(detail);
  if (!details.size) return null;
  return {
    details,
    all: (report.all || hasOwnQuestions) && links.length === report.links.length,
    others: report.others,
  };
}

/** Listed threads join the main panel once, even if they also belong under the lead. */
export function leadQuestions(
  leadKey: string | null,
  byThread: QuestionGroups["byThread"],
  report: Report,
  sources: QuestionSources,
) {
  const { shells } = sources;
  const keys = [...byThread.keys()].filter((key) => key !== leadKey);
  if (leadKey === null) return { listed: [], under: [] };
  const related = relatedQuestionThreads(leadKey, keys, sources);
  const listed = report?.openThreads((key) => byThread.has(key), related);
  const unlisted = keys.filter((key) => !listed?.has(key));
  const mates = unlisted.filter((key) => related.get(key) === "crew");
  const askedFirst = new Map(
    orderQuestions(mates.map((key) => byThread.get(key)![0]!)).map((question, at) => [
      question,
      at,
    ]),
  );
  mates.sort(
    (a, b) => askedFirst.get(byThread.get(a)![0]!)! - askedFirst.get(byThread.get(b)![0]!)!,
  );
  const others = unlisted.filter((key) => related.get(key) === "under");
  const group = (key: string) => {
    const ref = parseScopedThreadKey(key);
    if (!ref) return [];
    return [
      {
        key,
        ref,
        title: shells.get(key)?.title.trim() || listed?.get(key),
        questions: byThread.get(key)!,
      },
    ];
  };
  return {
    listed: [...(listed?.keys() ?? []), ...mates].flatMap(group),
    under: others.flatMap(group),
  };
}

export function mainQuestions(
  own: readonly OpenQuestion[],
  listed: ReturnType<typeof leadQuestions>["listed"],
) {
  return [
    ...own.map((question) => ({ question, from: null })),
    ...listed.flatMap((from) => from.questions.map((question) => ({ question, from }))),
  ];
}

/** Leave the report's own rows in place. Unrecognized lines never had a row to hide. */
export function needsReplacement(
  text: string,
  listed: ReturnType<typeof relatedListedNeeds>,
  ready: boolean,
  alreadyReplaced: boolean,
) {
  const replaced = alreadyReplaced || (ready && listed?.all === true);
  const mixed = ready && listed !== null && !replaced;
  const surrounding = replaced ? aroundClosingNeeds(text) : null;
  let around = surrounding === "unclear" ? null : surrounding;
  if (around && listed?.all && listed.others.length) {
    const before = [around.before.trimEnd(), ...listed.others].filter(Boolean).join("\n\n");
    around = { before, after: around.after };
  }
  return { replaced, around, mixed, canToggle: around !== null || mixed };
}
