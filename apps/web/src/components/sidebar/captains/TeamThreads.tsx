/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/captain-team): a captain's team in the Captains view, by what each thread needs.
// See the maintainer page captains-list.md.
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { TeamRow, TeamSections } from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { type CompactRowContext, CompactThreadRow } from "../CompactThreadRow";
import { resolveSidebarThreadStatus } from "../SidebarThreadRow";

const LINK_CLASS_NAME =
  "cursor-pointer rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const NOT_LOADED = "A thread that isn’t loaded";

interface RowsProps {
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly context: CompactRowContext;
}

export function TeamThreads(props: {
  readonly sections: TeamSections;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly context: CompactRowContext;
}) {
  const { firstMate, needs, working, quiet } = props.sections;
  const [showsQuiet, setShowsQuiet] = useState(false);
  const rows = {
    context: props.context,
    threadByKey: new Map(
      props.threads.map((thread) => [
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
        thread,
      ]),
    ),
  };
  return (
    <div className="ms-4 mt-1 flex flex-col border-s border-sidebar-border ps-1">
      <Section {...rows} title="First mate" list={firstMate === null ? [] : [firstMate]} />
      <Section {...rows} title="Needs you" list={needs} />
      <Section {...rows} title="Working" list={working} />
      {quiet.length === 0 ? null : (
        <Section
          {...rows}
          title={
            <button
              type="button"
              aria-expanded={showsQuiet}
              onClick={() => setShowsQuiet(!showsQuiet)}
              className="flex w-full cursor-pointer items-center gap-1 rounded-sm text-start outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3 shrink-0", !showsQuiet && "-rotate-90")}
              />
              <span className="flex-1">Quiet</span>
              <span className="tabular-nums">{quiet.length}</span>
            </button>
          }
          list={showsQuiet ? quiet : []}
          keepsTitle
        />
      )}
    </div>
  );
}

function Section({
  title,
  list,
  keepsTitle,
  ...rows
}: RowsProps & {
  readonly title: ReactNode;
  readonly list: readonly TeamRow[];
  readonly keepsTitle?: boolean;
}) {
  if (list.length === 0 && !keepsTitle) return null;
  return (
    <section>
      <h4 className="px-2 pt-2.5 pb-0.5 text-xs text-sidebar-muted-foreground">{title}</h4>
      {list.length === 0 ? null : (
        <ul className="flex flex-col gap-px">
          {list.map((row) => (
            <MateRow key={row.key} {...rows} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

function MateRow({ row, threadByKey, context }: RowsProps & { readonly row: TeamRow }) {
  const thread = threadByKey.get(row.key);
  const notes =
    row.waiting.length === 0 ? undefined : (
      <div className="-mt-1 mb-1 flex flex-col gap-1 ps-9 pe-2 text-xs text-sidebar-muted-foreground">
        {row.waiting.map((waiting) => {
          const ref = scopeThreadRef(waiting.environmentId, waiting.id);
          const key = scopedThreadKey(ref);
          return (
            <NeedLine
              key={key}
              thread={waiting}
              nested={key !== row.key}
              onOpen={() => context.actions.onThreadActivate(ref)}
            />
          );
        })}
      </div>
    );
  if (thread && thread.archivedAt === null)
    return <CompactThreadRow thread={thread} context={context} nestedRows={notes} />;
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
  readonly nested: boolean;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const { status, topStatus } = resolveSidebarThreadStatus(props.thread, undefined, null, gt);
  const need = status === "action" ? props.thread.replyNeeds?.[0] : undefined;
  const label = [topStatus?.label, need?.time, need?.noRush ? "no rush" : null]
    .filter(Boolean)
    .join(" · ");
  const title = props.thread.title.trim() || NOT_LOADED;
  if (!props.nested && label === "") return null;
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className={cn("min-w-0", LINK_CLASS_NAME, topStatus?.className)}
    >
      {props.nested ? (
        <span dir={textDirection(title)} className="block truncate text-sidebar-foreground">
          {title}
        </span>
      ) : null}
      {label}
    </button>
  );
}
