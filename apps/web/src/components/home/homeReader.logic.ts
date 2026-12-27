/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-reader): Orca and super.engineering sessions waiting on Thomas, read from
// Switchboard's `GET /reader/home`. See fork/features/home-reader.md.

import { parseRecaps, type ReaderRecap } from "./homeRecaps.logic";

export type ReaderApp = "orca" | "superengineering";

/** One session from the route. Its text never reaches Home: Orc reports none. */
export interface ReaderSession {
  /** A hash of Switchboard's item key: stable across reads, and names nothing. */
  readonly id: string;
  readonly app: ReaderApp;
  readonly title: string;
  readonly project?: string;
  readonly machine?: string;
  readonly kind: string;
  /** When it started asking or finished; absent when its app didn't say. */
  readonly since?: string;
  /** From an earlier read: the latest read of its Mac or app failed. */
  readonly stale?: true;
}

export interface ReaderWarning {
  readonly code: string;
  readonly machine?: string;
  readonly app?: ReaderApp;
  readonly lastOkAt?: string;
}

export interface ReaderAnswer {
  readonly generatedAt: string;
  readonly sessions: ReadonlyArray<ReaderSession>;
  readonly truncated: boolean;
  readonly warnings: ReadonlyArray<ReaderWarning>;
  /** Custom (tkstang/home-recaps): of T3's own threads. */
  readonly recaps: ReadonlyArray<ReaderRecap>;
}

export type ReaderPlacement = "mixed" | "own" | "hidden";

export const APP_LABEL: Record<ReaderApp, string> = {
  orca: "Orca",
  superengineering: "super.engineering",
};

const ASKING = new Set(["question", "approval", "request"]);
const KIND_LABEL: Record<string, string> = {
  question: "Question",
  approval: "Approval",
  request: "Request",
};

/** `<endpoint>/reader/home`, tolerating a trailing slash; undefined when not http(s). */
export function readerUrl(endpoint: string): string | undefined {
  let url: URL;
  try {
    url = new URL(endpoint.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/reader/home`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;
const app = (value: unknown): ReaderApp | undefined =>
  value === "orca" || value === "superengineering" ? value : undefined;

/** The route's answer, checked field by field; null when it isn't a version 1 answer. */
export function parseReaderAnswer(body: unknown): ReaderAnswer | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  if (record.v !== 1 || !Array.isArray(record.sessions)) return null;
  const sessions = record.sessions.flatMap((entry): ReaderSession[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const id = text(item.id);
    const which = app(item.app);
    const kind = text(item.kind);
    if (id === undefined || which === undefined || kind === undefined) return [];
    // Only sessions that ask, or finished unread, belong in the Inbox.
    if (!ASKING.has(kind) && kind !== "finished") return [];
    const project = text(item.project);
    const machine = text(item.machine);
    const since = text(item.since);
    return [
      {
        id,
        app: which,
        title: text(item.title) ?? "Untitled",
        kind,
        ...(project === undefined ? {} : { project }),
        ...(machine === undefined ? {} : { machine }),
        ...(since === undefined || Number.isNaN(Date.parse(since)) ? {} : { since }),
        ...(item.stale === true ? { stale: true as const } : {}),
      },
    ];
  });
  const warnings = (Array.isArray(record.warnings) ? record.warnings : []).flatMap(
    (entry): ReaderWarning[] => {
      if (typeof entry !== "object" || entry === null) return [];
      const item = entry as Record<string, unknown>;
      const code = text(item.code);
      if (code === undefined) return [];
      const machine = text(item.machine);
      const which = app(item.app);
      const lastOkAt = text(item.lastOkAt);
      return [
        {
          code,
          ...(machine === undefined ? {} : { machine }),
          ...(which === undefined ? {} : { app: which }),
          ...(lastOkAt === undefined ? {} : { lastOkAt }),
        },
      ];
    },
  );
  return {
    generatedAt: text(record.generatedAt) ?? "",
    sessions,
    truncated: record.truncated === true,
    warnings,
    recaps: parseRecaps(record.recaps),
  };
}

/** What hiding a row remembers: it shows again once either changes. */
export const sessionFingerprint = (session: Pick<ReaderSession, "kind" | "since">) =>
  `${session.kind}|${session.since ?? ""}`;

export type HiddenSessions = Readonly<Record<string, string>>;

export function isSessionHidden(session: ReaderSession, hidden: HiddenSessions): boolean {
  return hidden[session.id] === sessionFingerprint(session);
}

/**
 * Forgets hidden rows that changed or left the list, so one that comes back shows. A cut-off
 * answer can drop rows that are still there, so it forgets only the changed ones.
 */
export function pruneHiddenSessions(hidden: HiddenSessions, answer: ReaderAnswer): HiddenSessions {
  const listed = new Map(answer.sessions.map((session) => [session.id, session]));
  const next: Record<string, string> = {};
  for (const [id, fingerprint] of Object.entries(hidden)) {
    const session = listed.get(id);
    if (session === undefined ? answer.truncated : sessionFingerprint(session) === fingerprint)
      next[id] = fingerprint;
  }
  return next;
}

export type ReaderSectionId = "needs" | "ready" | "apps";

export interface ReaderRow {
  readonly key: string;
  readonly section: ReaderSectionId;
  readonly session: ReaderSession;
  readonly needsYou: boolean;
  /** Shown dimmed: from an earlier read of its Mac or app, or Switchboard isn't answering. */
  readonly dimmed: boolean;
}

/**
 * The rows Home shows. Mixed in, they join Needs you and Ready for you after T3's own rows;
 * in their own group they list under Other apps. Within a section, the longest wait comes first.
 */
export function deriveReaderRows(
  answer: ReaderAnswer | null,
  options: {
    readonly placement: ReaderPlacement;
    readonly hidden: HiddenSessions;
    readonly unreachable: boolean;
  },
): ReadonlyArray<ReaderRow> {
  if (answer === null || options.placement === "hidden") return [];
  return answer.sessions
    .filter((session) => !isSessionHidden(session, options.hidden))
    .map((session) => {
      const needsYou = session.kind !== "finished";
      return {
        key: `reader:${session.id}`,
        section:
          options.placement === "own"
            ? ("apps" as const)
            : needsYou
              ? ("needs" as const)
              : ("ready" as const),
        session,
        needsYou,
        dimmed: options.unreachable || session.stale === true,
      };
    })
    .sort(
      (a, b) =>
        Number(b.needsYou) - Number(a.needsYou) ||
        // A session with no time goes last: it can't say how long it has waited.
        (a.session.since ?? "￿").localeCompare(b.session.since ?? "￿"),
    );
}

export function kindLabel(kind: string): string | null {
  return KIND_LABEL[kind] ?? null;
}

/** Why the last request failed, if it did. */
export type ReaderFailure =
  | "unreachable"
  | "no-token"
  | "token-refused"
  | "not-ready"
  | "bad-answer";

/** One line per thing Switchboard couldn't read, or why it isn't answering. */
export function readerNotes(input: {
  readonly answer: ReaderAnswer | null;
  readonly failure: ReaderFailure | null;
  /** When Switchboard last answered, in ms. */
  readonly answeredAt: number | null;
  readonly formatTime: (ms: number) => string;
}): ReadonlyArray<string> {
  const notes: string[] = [];
  const since =
    input.answeredAt === null
      ? ""
      : ` What it supplies is from ${input.formatTime(input.answeredAt)}.`;
  if (input.failure === "no-token")
    notes.push(
      "Add the reader token in Settings › Custom T3 › Home to list Orca and super.engineering and show recaps.",
    );
  else if (input.failure === "token-refused")
    notes.push("Switchboard refused the reader token. Check Settings › Custom T3 › Home.");
  else if (input.failure === "not-ready") notes.push(`Switchboard is still starting.${since}`);
  else if (input.failure !== null) notes.push(`Switchboard isn’t answering.${since}`);
  if (input.answer === null) return notes;
  for (const warning of input.answer.warnings) {
    const appName = warning.app === undefined ? undefined : APP_LABEL[warning.app];
    if (warning.machine === undefined)
      notes.push("Switchboard couldn’t read Orc. Its sessions may be out of date.");
    else if (warning.code === "rows-dropped")
      notes.push(`Some sessions on the ${warning.machine} didn’t fit in its report.`);
    else if (appName !== undefined && warning.code === "partial-read") {
      // With a last good read, some of the rows shown are from that one.
      const older = warning.lastOkAt === undefined ? "" : " Its rows may be out of date.";
      notes.push(
        `Some ${appName} sessions on the ${warning.machine} couldn’t be read fully.${older}`,
      );
    } else if (appName !== undefined)
      notes.push(
        `Couldn’t read ${appName} on the ${warning.machine}. Its rows may be out of date.`,
      );
    else notes.push(`Couldn’t reach the ${warning.machine}. Its rows may be out of date.`);
  }
  if (input.answer.truncated) notes.push("Some sessions were left off: too many to list.");
  return [...new Set(notes)];
}
