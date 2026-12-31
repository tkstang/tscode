/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/captain-team): a captain's team in the Captains view, by what each thread needs.
// See the maintainer page captains-list.md.
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  ReportItem,
  ReportKind,
  TeamRow,
  TeamSections,
} from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { RelativeTime } from "../../RelativeTime";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { type CompactRowContext, CompactThreadRow } from "../CompactThreadRow";
import {
  automationLine,
  CaptainAutomations,
  FoldSection,
  type Schedules,
  type TeamSectionTitle,
} from "./CaptainAutomations";
import { resolveSidebarThreadStatus } from "../SidebarThreadRow";

const KINDS: Readonly<Record<ReportKind, { readonly name: string; readonly className: string }>> = {
  "asks-in-text": { name: "Asked in text", className: NEEDS_INPUT_INDIGO.text },
  stuck: { name: "Stuck", className: "text-warning-foreground" },
  risk: { name: "At risk", className: "text-warning-foreground" },
  finished: { name: "Finished", className: "text-success-foreground" },
};
const LINK_CLASS_NAME =
  "cursor-pointer rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const NOT_LOADED = "A thread that isn’t loaded";

const findingKey = (item: ReportItem) =>
  JSON.stringify([item.thread, item.at, item.kind, item.headline, item.evidence]);

export function useFindingFolds(items: readonly ReportItem[]) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  return {
    isOpen: (item: ReportItem) => opened.has(findingKey(item)),
    setOpen: (targets: readonly ReportItem[], open: boolean) => {
      const keys = new Set(targets.map(findingKey));
      setOpened(
        (current) =>
          new Set(items.map(findingKey).filter((key) => (keys.has(key) ? open : current.has(key)))),
      );
    },
  };
}

interface RowsProps {
  readonly findings: ReturnType<typeof useFindingFolds>;
  readonly schedules: Schedules;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly context: CompactRowContext;
}

export function TeamThreads({
  sections,
  ...rows
}: RowsProps & { readonly sections: TeamSections }) {
  const { firstMate, needs, reported, working } = sections;
  const first = firstMate === null ? [] : [firstMate];
  const listed = new Set(
    [...first, ...needs, ...reported, ...working].flatMap((row) => [
      row.key,
      ...row.entries.map((entry) => entry.key),
    ]),
  );
  const quiet = sections.quiet.filter((row) => !rows.schedules.byThread.has(row.key));
  return (
    <div className="ms-4 mt-1 flex flex-col border-s border-sidebar-border ps-1">
      <Section {...rows} title="First mate" list={first} />
      <Section {...rows} title="Needs you" list={needs} />
      <Section {...rows} title="From the first mate" list={reported} />
      <Section {...rows} title="Working" list={working} />
      <CaptainAutomations {...rows} listed={listed} />
      <Section {...rows} title="Quiet" list={quiet} />
    </div>
  );
}

function Section({
  title,
  list,
  ...rows
}: RowsProps & {
  readonly title: TeamSectionTitle;
  readonly list: readonly TeamRow[];
}) {
  if (!list.length) return null;
  return (
    <FoldSection
      title={title}
      captain={rows.schedules.captain}
      count={list.length}
      onToggleAll={(open) =>
        rows.findings.setOpen(
          list.flatMap((row) => row.entries.flatMap((entry) => entry.items)),
          open,
        )
      }
    >
      <ul className="flex flex-col gap-px">
        {list.map((row) => (
          <MateRow key={row.key} {...rows} row={row} />
        ))}
      </ul>
    </FoldSection>
  );
}

function MateRow({
  row,
  threadByKey,
  context,
  schedules,
  findings,
}: RowsProps & { readonly row: TeamRow }) {
  const thread = threadByKey.get(row.key);
  const own =
    thread?.archivedAt === null
      ? row.entries.find((entry) => entry.key === row.key)?.waiting
      : null;
  const line = automationLine(schedules, row.key);
  const entries = row.entries.filter(
    (entry) => entry.key !== row.key || !own || entry.items.length,
  );
  const notes = entries.length ? (
    <div className="mb-1 flex flex-col gap-1.5 ps-8 pe-2 text-xs text-sidebar-muted-foreground @max-[14rem]:ps-3">
      {entries.map(({ key, waiting, items }) => {
        const ref = parseScopedThreadKey(key);
        const title = threadByKey.get(key)?.title || NOT_LOADED;
        const open = () => ref && context.actions.onThreadActivate(ref);
        return (
          <div key={key} className="flex min-w-0 flex-col gap-1">
            {key !== row.key ? (
              <button
                type="button"
                className={cn("truncate text-sidebar-foreground", LINK_CLASS_NAME)}
                dir={textDirection(title)}
                onClick={open}
              >
                {title}
              </button>
            ) : null}
            {waiting && waiting !== own && <NeedLine thread={waiting} onOpen={open} />}
            {key !== row.key && automationLine(schedules, key)}
            {items.map((item) => (
              <Finding key={findingKey(item)} findings={findings} item={item} />
            ))}
          </div>
        );
      })}
    </div>
  ) : undefined;
  if (thread && thread.archivedAt === null)
    return (
      <CompactThreadRow
        thread={thread}
        context={context}
        nestedRows={notes}
        threadLine={
          own ? (
            <>
              <NeedLine thread={own} />
              {line}
            </>
          ) : (
            line
          )
        }
      />
    );
  const ref = parseScopedThreadKey(row.key);
  return (
    <li className="list-none">
      <button
        type="button"
        data-sidebar-row={row.key}
        onClick={() => ref && context.actions.onThreadActivate(ref)}
        className="flex h-9 w-full cursor-pointer items-center rounded-md px-2 text-start text-sm text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="min-w-0 truncate">{thread?.title.trim() || NOT_LOADED}</span>
      </button>
      {notes}
    </li>
  );
}

function NeedLine(props: {
  readonly thread: EnvironmentThreadShell;
  readonly onOpen?: () => void;
}) {
  const gt = useGT();
  const { status, topStatus } = resolveSidebarThreadStatus(props.thread, undefined, null, gt);
  const need = status === "action" ? props.thread.replyNeeds?.[0] : undefined;
  const label = [topStatus?.label, need?.time, need?.noRush ? "no rush" : null]
    .filter(Boolean)
    .join(" · ");
  if (label === "") return null;
  if (!props.onOpen) return <div className={topStatus?.className}>{label}</div>;
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className={cn("min-w-0", LINK_CLASS_NAME, topStatus?.className)}
    >
      {label}
    </button>
  );
}

function Finding({ item, findings }: Pick<RowsProps, "findings"> & { readonly item: ReportItem }) {
  const kind = KINDS[item.kind];
  const open = findings.isOpen(item);
  return (
    <div className="wrap-anywhere">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => findings.setOpen([item], !open)}
        className={cn(
          LINK_CLASS_NAME,
          "group/finding block w-full text-sidebar-foreground hover:no-underline",
        )}
      >
        <span className={cn("font-medium group-hover/finding:underline", kind.className)}>
          {kind.name}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn("ms-1 inline size-3 text-sidebar-muted-foreground", !open && "-rotate-90")}
        />
        <span className="block" dir={textDirection(item.headline)}>
          {item.headline}
        </span>
      </button>
      {open ? (
        <div className="mt-1 space-y-1 border-s border-sidebar-border ps-2">
          <p dir={textDirection(item.evidence)}>{item.evidence}</p>
          {item.done && (
            <p>
              <span className="font-medium text-sidebar-foreground">Done</span> ·{" "}
              <bdi>{item.done}</bdi>
            </p>
          )}
          {item.next && (
            <p>
              <span className="font-medium text-sidebar-foreground">Next</span> ·{" "}
              <bdi>{item.next}</bdi>
            </p>
          )}
          <time className="block" dateTime={item.at}>
            <RelativeTime timestamp={item.at} />
          </time>
        </div>
      ) : null}
    </div>
  );
}
