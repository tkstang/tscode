/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): an Inbox row's status, with the sidebar's own marks and colors.
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { type Msg, useGT, useMessages } from "gt-react";
// custom: thread icon overrides (tkstang/thread-icons)
import { ThreadIcon } from "../threadIcons/ThreadIcon";
import { CheckIcon, CircleIcon, ClockIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { resolveThreadStatusPresentation, TopStatusIcon } from "../sidebar/SidebarThreadRow";
import { needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import type { InboxReason, InboxRow } from "./homeInbox.logic";
import { WAITING_LABEL } from "./HomePage";
import { useOpenQuestions } from "../../needsYou/openQuestions";
import { useHomeReader, useHomeReaderSettings } from "./homeReader";
import { kindLabel, deriveReaderRows, readerNotes } from "./homeReader.logic";
import { KEPT_MARK } from "./homeStatusColors";

const REASON_STATUS: Record<InboxReason, ThreadListStatus> = {
  approval: "approval",
  input: "input",
  manual: "action",
  blocked: "action",
  request: "request",
  failed: "failed",
  interrupted: "failed",
  limited: "limited",
  finished: "ready",
};

const REASON_LABEL: Record<InboxReason, string | Msg> = {
  ...WAITING_LABEL,
  input: "Question",
  manual: "Manual step",
  interrupted: "Interrupted",
  finished: "Unread result",
};

/** These share a mark with another status, so their rows spell it out. */
const SPELLED_OUT: ReadonlySet<InboxReason> = new Set([
  "manual",
  "blocked",
  "interrupted",
  "limited",
]);

export function useInboxStatus(row: InboxRow, outcome: string | null) {
  const status = useInboxMark(row, outcome);
  return { ...status, threadKey: row.kind === "thread" ? row.key : null };
}

function useInboxMark(row: InboxRow, outcome: string | null) {
  const gt = useGT();
  const messages = useMessages();
  const presented = (status: ThreadListStatus) =>
    resolveThreadStatusPresentation(gt, {
      status,
      goal: false,
      woke: false,
      unread: status === "ready",
    });
  if (outcome !== null) {
    const kept = outcome === "Kept" || outcome === "Read";
    return {
      label: outcome,
      tag: outcome,
      className: kept ? KEPT_MARK : "text-muted-foreground",
      icon: kept ? <CircleIcon aria-hidden /> : <CheckIcon aria-hidden />,
    };
  }
  if (row.kind === "app") {
    const { kind } = row.reader.session;
    const status = presented(
      kind === "finished" ? "ready" : kind === "approval" ? "approval" : "input",
    );
    return {
      label: kindLabel(kind) ?? "Unread result",
      tag: null,
      className: status?.className,
      icon: status ? <TopStatusIcon icon={status.icon} /> : null,
    };
  }
  if (row.reason !== null) {
    const status = presented(REASON_STATUS[row.reason]);
    // custom: a blocked thread that says what it needs (tkstang/needs-kinds)
    const need = row.needs?.[0];
    const label = need ? needName(need) : messages(REASON_LABEL[row.reason]);
    return {
      label,
      tag: SPELLED_OUT.has(row.reason) ? label : null,
      className: status?.className,
      icon: status ? <TopStatusIcon icon={need?.kinds[0] ?? status.icon} /> : null,
    };
  }
  if (row.group === "working") {
    const status = presented(row.running ? "working" : "waiting");
    return {
      label: row.running ? "Working" : "Waiting",
      tag: null,
      className: status?.className,
      icon: status ? <TopStatusIcon icon={status.icon} /> : null,
    };
  }
  return row.group === "snoozed"
    ? {
        label: "Snoozed",
        tag: null,
        className: "text-muted-foreground",
        icon: <ClockIcon aria-hidden />,
      }
    : { label: "Kept", tag: null, className: KEPT_MARK, icon: <CircleIcon aria-hidden /> };
}

export function InboxMark(props: { readonly status: ReturnType<typeof useInboxStatus> }) {
  return (
    <span
      className={cn(
        "flex h-5 shrink-0 items-center [&_svg]:size-3.5 [&_svg]:shrink-0",
        props.status.className,
      )}
    >
      {props.status.icon}
      {props.status.threadKey && (
        <ThreadIcon threadKey={props.status.threadKey} className="ms-1.5 size-3.5" />
      )}
    </span>
  );
}

export const formatClock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Start and Inbox can only say all clear once both Switchboard lists have answered. */
export function useInboxReader() {
  const reader = useHomeReader();
  const { placement, recaps: recapsShown, configured, hasToken } = useHomeReaderSettings();
  const questionsReader = useOpenQuestions((state) => (state.list === null ? null : state.reader));
  const staleSince = useOpenQuestions((state) => state.staleSince);
  const isTruncated = useOpenQuestions((state) => state.list?.truncated === true);
  const apps = deriveReaderRows(reader.answer, {
    placement,
    hidden: reader.hidden,
    unreachable: reader.failure !== null,
  });
  const notes =
    placement === "hidden" && recapsShown === "off"
      ? []
      : readerNotes({
          answer: placement === "hidden" ? null : reader.answer,
          failure: reader.failure,
          answeredAt: reader.answeredAt,
          formatTime: formatClock,
        });
  const switchboardNotes = [
    ...notes,
    ...(staleSince === null ? [] : [`Showing saved questions from ${formatClock(staleSince)}.`]),
    ...(isTruncated ? ["Switchboard sent only part of the open questions."] : []),
  ];
  function coverage(): "ready" | "loading" | "missing" {
    if (!configured || !hasToken) return "ready";
    if (staleSince !== null || isTruncated) return "missing";
    if (questionsReader === null) return reader.failure === null ? "loading" : "missing";
    if (placement === "hidden") return "ready";
    if (notes.length > 0) return "missing";
    return reader.answer === null ? "loading" : "ready";
  }
  return {
    reader,
    placement,
    recapsShown,
    questionsReader,
    apps,
    switchboardNotes,
    coverage: coverage(),
  };
}
