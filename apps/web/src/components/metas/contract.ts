// Custom (tkstang/metas-panels)
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const time = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/),
  Schema.makeFilter((value) => Number.isFinite(Date.parse(value))),
);
const id = Schema.String.check(Schema.isPattern(/^[\w-]+$/));
const sha = Schema.String.check(Schema.isPattern(/^(?:[a-f\d]{40}|[a-f\d]{64})$/i));
const label = Schema.String.check(Schema.makeFilter((value) => value.trim().length > 0));
const list = Schema.Array(Schema.Unknown);
const optionalText = Schema.NullOr(Schema.String);
const session = Schema.Struct({
  role: Schema.Literals(["lead", "contributor"]),
  since: time,
  threadLink: Schema.NullOr(
    Schema.String.check(
      Schema.makeFilter(
        (href) => href.startsWith("t3-thread://") && parseThreadLinkHref(href) !== null,
      ),
    ),
  ),
});
const entry = Schema.Struct({
  id,
  alias: label,
  name: label,
  description: Schema.String,
  kind: Schema.Literals(["area", "portfolio", "project", "mission"]),
  revision: count,
  lastActivityAt: Schema.NullOr(time),
  closed: Schema.NullOr(Schema.Struct({ at: time, outcome: optionalText })),
  sessions: list,
  parents: list,
  children: list,
});
const index = Schema.Struct({ generatedAt: time, metas: list });
const note = { body: Schema.String, savedAt: time };
const details = Schema.Struct({
  meta: entry,
  workspaceCommit: sha,
  checkpoint: Schema.NullOr(Schema.Struct(note)),
  rollup: Schema.NullOr(Schema.Struct({ ...note, due: Schema.Boolean })),
  openTasks: list,
  proposals: list,
  inboxWaiting: count,
});
const task = Schema.Struct({
  id,
  title: label,
  status: Schema.Literals(["open", "in-progress"]),
  nextAction: optionalText,
  blocker: optionalText,
});
const proposal = Schema.Struct({ id, statement: label });
const listing = Schema.Struct({ commit: sha, files: list, folded: list });
const folded = Schema.Struct({ path: Schema.Literal("records"), fileCount: count });
const file = Schema.Struct({
  path: Schema.String.check(Schema.makeFilter(validPath)),
  size: count,
});

function decoder<T>(schema: Schema.Decoder<T>) {
  const decode = Schema.decodeUnknownOption(schema);
  return (value: unknown) => Option.getOrNull(decode(value));
}
/** Drops entries that don't fit and records it, so a shorter list never reads as the whole one. */
function reading() {
  const answer = {
    incomplete: false,
    entries<T>(schema: Schema.Decoder<T>, values: readonly unknown[]) {
      const read = values.map(decoder(schema)).filter((value) => value !== null);
      if (read.length < values.length) answer.incomplete = true;
      return read;
    },
  };
  return answer;
}
type Reading = ReturnType<typeof reading>;

function cleanMeta(value: typeof entry.Type, answer: Reading) {
  return {
    ...value,
    sessions: answer
      .entries(session, value.sessions)
      .sort((a, b) => Date.parse(b.since) - Date.parse(a.since)),
    parents: answer.entries(id, value.parents),
    children: answer.entries(id, value.children),
  };
}

export type Meta = ReturnType<typeof cleanMeta>;
export type Index = Map<string, Meta> & { incomplete?: boolean };
export type Details = NonNullable<ReturnType<typeof parseDetails>>;
export type Listing = NonNullable<ReturnType<typeof parseListing>>;

export function parseIndex(value: unknown): Index | null {
  const result = decoder(index)(value);
  if (!result) return null;
  const answer = reading();
  const metas = new Map<string, Meta>();
  for (const item of answer.entries(entry, result.metas))
    metas.set(item.id, cleanMeta(item, answer));
  return Object.assign(metas, { incomplete: answer.incomplete });
}

export function parseDetails(value: unknown, expectedId: string) {
  const result = decoder(details)(value);
  if (!result || result.meta.id !== expectedId) return null;
  const answer = reading();
  const read = {
    ...result,
    meta: cleanMeta(result.meta, answer),
    openTasks: answer
      .entries(task, result.openTasks)
      .sort((a, b) => Number(!!b.blocker) - Number(!!a.blocker)),
    proposals: answer.entries(proposal, result.proposals),
  };
  return { ...read, incomplete: answer.incomplete };
}

export function parseListing(value: unknown, commit: string, records: boolean) {
  const result = decoder(listing)(value);
  if (!result || result.commit !== commit) return null;
  const answer = reading();
  const listed = answer.entries(file, result.files);
  const files = listed.filter((item) => item.path.startsWith("records/") === records);
  return {
    commit,
    files,
    records: records ? 0 : (answer.entries(folded, result.folded)[0]?.fileCount ?? 0),
    incomplete: answer.incomplete || files.length < listed.length,
  };
}

export function matchThread(metas: Index | null, thread: ScopedThreadRef, includeClosed = false) {
  let match: { meta: Meta; session: Meta["sessions"][number] } | undefined;
  if (metas)
    for (const meta of metas.values()) {
      if (!includeClosed && meta.closed) continue;
      for (const item of meta.sessions) {
        const link = item.threadLink && parseThreadLinkHref(item.threadLink);
        if (
          !link ||
          link.environmentId !== thread.environmentId ||
          link.threadId !== thread.threadId
        )
          continue;
        if (
          !match ||
          (item.role === match.session.role
            ? Date.parse(item.since) > Date.parse(match.session.since)
            : item.role === "lead")
        )
          match = { meta, session: item };
      }
    }
  return match;
}

export function linkedMetas(meta: Meta, metas: Index, includeClosed = false) {
  const linked = (ids: string[], parent: boolean) =>
    ids.flatMap((key) => {
      const item = metas.get(key);
      return item && (includeClosed || !item.closed) ? [{ meta: item, parent }] : [];
    });
  const activity = (item: Meta) => (item.lastActivityAt ? Date.parse(item.lastActivityAt) : 0);
  return [
    ...linked(meta.parents, true),
    ...linked(meta.children, false).sort((a, b) => activity(b.meta) - activity(a.meta)),
  ];
}

function validPath(path: string) {
  return (
    path.length <= 1024 &&
    !/%[a-f\d]{2}/i.test(path) &&
    !/[\\\p{Cc}]/u.test(path) &&
    !/^[a-z]:/i.test(path) &&
    path
      .split("/")
      .every((part) => part && part !== ".." && part !== "." && part.toLowerCase() !== ".git")
  );
}

export function metaPath(href: string, source = ""): string | null {
  let path;
  try {
    path = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? "").replace(/:\d+(?::\d+)?$/, "");
  } catch {
    return null;
  }
  if (!path || /^(?:\/|[a-z][\w+.-]*:)|[\\\p{Cc}]/iu.test(path)) return null;
  const parts = source.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") {
      if (!parts.pop()) return null;
    } else if (part && part !== ".") parts.push(part);
  }
  const result = parts.join("/");
  return validPath(result) ? result : null;
}
