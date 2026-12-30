/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): the Inbox's list. It draws the rows `homeInboxPass` holds, in the
// order it holds them.
import { toServerClock } from "@t3tools/client-runtime/clock";
import { useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef } from "react";

import { cn } from "../../lib/utils";
import { textDirection } from "../../textDirection";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { InlineButton } from "../ui/button";
import type { InboxRow, SideId } from "./homeInbox.logic";
import { isFiltering } from "./homeInboxPass.logic";
import type { InboxPass, Matches, PassRow, PassView } from "./homeInboxPass.logic";
import {
  admitInboxArrivals,
  refreshInboxSide,
  selectInboxRow,
  toggleInboxDone,
  toggleInboxOld,
  toggleInboxSide,
} from "./homeInboxPass";
import type { RowLine } from "./homeRecaps.logic";
import { InboxMark, useInboxStatus } from "./homeInboxStatus";
import { formatAgo } from "./homePage.logic";
import { useHome } from "./HomePage";
import { APP_LABEL } from "./homeReader.logic";

const SIDE_LABEL: Record<SideId, string> = {
  working: "Working",
  snoozed: "Snoozed",
  kept: "Kept",
};

const countOf = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** Project, machine and age, the same for a row and its preview. */
export function useInboxMeta() {
  const home = useHome();
  const messages = useMessages();
  return (row: InboxRow, compact = false): string => {
    const ago = formatAgo(
      row.at,
      row.kind === "app" ? home.nowMs : toServerClock(row.environmentId, home.nowMs),
    );
    const where =
      row.kind === "app"
        ? [
            APP_LABEL[row.reader.session.app],
            row.reader.session.project,
            row.reader.session.machine,
          ]
        : compact
          ? []
          : [
              home.projectTitle(row.environmentId, row.projectId),
              home.environmentLabel(row.environmentId),
            ];
    const when =
      row.group === "snoozed" && row.at !== null
        ? `wakes ${snoozeWakeLabel(row.at, { now: home.now }, messages)}`
        : ago;
    return [...where, when].filter(Boolean).join(" · ");
  };
}

export function HomeInboxList(props: {
  readonly pass: InboxPass;
  readonly view: PassView;
  readonly matches: Matches;
  readonly onOpen: (row: InboxRow) => void;
  /** Custom (tkstang/home-recaps): whether rows show their line of text. */
  readonly showLines: boolean;
  /** Switchboard isn't answering, so its recaps are from before. */
  readonly recapsOld: boolean;
}) {
  const { pass, view } = props;
  const metaOf = useInboxMeta();
  const filtering = isFiltering(pass);
  const lineOf = (row: InboxRow) => (props.showLines ? pass.lines[row.id] : undefined);
  const shown = (rows: ReadonlyArray<PassRow>) =>
    filtering ? rows.filter(({ row }) => props.matches(row)) : rows;
  const items = (rows: ReadonlyArray<PassRow>) =>
    rows.map((entry) => (
      <InboxRowItem
        key={entry.row.id}
        entry={entry}
        meta={metaOf(entry.row)}
        selected={entry.row.id === pass.selected}
        onOpen={props.onOpen}
        line={lineOf(entry.row)}
        recapsOld={props.recapsOld}
      />
    ));

  const rows = shown(view.rows);
  const done = shown(view.done);
  const oldCount = rows.filter(({ row }) => row.old).length;
  const oldShown = pass.showOld || filtering;
  const firstOld = rows.findIndex(({ row }) => row.old);
  const firstApp = rows.findIndex(({ row }) => row.group === "apps");
  const sides = view.sides.map((side) => ({ ...side, rows: shown(side.rows) }));
  const newMatches = filtering ? view.arrivals.filter(props.matches) : [];
  const nothing =
    filtering && rows.length + done.length === 0 && sides.every((side) => side.rows.length === 0);

  return (
    <div className="min-h-0 flex-1 pb-2 md:overflow-y-auto" data-custom="inbox-list">
      {done.length > 0 ? (
        <>
          <FoldRow open={pass.showDone || filtering} onToggle={toggleInboxDone}>
            Done this pass · {done.length}
          </FoldRow>
          {pass.showDone || filtering ? <ul aria-label="Done this pass">{items(done)}</ul> : null}
        </>
      ) : null}
      {nothing ? <p className="px-3 py-2 text-sm text-muted-foreground">No matches.</p> : null}
      {rows.length > 0 ? (
        <ul aria-label="Work list">
          {rows.map((entry, index) => (
            <Fragment key={entry.row.id}>
              {index === firstOld && !filtering ? (
                <li>
                  <FoldRow open={oldShown} onToggle={toggleInboxOld}>
                    {countOf(oldCount, "older result")} · over a week ago
                  </FoldRow>
                </li>
              ) : null}
              {index === firstApp ? (
                <li className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">
                  Other apps
                </li>
              ) : null}
              {entry.row.old && !oldShown && entry.row.id !== pass.selected ? null : (
                <InboxRowItem
                  entry={entry}
                  meta={metaOf(entry.row)}
                  selected={entry.row.id === pass.selected}
                  onOpen={props.onOpen}
                  line={lineOf(entry.row)}
                  recapsOld={props.recapsOld}
                />
              )}
            </Fragment>
          ))}
        </ul>
      ) : null}
      {newMatches.length > 0 ? (
        <p className="px-3 py-2 text-xs">
          <InlineButton
            onClick={() => admitInboxArrivals(new Set(newMatches.map((row) => row.key)))}
          >
            Show {countOf(newMatches.length, "new match", "new matches")}
          </InlineButton>
        </p>
      ) : null}
      {sides.map((side) =>
        filtering && side.rows.length === 0 ? null : (
          <section
            key={side.id}
            aria-label={SIDE_LABEL[side.id]}
            className="border-t first:border-t-0"
          >
            <div className="flex items-center">
              <FoldRow
                open={side.open || filtering}
                onToggle={() => toggleInboxSide(side.id)}
                disabled={filtering}
              >
                {SIDE_LABEL[side.id]} · {side.count}
              </FoldRow>
              {side.added > 0 ? (
                <span className="shrink-0 px-3 text-xs">
                  <InlineButton tone="muted" onClick={() => refreshInboxSide(side.id)}>
                    Show {side.added} new
                  </InlineButton>
                </span>
              ) : null}
            </div>
            {side.open || filtering ? <ul>{items(side.rows)}</ul> : null}
          </section>
        ),
      )}
    </div>
  );
}

function FoldRow(props: {
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={props.open}
      disabled={props.disabled}
      onClick={props.onToggle}
      className="flex h-9 w-full min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 text-left text-xs font-medium text-muted-foreground tabular-nums hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:hover:text-muted-foreground"
    >
      <ChevronRightIcon
        aria-hidden
        className={cn("size-3.5 shrink-0", props.open && "rotate-90")}
      />
      <span className="truncate">{props.children}</span>
    </button>
  );
}

function InboxRowItem(props: {
  readonly entry: PassRow;
  readonly meta: string;
  readonly selected: boolean;
  readonly onOpen: (row: InboxRow) => void;
  readonly line: RowLine | undefined;
  readonly recapsOld: boolean;
}) {
  const { line } = props;
  const { row, outcome } = props.entry;
  const status = useInboxStatus(row, outcome);
  const dimmed = outcome !== null || (row.kind === "app" && row.reader.dimmed);
  const ref = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the selection in view as it moves, and takes along the focus of the row it leaves
  useEffect(() => {
    if (!props.selected) return;
    ref.current?.scrollIntoView({ block: "nearest" });
    if (document.activeElement?.matches("[data-inbox-row]"))
      ref.current?.focus({ preventScroll: true });
  }, [props.selected]);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        data-inbox-row={row.id}
        aria-current={props.selected ? "true" : undefined}
        className={cn(
          "flex min-h-12 w-full min-w-0 cursor-pointer items-start gap-2 border-l-2 border-transparent px-3 py-1.5 text-left hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.selected && "border-primary bg-accent",
        )}
        onClick={() => selectInboxRow(row)}
        onDoubleClick={() => props.onOpen(row)}
      >
        <span className="sr-only">{status.label}. </span>
        <InboxMark status={status} />
        <span className={cn("min-w-0 flex-1", dimmed && "text-muted-foreground")}>
          {/* The tag takes room from the title alone, so the lines below run the full width. */}
          <span className="flex items-baseline gap-2">
            <span
              className="min-w-0 flex-1 truncate text-sm font-medium"
              dir={textDirection(row.title)}
            >
              {row.title}
            </span>
            {status.tag === null ? null : (
              <span aria-hidden className={cn("shrink-0 text-xs font-medium", status.className)}>
                {status.tag}
              </span>
            )}
          </span>
          {line === undefined ? null : (
            <span
              dir={textDirection(line.text)}
              data-custom="inbox-row-line"
              className={cn(
                "line-clamp-2 text-xs",
                !dimmed && "text-foreground/80",
                line.recap && props.recapsOld && "opacity-65",
              )}
            >
              {line.text}
            </span>
          )}
          <span className="block truncate text-xs text-muted-foreground">{props.meta}</span>
        </span>
      </button>
    </li>
  );
}
