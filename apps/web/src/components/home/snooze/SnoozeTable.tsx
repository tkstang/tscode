/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  FolderIcon,
  LayersIcon,
  MessageSquareIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react";
import { Fragment } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { Button } from "../../ui/button";
import {
  cell,
  columns,
  outsideLabel,
  type Action,
  type Column,
  type TableRow,
} from "./snoozePage.logic";

export interface Selection {
  key: string;
  column: Column;
  action: Action;
}

export function SnoozeTable(props: {
  rows: readonly TableRow[];
  spaces: ReadonlyMap<string, string>;
  column: Column;
  selected: Selection | null;
  following: boolean;
  busy: boolean;
  when: (ms: number) => string;
  openThread: (key: string) => void;
  fold: (key: string) => void;
  more: (key: string) => void;
  select: (next: Selection, button: HTMLButtonElement) => void;
}) {
  const show = (column: Column) =>
    column === props.column ? "" : "hidden @min-[640px]:table-cell";
  return (
    <table aria-label="Snooze" className="w-full table-fixed text-xs">
      <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
        <tr>
          <th scope="col" className="w-[54%] px-3 py-2 text-start font-medium @min-[640px]:w-[42%]">
            Spaces &amp; threads
          </th>
          <th scope="col" className={cn("font-medium", show("needs"))}>
            Needs you
          </th>
          <th scope="col" className={cn("font-medium", show("threads"))}>
            Threads
          </th>
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row) => {
          const { node, expanded, depth, more } = row;
          const thread = node.threadKey;
          const title = node.kind === "loose" ? "Not in a Space" : node.name;
          const Icon = thread ? MessageSquareIcon : depth ? FolderIcon : LayersIcon;
          const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
          const also = node.alsoIn.map((id) => props.spaces.get(id)).filter(Boolean);
          const tags = [
            node.waits === "approval" ? "Approval" : node.waits === "request" ? "Request" : "",
            outsideLabel(row),
            also.length ? "Also in " + also.join(", ") : "",
          ]
            .filter(Boolean)
            .join(" · ");
          const name = (
            <>
              {!thread && node.children.length > 0 && (
                <Chevron className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <Icon
                className={cn("size-4 shrink-0 text-muted-foreground", !depth && "text-primary")}
              />
              <span className="min-w-0 wrap-anywhere">
                <bdi dir={textDirection(title)}>{title}</bdi>
                {tags && (
                  <span className="mt-0.5 block text-2xs font-normal text-muted-foreground">
                    {tags}
                  </span>
                )}
              </span>
            </>
          );
          const style = cn(
            "flex w-full items-center gap-1.5 rounded-sm text-start text-sm focus-visible:outline-2 focus-visible:outline-ring",
            thread ? "ps-3 font-normal hover:underline @min-[640px]:ps-5" : "font-semibold",
          );
          return (
            <Fragment key={node.key}>
              <tr className={cn("border-t", !depth && "bg-primary/3")}>
                <th scope="row" className="px-2 py-2 text-start @min-[640px]:px-3">
                  <div
                    className={cn(
                      depth === 1 && "ps-2 @min-[640px]:ps-3.5",
                      depth === 2 && "ps-4 @min-[640px]:ps-7",
                      depth >= 3 && "ps-6 @min-[640px]:ps-10.5",
                    )}
                  >
                    {thread ? (
                      <button
                        type="button"
                        className={style}
                        onClick={() => props.openThread(thread)}
                      >
                        {name}
                      </button>
                    ) : node.children.length ? (
                      <button
                        type="button"
                        className={style}
                        aria-expanded={expanded}
                        onClick={() => props.fold(node.key)}
                      >
                        {name}
                      </button>
                    ) : (
                      <span className={style}>{name}</span>
                    )}
                  </div>
                </th>
                {(["needs", "threads"] as const).map((column) => {
                  const { label, action } = cell(row, column, props.when);
                  const quiet =
                    node.kind === "space"
                      ? node.needs.by === "own"
                      : !!node[column]?.quiet ||
                        (column === "needs" && row.earlierUntil !== undefined);
                  const waking = action === "release" || action === "wake";
                  const Mark = waking ? SunIcon : column === "needs" ? ClockIcon : MoonIcon;
                  return (
                    <td
                      className={cn(
                        "px-1 py-1.5 text-center text-muted-foreground last:pe-2",
                        show(column),
                      )}
                      key={column}
                      tabIndex={-1}
                    >
                      {action ? (
                        <button
                          type="button"
                          aria-label={node.name + ", " + columns[column] + ", " + label}
                          aria-pressed={
                            props.selected?.key === node.key && props.selected.column === column
                          }
                          disabled={props.busy || (node.kind === "space" && props.following)}
                          onClick={(event) =>
                            props.select({ key: node.key, column, action }, event.currentTarget)
                          }
                          className={cn(
                            "flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-transparent px-1 py-1 font-medium wrap-anywhere enabled:hover:border-ring focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 aria-pressed:border-ring aria-pressed:ring-inset aria-pressed:ring-1 aria-pressed:ring-ring @min-[640px]:min-h-8",
                            quiet ? "bg-primary/10 text-primary" : "bg-muted/60 text-foreground",
                          )}
                        >
                          <Mark className="hidden size-3.5 shrink-0 @min-[640px]:block" />
                          {label}
                        </button>
                      ) : node.kind === "space" && column === "threads" ? (
                        <>
                          <span aria-hidden>Requests only</span>
                          <span className="sr-only">
                            Snoozing all threads in a Space is unavailable.
                          </span>
                        </>
                      ) : (
                        label
                      )}
                    </td>
                  );
                })}
              </tr>
              {more && (
                <tr className="border-t">
                  <td className="px-3 py-1.5">
                    <Button variant="ghost" size="compact" onClick={() => props.more(more.key)}>
                      Show {more.count} more
                    </Button>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
