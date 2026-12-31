/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { SnoozePreset } from "../../Sidebar.snooze";
import { isLastCustomSnooze } from "../../lastCustomSnooze";
import {
  snoozeNeeds,
  type SkipReason,
  type SnoozePreview,
} from "@tscode/shared/mobile-spaces/bulkSnooze";
import type { SnoozeNode, SnoozeViewInput } from "@tscode/shared/mobile-spaces/snoozeView.logic";

export type Column = "needs" | "threads";
export type Action = SnoozePreview["action"];
export const columns = { needs: "Needs you", threads: "Threads" };

export function initialUntil(presets: readonly SnoozePreset[], now: Date) {
  const morning = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9).getTime();
  const distance = (preset: SnoozePreset) => Math.abs(Date.parse(preset.snoozedUntil) - morning);
  return (
    presets.find(isLastCustomSnooze) ??
    presets.reduce((a, b) => (distance(a) <= distance(b) ? a : b))
  ).snoozedUntil;
}

export function toggle(keys: ReadonlySet<string>, key: string) {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
}

export interface TableRow {
  node: SnoozeNode;
  depth: number;
  space: string | null;
  expanded: boolean;
  earlierUntil?: number | undefined;
  unchecked?: boolean;
  more?: { key: string; count: number };
}

interface HeldOrder {
  source: readonly SnoozeNode[];
  nodes: readonly SnoozeNode[];
  extra: ReadonlySet<string>;
}

// Keep the order from the first look, including inside folds and across both filters.
export function holdOrder(source: readonly SnoozeNode[], previous?: HeldOrder): HeldOrder {
  const extra = new Set<string>();
  if (!previous) return { source, nodes: source, extra };
  const bucket = (node: SnoozeNode) => Number(node.kind === "thread" || node.kind === "loose");
  function arrange(current: readonly SnoozeNode[], before: readonly SnoozeNode[]): SnoozeNode[] {
    const positions = new Map(before.map((node, i) => [node.key, i]));
    const rank = (node: SnoozeNode) => positions.get(node.key) ?? before.length;
    return current
      .toSorted((a, b) => bucket(a) - bucket(b) || rank(a) - rank(b))
      .map((node) => {
        const old = before[rank(node)];
        if (node.kind === "thread") {
          if (
            previous?.extra.has(node.key) ||
            (node.waits && !node.needs.quiet && (!old?.waits || old.needs.quiet))
          )
            extra.add(node.key);
          return node;
        }
        return { ...node, children: arrange(node.children, old?.children ?? []) };
      });
  }
  const nodes = arrange(source, previous.nodes);
  return { source, nodes, extra };
}

function partialEnd(thread: SnoozeViewInput["threads"][number], input: SnoozeViewInput) {
  const { ids, questions, remembered } = snoozeNeeds(
    thread,
    input.rolledNeeds(thread),
    input.choices,
    input.allQuestions,
  );
  let end = Infinity;
  for (const id of ids) end = Math.min(end, remembered?.holds[id] ?? Infinity);
  for (const question of questions)
    if (question.snoozedUntil) end = Math.min(end, Date.parse(question.snoozedUntil));
  return Number.isFinite(end) ? end : undefined;
}

/** Count an individual snooze once across copies. Keep the path to each copy in the filter. */
export function snoozedRows(nodes: readonly SnoozeNode[], input?: SnoozeViewInput) {
  const candidates = new Map<string, SnoozeViewInput["threads"][number]>();
  if (input) {
    for (const t of input.threads) {
      const key = t.environmentId + ":" + t.id;
      if (
        input.choices.threads.has(key) ||
        input.allQuestions.get(key)?.some((q) => q.snoozedUntil)
      )
        candidates.set(key, t);
    }
  }
  const partial = new Map<string, number>();
  const coveredGroups = new Map<string, "known" | "possible">();
  const keys = new Set<string>();
  const threads = new Set<string>();
  let spaces = 0;
  function visit(node: SnoozeNode, inQuietSpace: boolean): boolean {
    if (input && node.threadKey && node.waits && !node.needs.quiet) {
      const thread = candidates.get(node.threadKey);
      if (thread) {
        candidates.delete(node.threadKey);
        const end = partialEnd(thread, input);
        if (end !== undefined) partial.set(node.threadKey, end);
      }
    }
    if (node.kind === "space" && node.needs.by === "own") spaces++;
    const mixed = !!node.threadKey && partial.has(node.threadKey);
    if (node.threadKey && (mixed || node.needs.by === "own" || node.threads?.quiet))
      threads.add(node.threadKey);
    let covered = node.needs.by === "space";
    for (const child of node.children) if (visit(child, inQuietSpace)) covered = true;
    if (node.scope?.kind === "groups") {
      for (const id of node.scope.ids) {
        if (covered) coveredGroups.set(id, "known");
        // Filtered members count in the totals, but have no row to say what holds them.
        else if (inQuietSpace && node.hidden && node.needs.quiet && !coveredGroups.has(id))
          coveredGroups.set(id, "possible");
      }
    }
    if (
      mixed ||
      node.needs.by ||
      node.needs.quiet ||
      node.threads?.quiet ||
      node.children.some((child) => keys.has(child.key))
    )
      keys.add(node.key);
    return covered;
  }
  for (const node of nodes) visit(node, node.kind === "space" && node.needs.by === "own");
  return { count: spaces + threads.size, keys, partial, coveredGroups };
}

export function visibleRows(
  nodes: readonly SnoozeNode[],
  toggled: ReadonlySet<string>,
  full: ReadonlySet<string>,
  only: ReadonlySet<string> | null,
  details?: {
    extra: ReadonlySet<string>;
    partial: ReadonlyMap<string, number>;
    unchecked: ReadonlySet<string>;
  },
) {
  const rows: TableRow[] = [];
  function visit(node: SnoozeNode, depth: number, space: string | null) {
    const section = node.kind === "space" || node.kind === "loose";
    const expanded = (section || !!only) !== toggled.has(node.key);
    const thread = node.threadKey;
    rows.push({
      node,
      depth,
      space,
      expanded,
      earlierUntil: thread ? details?.partial.get(thread) : undefined,
      unchecked: !!thread && !!details?.unchecked.has(thread),
    });
    if (!expanded) return;
    let loose = 0;
    let more = 0;
    for (const child of node.children) {
      if (only && !only.has(child.key)) continue;
      if (
        section &&
        child.kind === "thread" &&
        ++loose > 10 &&
        !full.has(node.key) &&
        !details?.extra.has(child.key)
      )
        more++;
      else visit(child, depth + 1, space);
    }
    if (more) rows[rows.length - 1]!.more = { key: node.key, count: more };
  }
  for (const node of nodes)
    if (!only || only.has(node.key)) visit(node, 0, node.kind === "loose" ? null : node.name);
  return rows;
}

export function outsideLabel({ node, space }: TableRow) {
  if (!node.outside) return "";
  return node.outside + (space ? " outside " + space : " in a Space");
}

export function canApply(preview: SnoozePreview, space: boolean, now = Date.now()) {
  return (
    (space ? preview.refusal === null : preview.threads > 0 || preview.requests > 0) &&
    (preview.until === null || Date.parse(preview.until) > now)
  );
}

export function cell(
  row: TableRow,
  column: Column,
  when: (ms: number) => string,
): { label: string; action: Action | null } {
  const { node, space } = row;
  const state = node[column];
  const needs = column === "needs";
  if (!node.scope) return { label: "–", action: null };
  if (node.kind === "space" && !needs) return { label: "Requests only", action: null };
  if (!needs && node.waits === "approval") return { label: "Waiting for approval", action: null };
  if (!state) return { label: "Unavailable", action: null };
  const { total, quiet, until, by } = state;
  const time = until === null ? "" : " · until " + when(until);
  if (node.kind === "space")
    return by === "own"
      ? { label: "Wake" + time, action: "release" }
      : { label: "Quiet Space", action: "hold" };
  if (needs && row.earlierUntil !== undefined)
    return { label: "Put aside the rest · first until " + when(row.earlierUntil), action: "hold" };
  if (needs && !total && row.unchecked) return { label: "Not checked", action: null };
  if (total === 0) return { label: needs ? "Nothing waiting" : "Unavailable", action: null };
  const wake = needs ? "release" : "wake";
  const snooze = needs ? "hold" : "sleep";
  if (node.kind === "thread" && needs && by === "thread")
    return { label: "With thread" + time, action: wake };
  if (node.kind === "thread" && needs && by === "space")
    return {
      label: (node.alsoIn.length || !space ? "With its Spaces" : "With " + space) + time,
      action: wake,
    };
  if (!quiet) {
    const count = node.kind === "thread" && total === 1 ? "" : " " + total;
    return { label: (needs ? "Put aside" : "Snooze") + count, action: snooze };
  }
  if (node.kind === "thread" && quiet === total) return { label: "Wake" + time, action: wake };
  return {
    label: quiet + " of " + total + (until === null ? " quiet" : " · first until " + when(until)),
    action: quiet < total ? snooze : wake,
  };
}

const reasons: Record<SkipReason, string> = {
  approval: "waiting for approval",
  request: "another request is waiting",
  guest: "guest message",
  starting: "just started",
  offline: "machine isn’t connected",
  "not-allowed": "no permission",
  refused: "can only be changed on the Mac this one follows",
  unsure: "may belong to another captain",
};

function count(n: number, singular: string) {
  return n + " " + singular + (n === 1 ? "" : "s");
}

/** A partial result lists the skips, but doesn't say how many requests succeeded. */
export function resultTitle(
  node: SnoozeNode,
  preview: SnoozePreview,
  incomplete: boolean,
  end: string,
) {
  const { action, requests, threads } = preview;
  const needs = action === "hold" || action === "release";
  if (action === "release" && !requests) return "Updated request snoozes in " + node.name + ".";
  const verb = action === "hold" ? "Put aside" : action === "sleep" ? "Snoozed" : "Woke";
  if (!needs && node.kind === "thread") return verb + " " + node.name + end + ".";
  const noun = needs ? "request" : "thread";
  const subject = incomplete ? noun + "s" : count(needs ? requests : threads, noun);
  return verb + " " + subject + " in " + node.name + end + ".";
}

const actionLabels = { hold: "Put aside", release: "Wake", sleep: "Snooze", wake: "Wake" };
const actionDetails = {
  hold: "Only current requests are set aside. New ones still appear.",
  release: "Show these requests again. Threads asleep with a request wake too.",
  sleep: "Hides the threads and their requests. Existing request deadlines are kept.",
  wake: "Wake these threads. Separate request and Space holds still apply.",
};

export function stillShownText(preview: SnoozePreview) {
  const titles = preview.stillShown.slice(0, 3).map((t) => t.title);
  const more = preview.stillShown.length - titles.length;
  if (more) titles.push("and " + more + " more");
  return titles.length ? "Another awake Space still shows " + titles.join(", ") + "." : "";
}

export function previewText(
  row: TableRow,
  preview: SnoozePreview,
  coveredGroups: ReadonlyMap<string, "known" | "possible">,
) {
  const { action, requests, threads, approvals, kept, skipped } = preview;
  const { node } = row;
  const space = node.kind === "space";
  const needs = action === "hold" || action === "release";
  const wake = action === "wake" || action === "release";
  const stillQuiet = !space && action === "release" && !requests && threads > 0;
  const verb = space ? (wake ? "Wake" : "Quiet") : stillQuiet ? "Update" : actionLabels[action];
  const quantity = needs ? count(requests, "request") : count(threads, "thread");
  const subject = space
    ? node.name
    : (stillQuiet ? "request snoozes" : quantity) + " · " + node.name;
  const effect = space
    ? wake
      ? "New requests return. Individual deadlines and other Space rules stay in place."
      : "Includes new requests until the deadline. You can still see them inside " + node.name + "."
    : stillQuiet
      ? "Other snoozes still cover these requests. Threads asleep with a request wake too."
      : actionDetails[action];
  let warning = "";
  if (action === "release" && !space && preview.refusal === null) {
    const groups = node.scope?.kind === "groups" ? [...node.scope.ids] : [];
    if (node.needs.by === "space" || groups.some((id) => coveredGroups.get(id) === "known"))
      warning = "New requests from these threads show too, until the Space wakes.";
    else if (groups.some((id) => coveredGroups.has(id)))
      warning =
        "If a Space covers a filtered thread’s requests, new ones show too until the Space wakes.";
  }
  const detail = [
    warning,
    effect,
    space && requests ? count(requests, "current request") + " affected." : "",
    !wake && approvals ? "Includes " + count(approvals, "approval") + "." : "",
    kept ? count(kept, "existing end time") + " kept." : "",
    node.outside ? outsideLabel(row) + "." : "",
    node.hidden ? node.hidden + " hidden by your filters." : "",
    preview.unread
      ? "Couldn’t check the last reply of " +
        count(preview.unread, "thread") +
        ", so a request there may be missing."
      : "",
    !wake ? stillShownText(preview) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    verb,
    title: verb + " " + subject,
    detail,
    skips: skipped.map(({ key, title, reason }) => ({
      key,
      text: title + " · " + reasons[reason],
    })),
  };
}
