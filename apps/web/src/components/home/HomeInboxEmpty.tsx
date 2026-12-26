/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): the reader once nothing on the list is open. Only a list that heard
// from every machine may say that nothing needs you.
import { CircleCheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button, InlineButton } from "../ui/button";
import { nextToWake, type LiveInbox, type ThreadInboxRow } from "./homeInbox.logic";
import { useInboxMeta } from "./HomeInboxList";
import { admitInboxArrivals, openInboxSide, selectInboxRow } from "./homeInboxPass";
import type { PassView } from "./homeInboxPass.logic";
import { InboxMark, useInboxStatus } from "./homeInboxStatus";
import type { FeedCoverage } from "./homePage.logic";

const WORKERS_SHOWN = 3;

export function HomeInboxEmpty(props: {
  readonly view: PassView;
  readonly live: LiveInbox;
  readonly coverage: FeedCoverage;
  /** Switchboard, when it is set up and shown; "ready" otherwise. */
  readonly apps: "ready" | "loading" | "missing";
  readonly filtering: boolean;
}) {
  const { live, coverage, apps } = props;
  const { arrivals, here } = props.view;
  const left = here.needs + here.stopped + here.results + here.apps;
  const working = live.sides.working;
  const wakes = nextToWake(live.sides.snoozed);
  const complete = coverage.kind === "complete" && apps === "ready";
  const [title, detail] = props.filtering
    ? ["Nothing open matches.", "Esc clears the filter."]
    : left > 0
      ? ["Select a thread to see its latest reply.", "↑ ↓ move, ⏎ opens."]
      : arrivals.length > 0
        ? ["This list is done.", "New work came in while you were here."]
        : complete
          ? ["Nothing needs you.", "No open requests, stopped runs or unread results."]
          : coverage.kind === "loading" || (coverage.kind === "complete" && apps === "loading")
            ? ["Loading…", null]
            : coverage.kind === "unavailable"
              ? ["No machine has answered.", "Your threads show here once one does."]
              : [
                  "Nothing here from what answered.",
                  "The note above the list says what is missing.",
                ];
  return (
    <div
      className="flex-1 p-6 scrollbar-gutter-both md:overflow-y-auto md:pt-24"
      data-custom="inbox-empty"
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <div className="flex flex-col items-start gap-1">
          {left === 0 && arrivals.length === 0 && complete && !props.filtering ? (
            <CircleCheckIcon aria-hidden className="mb-2 size-6 text-success-foreground" />
          ) : null}
          <h2 className="text-base font-semibold">{title}</h2>
          {detail ? <p className="text-sm text-muted-foreground">{detail}</p> : null}
          {left === 0 && arrivals.length > 0 && !props.filtering ? (
            <div className="pt-2">
              <Button size="compact" onClick={() => admitInboxArrivals()}>
                Show {arrivals.length} new
              </Button>
            </div>
          ) : null}
        </div>
        {working.length > 0 ? (
          <Section
            title={`Still working · ${working.length}`}
            action={
              working.length > WORKERS_SHOWN ? (
                <InlineButton tone="muted" onClick={() => openInboxSide("working")}>
                  View all
                </InlineButton>
              ) : null
            }
          >
            {working.slice(0, WORKERS_SHOWN).map((row) => (
              <CompactRow key={row.id} row={row} side="working" />
            ))}
          </Section>
        ) : null}
        {wakes ? (
          <Section title="Next to wake" action={null}>
            <CompactRow row={wakes} side="snoozed" />
          </Section>
        ) : null}
      </div>
    </div>
  );
}

function Section(props: {
  readonly title: string;
  readonly action: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="border-t pt-3">
      <div className="flex items-center gap-2 text-xs">
        <h3 className="flex-1 font-medium text-muted-foreground">{props.title}</h3>
        {props.action}
      </div>
      <ul className="pt-1">{props.children}</ul>
    </section>
  );
}

function CompactRow(props: { readonly row: ThreadInboxRow; readonly side: "working" | "snoozed" }) {
  const { row } = props;
  const status = useInboxStatus(row, null);
  const metaOf = useInboxMeta();
  return (
    <li>
      <button
        type="button"
        className="flex h-9 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md text-left text-sm hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => {
          openInboxSide(props.side);
          selectInboxRow(row);
        }}
      >
        <span className="sr-only">{status.label}. </span>
        <InboxMark status={status} />
        <span className="min-w-0 flex-1 truncate">{row.title}</span>
        <span className="max-w-1/2 shrink-0 truncate text-xs text-muted-foreground">
          {metaOf(row)}
        </span>
      </button>
    </li>
  );
}
