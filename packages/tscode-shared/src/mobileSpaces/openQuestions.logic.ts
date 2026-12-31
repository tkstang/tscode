// Custom (tkstang/needs-you-panel): questions agents leave open with Switchboard's `needs_you`: its
// list, their order, and the message that answers them. The contract is Switchboard's needs-you page.
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";

import { threadRoots } from "../threadRoots.ts";
import type { SendOutcome } from "./bulkSendTargets.ts";
import { type NeedKind, NEED_KINDS, type NeedTime, NEED_TIMES } from "./replyNeeds.logic.ts";

export interface QuestionOption {
  readonly name: string;
  readonly detail: string | null;
}

export interface OpenQuestion {
  readonly id: string;
  /** Goes up with each change. An answer counts for the one the user saw. */
  readonly revision: number;
  readonly environmentId: string;
  readonly threadId: string;
  readonly kind: NeedKind;
  readonly time: NeedTime | null;
  readonly noRush: boolean;
  /** Such as D1. */
  readonly label: string | null;
  readonly question: string;
  readonly background: string | null;
  readonly options: readonly QuestionOption[];
  readonly recommendation: string | null;
  readonly brief?: string | null;
  readonly askedAt: string;
  readonly changedAt: string | null;
  readonly snoozedUntil: string | null;
}

export interface QuestionList {
  readonly questions: readonly OpenQuestion[];
  readonly truncated: boolean;
}

/** Automatic answers and clearing reports need a complete read since the app came to the front. */
export function createQuestionReads<Access>(
  access: () => Access | null,
  read: (access: Access, current: () => boolean) => Promise<boolean>,
  onFreshChange?: (fresh: boolean) => void,
) {
  let pending: Promise<void> | null = null;
  let fresh = false;
  function setFresh(next: boolean) {
    if (next === fresh) return;
    fresh = next;
    onFreshChange?.(fresh);
  }
  function once(): Promise<void> {
    const source = access();
    if (source === null) return Promise.resolve();
    if (pending) return pending;
    const current = (): boolean => pending === own;
    const own: Promise<void> = read(source, current)
      .then((success) => {
        // If the app returned during this send, join its replacement poll.
        if (!current()) return pending ?? undefined;
        setFresh(success);
      })
      .finally(() => {
        if (current()) pending = null;
      });
    pending = own;
    return own;
  }
  return {
    once,
    fresh: () => fresh,
    beforeReply: (automatic: boolean) => !automatic || fresh || once().then(() => fresh),
    async now() {
      await pending;
      await once();
    },
    reset() {
      pending = null;
      setFresh(false);
    },
  };
}

/** `<endpoint>/reader/<route>`, or undefined when the address is not http(s). */
function readerRouteUrl(endpoint: string, route: string): string | undefined {
  let url: URL;
  try {
    url = new URL(endpoint.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/reader/${route}`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

export const questionsUrl = (endpoint: string) => readerRouteUrl(endpoint, "needs-you");
/** Custom (tkstang/captain-team): Switchboard's captains and their teams. */
export const captainsUrl = (endpoint: string) => readerRouteUrl(endpoint, "captains");

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

function readQuestion(entry: unknown): OpenQuestion[] {
  if (typeof entry !== "object" || entry === null) return [];
  const item = entry as Record<string, unknown>;
  const [id, environmentId, threadId] = [
    text(item.id),
    text(item.environmentId),
    text(item.threadId),
  ];
  const [question, askedAt] = [text(item.question), text(item.askedAt)];
  const kind = NEED_KINDS.find((known) => known === item.kind);
  const { revision } = item;
  const until = text(item.snoozedUntil);
  if (!id || !environmentId || !threadId || !question || !askedAt || !kind) return [];
  if (typeof revision !== "number" || !Number.isInteger(revision)) return [];
  return [
    {
      id,
      revision,
      environmentId,
      threadId,
      kind,
      time: NEED_TIMES.find((known) => known === item.time) ?? null,
      noRush: item.noRush === true,
      label: text(item.label),
      question,
      background: text(item.background),
      options: (Array.isArray(item.options) ? item.options : []).flatMap((option) => {
        const name = text(option?.name);
        return name === null ? [] : [{ name, detail: text(option?.detail) }];
      }),
      recommendation: text(item.recommendation),
      brief: text(item.brief),
      askedAt,
      changedAt: text(item.changedAt),
      snoozedUntil:
        until && /^\d{4}-\d{2}-\d{2}T/.test(until) && Number.isFinite(Date.parse(until))
          ? until
          : null,
    },
  ];
}

/** Switchboard's list, checked field by field, or null when it isn't a version 1 answer. */
export function parseQuestions(body: unknown): QuestionList | null {
  if (typeof body !== "object" || body === null) return null;
  const { v, questions, truncated } = body as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(questions)) return null;
  const read = questions.flatMap(readQuestion);
  // An ID that comes twice can't say which thread an answer belongs to.
  const counts = new Map<string, number>();
  for (const entry of questions) {
    const id = text((entry as { id?: unknown } | null)?.id);
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const unique = read.filter(({ id }) => counts.get(id) === 1);
  return { questions: unique, truncated: truncated === true || unique.length !== questions.length };
}

/** The reader can keep a past time on a question. At that instant it is open again. */
export function isQuestionSnoozed(question: OpenQuestion, now: number): boolean {
  return question.snoozedUntil !== null && Date.parse(question.snoozedUntil) > now;
}

export const questionThreadKey = (question: Pick<OpenQuestion, "environmentId" | "threadId">) =>
  `${question.environmentId}:${question.threadId}`;

type QuestionsByThread = ReadonlyMap<string, readonly OpenQuestion[]>;

export interface QuestionGroups {
  /** Only questions that need an answer now. */
  readonly byThread: QuestionsByThread;
  /** Even a snoozed question replaces the thread’s reply text. */
  readonly allByThread: QuestionsByThread;
}

function group(questions: readonly OpenQuestion[], previous: QuestionsByThread) {
  const entriesByKey = new Map<string, OpenQuestion[]>();
  for (const question of questions) {
    const key = questionThreadKey(question);
    const entries = entriesByKey.get(key);
    if (entries) entries.push(question);
    else entriesByKey.set(key, [question]);
  }
  const grouped = new Map<string, readonly OpenQuestion[]>();
  for (const [key, entries] of entriesByKey) {
    const ordered = orderQuestions(entries);
    const known = previous.get(key);
    grouped.set(key, known && JSON.stringify(known) === JSON.stringify(ordered) ? known : ordered);
  }
  return grouped.size === previous.size &&
    [...grouped].every(([key, entries]) => previous.get(key) === entries)
    ? previous
    : grouped;
}

/** Both views advance on the local clock, even if the last read failed. */
export function groupQuestions(
  state: QuestionGroups & { readonly list: QuestionList | null },
  hidden: (question: OpenQuestion) => boolean,
  now: number,
): QuestionGroups {
  const all: OpenQuestion[] = [];
  const open: OpenQuestion[] = [];
  for (const question of state.list?.questions ?? []) {
    if (hidden(question)) continue;
    const isSnoozed = isQuestionSnoozed(question, now);
    const current =
      isSnoozed || question.snoozedUntil === null ? question : { ...question, snoozedUntil: null };
    if (!isSnoozed) open.push(current);
    all.push(current);
  }
  const byThread = group(open, state.byThread);
  const allByThread = open.length === all.length ? byThread : group(all, state.allByThread);
  return { byThread, allByThread };
}

export type SnoozedQuestion = OpenQuestion & { readonly snoozedUntil: string };

export const snoozedQuestions = (all: readonly OpenQuestion[]) =>
  all
    .filter((q): q is SnoozedQuestion => q.snoozedUntil !== null)
    .sort((a, b) => Date.parse(a.snoozedUntil) - Date.parse(b.snoozedUntil));

/** Snoozes and wakes are sent once. Retrying could undo a later choice on another device. */
export function createQuestionSnoozes<Access extends { readonly url: string }>(input: {
  readonly access: () => Access | null;
  readonly now: () => number;
  readonly state: () => QuestionGroups & { readonly list: QuestionList | null };
  readonly post: (own: Access, body: object) => Promise<{ status: number; body: unknown }>;
  readonly replace: (list: QuestionList) => void;
  readonly refresh: () => Promise<void>;
}) {
  // A read started before a confirmation can bring back the old state.
  let confirmed = 0;
  const currentQuestion = (question: OpenQuestion) =>
    input
      .state()
      .allByThread.get(questionThreadKey(question))
      ?.find((item) => item.id === question.id && item.revision === question.revision);
  async function setQuestionSnooze(
    question: OpenQuestion,
    until: string | null,
    reader: string | null,
  ) {
    const own = input.access();
    // A menu or Undo can outlive its reader or be for an earlier snooze.
    if (
      !own ||
      own.url !== reader ||
      currentQuestion(question)?.snoozedUntil !== question.snoozedUntil
    )
      return "changed";
    const { id, revision } = question;
    const status = until === null ? "open" : "snoozed";
    const response = await input
      .post(own, {
        v: 1,
        id,
        revision,
        status,
        ...(until === null ? {} : { until }),
      })
      .catch(() => null);
    const { list } = input.state();
    if (input.access() !== own || !list || !currentQuestion(question)) return "changed";
    const body =
      response?.status === 200
        ? (response.body as { id?: unknown; status?: unknown } | null)
        : null;
    if (
      body?.id !== id ||
      typeof body.status !== "string" ||
      (body.status !== status && (body.status === "snoozed" || body.status === "open"))
    ) {
      void input.refresh();
      // An older Switchboard doesn't know the status. A current one refuses a time that has passed.
      return response?.status === 400 && until !== null && Date.parse(until) > input.now()
        ? "outdated"
        : "failed";
    }
    confirmed += 1;
    // A closed status means someone else already finished the question.
    const questions = list.questions.flatMap((item) =>
      item.id !== id ? [item] : body.status === status ? [{ ...item, snoozedUntil: until }] : [],
    );
    input.replace({ ...list, questions });
    return body.status;
  }
  return { currentQuestion, setQuestionSnooze, confirmations: () => confirmed };
}

const speed = (time: NeedTime | null) =>
  time === null ? NEED_TIMES.length : NEED_TIMES.indexOf(time);

/** What work waits on first, then the quickest, then the longest waiting. */
export const orderQuestions = (questions: readonly OpenQuestion[]): readonly OpenQuestion[] =>
  [...questions].sort(
    (a, b) =>
      Number(a.noRush) - Number(b.noRush) ||
      speed(a.time) - speed(b.time) ||
      a.askedAt.localeCompare(b.askedAt),
  );

/** The option an agent recommends, when its recommendation starts with the option's whole name. */
export function recommendedOption({ options, recommendation }: OpenQuestion): string | null {
  const said = recommendation?.trim().toLowerCase() ?? "";
  const named = options
    .map(({ name }) => name)
    .filter((name) => {
      const start = name.trim().toLowerCase();
      return said.startsWith(start) && !/^[\p{L}\p{N}]/u.test(said.slice(start.length));
    });
  // "Monday" and "Monday evening" can both fit. The longer one says more.
  return named.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** Why an agent recommends that option, without its name, to show beside it. Null when it says no more. */
export function recommendationReason(question: OpenQuestion): string | null {
  const name = recommendedOption(question);
  if (name === null) return null;
  const rest = question.recommendation!.trim().slice(name.trim().length);
  // Only what parts it from the name: "GPU: -30% latency" keeps its minus.
  const [parting] = /^\s*(?:([,.:;!])\1*|[–—]|-(?=\s))?\s*/u.exec(rest)!;
  const reason = rest.slice(parting.length);
  if (reason === "") return null;
  // "Monday, since the shop is open" goes on as a sentence of its own. "iOS" stays as it is.
  return parting.trim() === "," && /^\p{Ll}+(?=\s)/u.test(reason)
    ? reason[0]!.toUpperCase() + reason.slice(1)
    : reason;
}

const USUAL_ANSWERS: Readonly<Record<NeedKind, string | null>> = {
  approve: "Yes",
  do: "Done",
  review: "Looks good",
  decide: null,
};

/** What a question can be answered with by a click: its options, or what its kind usually takes. */
export function questionChoices(question: OpenQuestion): readonly QuestionOption[] {
  if (question.options.length > 0) return question.options;
  const usual = USUAL_ANSWERS[question.kind];
  return usual === null ? [] : [{ name: usual, detail: null }];
}

export interface QuestionAnswer {
  readonly question: Pick<OpenQuestion, "label" | "question">;
  /** An option's name, or the user's own words. */
  readonly answer: string;
}

/** The user's message: each question as they saw it, quoted, with their answer under it. */
export const answerMessage = (answers: readonly QuestionAnswer[]): string =>
  answers
    .map(({ question: { label, question }, answer }) => {
      const asked = label === null ? question.trim() : `${label}: ${question.trim()}`;
      const quote = asked.split(/\r\n?|\n/).map((line) => `> ${line}`.trimEnd());
      return `${quote.join("\n")}\n\n${answer.trim()}`;
    })
    .join("\n\n");

/**
 * Custom (tkstang/explain-question): asks for more depth. Not a quote, which agents take for the
 * answer and close the question. An agent without the skill can follow the words.
 */
export const explainMessage = ({
  id,
  label,
  question,
}: Pick<OpenQuestion, "id" | "label" | "question">): string =>
  `Before I answer ${label ?? "your question"}, explain it in more detail: "${question.trim().replace(/\s+/g, " ")}"

Use $session:explain-options: the background, what each option means, the trade-offs, and what you recommend. This is not my answer. Leave the question (${id}) open as it is, and don't act on it yet.`;

/**
 * What Switchboard says to closing a question. "open" shows it again as it is now, since a repeat
 * can't close it. "retry" is safe: it closes a question once.
 */
export function closeOutcome(status: number, body?: unknown): "closed" | "open" | "retry" {
  if (status === 409 && (body as { code?: unknown } | null)?.code === "answer-uncertain")
    return "retry";
  if (status === 200 || status === 404) return "closed";
  if (status === 409 || status === 400 || status === 413) return "open";
  return "retry";
}

/** The nearest attachment stops inheritance, unless it's directly under the lead. */
export function threadsUnder(
  leadKey: string,
  keys: readonly string[],
  parentOf: (key: string) => string | null | undefined,
  metas?: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const { roots } = threadRoots(
    keys,
    (key) => (key === leadKey || metas?.has(key) ? key : undefined),
    parentOf,
  );
  const under: string[] = [];
  for (const [key, root] of roots) {
    if (
      key !== leadKey &&
      (root === leadKey || metas?.get(root)?.has(leadKey) || parentOf(root) === leadKey)
    )
      under.push(key);
  }
  return under;
}

const markedThreads = new WeakMap<
  EnvironmentThreadShell,
  { readonly questions: readonly OpenQuestion[]; readonly marked: EnvironmentThreadShell }
>();

/**
 * The thread as one that waits on the user for its open questions, given in order. They stand in for
 * what its last reply says it needs, which mostly says the same.
 */
export function markOpenQuestions(
  thread: EnvironmentThreadShell,
  questions: readonly OpenQuestion[] | undefined,
): EnvironmentThreadShell {
  if (!questions?.length || thread.archivedAt !== null || thread.deletedAt !== null) return thread;
  const known = markedThreads.get(thread);
  // One copy per shell, so memoized rows and sorted lists keep their identity.
  if (known?.questions === questions) return known.marked;
  const { replyAsksInPlace: _inPlace, ...shell } = thread;
  const marked: EnvironmentThreadShell = {
    ...shell,
    replyAsks: true,
    replyNeeds: questions.map(({ kind, time, noRush, question, label }): ThreadNeed => ({
      kinds: [kind],
      time,
      noRush,
      what: question,
      ...(label === null ? {} : { label }),
    })),
    openQuestions: {
      since: questions.map(({ askedAt }) => askedAt).sort()[0]!,
      version: questions.map(({ id, revision }) => `${id}@${revision}`).join(),
    },
  };
  markedThreads.set(thread, { questions, marked });
  return marked;
}

// A retry is the entire original message, in its original order, or nothing.
export interface Picked {
  readonly revision: number;
  readonly threadKey: string;
  readonly pick: { readonly option: string } | { readonly words: string };
}
export type PickGroup = ReadonlyMap<string, Picked>;

type AnswerHold = "snoozing" | "unchecked" | "changed" | "added";

/** All the picked revisions must still be open before a longer list counts as only additions. */
export function checkAnswerGroup(
  isCurrent: boolean,
  shown: readonly OpenQuestion[] | undefined,
  current: readonly OpenQuestion[],
  fresh: boolean,
  snoozing: boolean,
): AnswerHold | null {
  if (shown && snoozing) return "snoozing";
  if (shown && !fresh) return "unchecked";
  if (!isCurrent) return "changed";
  if (shown && shown !== current) return current.length > shown.length ? "added" : "changed";
  return null;
}

/** The panel and the Inbox share picks, including who can retry them. */
export function createAnswerDelivery() {
  const uncertain = new WeakMap<Picked, PickGroup>();
  const pickOutcome = new WeakMap<Picked, "sent" | "failed">();
  async function send(
    own: ReturnType<typeof answerSelection>,
    check: () => AnswerHold | null,
    deliver: (mode: () => "queue" | null) => Promise<SendOutcome>,
  ): Promise<SendOutcome | AnswerHold> {
    let stopped: AnswerHold | null = null;
    const outcome = await deliver(() => {
      stopped = check();
      return stopped ? null : "queue";
    }).catch(() => "unknown" as const);
    const group = new Map(own.map(({ question, picked }) => [question.id, picked]));
    for (const { picked } of own) {
      if (outcome === "unknown") uncertain.set(picked, group);
      if (outcome === "sent") uncertain.delete(picked);
      // Only the Inbox reads this. Even when the panel is waiting for an added question,
      // the Inbox must never send one of the earlier picks alone.
      if (outcome !== "unknown") pickOutcome.set(picked, outcome);
    }
    return stopped ?? outcome;
  }
  return { uncertain, pickOutcome, send };
}

// Dismiss and snooze are reversible. Keep the warning with the revision even while hidden.
export function createAnswerWarnings() {
  const warnings = new Map<string, { threadKey: string; revision: number; message: string }>();
  function messageFor(question: OpenQuestion) {
    const warning = warnings.get(question.id);
    return warning?.revision === question.revision &&
      warning.threadKey === questionThreadKey(question)
      ? warning.message
      : undefined;
  }
  return {
    set(id: string, { threadKey, revision }: Picked, message: string) {
      warnings.set(id, { threadKey, revision, message });
    },
    clear(threadKey?: string) {
      if (!threadKey) return warnings.clear();
      for (const [id, warning] of warnings)
        if (warning.threadKey === threadKey) warnings.delete(id);
    },
    get size() {
      return warnings.size;
    },
    visible({
      byThread,
      list,
    }: Pick<QuestionGroups, "byThread"> & { readonly list: QuestionList | null }) {
      const problems: Record<string, string> = {};
      if (list && !list.truncated && warnings.size) {
        const known = new Set(list.questions.filter(messageFor).map((q) => q.id));
        for (const id of warnings.keys()) if (!known.has(id)) warnings.delete(id);
      }
      if (warnings.size) {
        for (const [thread, questions] of byThread) {
          for (const question of questions) {
            const message = messageFor(question);
            if (message) problems[thread] = message;
          }
        }
      }
      return problems;
    },
  };
}

/** A broken group has no safe retry. Discard its picks together so Send cannot take a subset. */
export function brokenRetryPicks(
  picks: Readonly<Record<string, Picked>>,
  uncertain: WeakMap<Picked, PickGroup>,
  open: QuestionGroups["byThread"],
) {
  const groups = new Set(Object.values(picks).map((picked) => uncertain.get(picked)));
  const dropped = new Map<string, Picked>();
  for (const group of groups) {
    if (!group) continue;
    const intact = [...group].every(
      ([id, picked]) =>
        picks[id] === picked &&
        open.get(picked.threadKey)?.some((q) => q.id === id && q.revision === picked.revision),
    );
    if (!intact)
      for (const [id, picked] of group) if (picks[id] === picked) dropped.set(id, picked);
  }
  return dropped;
}

export function answerSelection(
  questions: readonly OpenQuestion[],
  picks: Readonly<Record<string, Picked>>,
  uncertain: WeakMap<Picked, PickGroup>,
  only?: PickGroup,
) {
  const selected = questions.flatMap((question) => {
    const picked = picks[question.id];
    if (
      !picked ||
      picked.revision !== question.revision ||
      picked.threadKey !== questionThreadKey(question)
    )
      return [];
    if (only && only.get(question.id) !== picked) return [];
    const original = uncertain.get(picked);
    if (original && original !== only) return [];
    const answer = ("option" in picked.pick ? picked.pick.option : picked.pick.words).trim();
    return answer ? [{ question, picked, answer }] : [];
  });
  if (!only) return selected;
  if (selected.length !== only.size) return [];
  if (!selected.length || uncertain.get(selected[0]!.picked) !== only) return selected;
  const byId = new Map(selected.map((item) => [item.question.id, item]));
  return [...only.keys()].map((id) => byId.get(id)!);
}
