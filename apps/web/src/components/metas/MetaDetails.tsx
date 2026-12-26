/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleDotIcon,
  CircleIcon,
  FolderOpenIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { linkedMetas, matchThread } from "./contract";
import { LinkedMeta } from "./LinkedMeta";
import { BackButton, ClosedStatus, MetaPanel, type ContentProps } from "./MetaPanel";
import { MetaMarkdown } from "./MetaMarkdown";
import { openMeta, type PanelProps, type Selection } from "./navigation";

export default function MetaDetails(props: PanelProps) {
  return <MetaPanel {...props} Content={DetailsContent} />;
}

function DetailsContent({
  meta,
  metas,
  threadRef,
  selection,
  detail,
  visible,
  refreshDetail,
  back,
  headingRef,
}: ContentProps) {
  const { checkpoint, openTasks, proposals, rollup, inboxWaiting } = detail;
  const role = matchThread(new Map([[meta.id, meta]]), threadRef, true)?.session.role;
  const links = linkedMetas(meta, metas, true);
  const linksIncomplete = metas.incomplete || detail.incomplete;
  const root = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reveal a requested section after the lazy panel has mounted.
  useLayoutEffect(() => {
    if (!visible || !selection.part) return;
    const target = root.current?.querySelector<HTMLElement>('[data-part="' + selection.part + '"]');
    if (target?.tagName === "DETAILS") target.setAttribute("open", "");
    target?.scrollIntoView({ block: "start" });
  }, [selection, visible]);
  const markdown = { threadRef, selection, commit: detail.workspaceCommit, visible };
  return (
    <div
      ref={root}
      className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto text-sm [overflow-wrap:anywhere]"
    >
      <div className="mx-auto max-w-3xl">
        <header className="px-4 pt-2 pb-4">
          <div className="flex min-h-7 items-center gap-1">
            {back && (
              <div className="-ms-1.5 flex">
                <BackButton back={back} />
              </div>
            )}
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground capitalize">
              {meta.kind}
              {role && " · " + role}
            </span>
            <SharedTooltipTrigger
              label="Refresh"
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Refresh Meta details"
                  onClick={refreshDetail}
                />
              }
            >
              <RefreshIcon />
            </SharedTooltipTrigger>
            <SharedTooltipTrigger
              label="Meta Files"
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Meta Files"
                  onClick={() => openMeta(threadRef, selection, "meta-files")}
                />
              }
            >
              <FolderOpenIcon />
            </SharedTooltipTrigger>
          </div>
          <h2
            ref={headingRef}
            tabIndex={-1}
            dir="auto"
            className="mt-1 text-base leading-snug font-semibold"
          >
            {meta.name}
          </h2>
          {meta.closed && (
            <div className="mt-1.5">
              <ClosedStatus closed={meta.closed} />
            </div>
          )}
          {meta.description && (
            <p dir="auto" className="mt-1 text-muted-foreground">
              {meta.description}
            </p>
          )}
        </header>
        {checkpoint && (
          <Part
            part="checkpoint"
            title="Checkpoint"
            note={<RelativeTime timestamp={checkpoint.savedAt} />}
          >
            <div className={EMBEDDED_CLASS}>
              <MetaMarkdown {...markdown} text={checkpoint.body} />
            </div>
          </Part>
        )}
        <Part
          part="tasks"
          title="Open tasks"
          note={detail.incomplete ? "Incomplete" : openTasks.length}
        >
          {openTasks.length === 0 && (
            <p className="text-muted-foreground">
              {detail.incomplete ? "No readable open tasks." : "No open tasks."}
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {openTasks.map((task) => {
              const active = task.status === "in-progress";
              const Glyph = task.blocker ? CircleAlertIcon : active ? CircleDotIcon : CircleIcon;
              return (
                <li className="flex items-start gap-2" key={task.id}>
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-5 shrink-0 items-center",
                      task.blocker
                        ? "text-warning"
                        : active
                          ? "text-primary"
                          : "text-muted-foreground/40",
                    )}
                  >
                    <Glyph className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span dir="auto" className="min-w-0 flex-1">
                        {task.title}
                      </span>
                      {active && (
                        <span className="shrink-0 text-xs text-muted-foreground">In progress</span>
                      )}
                    </p>
                    {task.blocker && (
                      <p className="mt-0.5 text-xs text-warning-foreground">
                        <span className="font-medium">Blocked</span> · {task.blocker}
                      </p>
                    )}
                    {task.nextAction && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <span className="font-medium">Next step</span> · {task.nextAction}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Part>
        {proposals.length > 0 && (
          <Part
            title="Pending proposals"
            note={detail.incomplete ? "Incomplete" : proposals.length}
          >
            <ul className="flex list-disc flex-col gap-1.5 ps-5.5 marker:text-muted-foreground/60">
              {proposals.map((item) => (
                <li dir="auto" key={item.id}>
                  {item.statement}
                </li>
              ))}
            </ul>
          </Part>
        )}
        {(links.length > 0 || linksIncomplete) && (
          <Part
            part="linked"
            title="Linked Metas"
            note={linksIncomplete ? "Incomplete" : links.length}
          >
            <div className="-ms-2.5 -me-1">
              {links.map((item) => (
                <LinkedMeta
                  key={item.meta.id}
                  {...item}
                  threadRef={threadRef}
                  selection={selection}
                />
              ))}
            </div>
          </Part>
        )}
        {rollup && (
          <details data-part="rollup" className="group border-t border-border/60 px-4 py-2">
            <summary className={cn(HEADING_CLASS, FOLD_CLASS)}>
              Rollup
              <span className={NOTE_CLASS}>
                <RelativeTime timestamp={rollup.savedAt} />
                {!meta.closed && rollup.due && " · refresh due"}
              </span>
              <ChevronDownIcon
                aria-hidden
                className="ms-auto size-3 shrink-0 -rotate-90 transition-transform group-open:rotate-0"
              />
            </summary>
            <div className={cn(EMBEDDED_CLASS, "pt-1 pb-2")}>
              <MetaMarkdown {...markdown} text={rollup.body} />
            </div>
          </details>
        )}
        <footer className="border-t border-border/60 px-4 py-3 text-xs text-muted-foreground">
          Revision {detail.meta.revision} · {inboxWaiting}{" "}
          {inboxWaiting === 1 ? "message" : "messages"} waiting
        </footer>
      </div>
    </div>
  );
}

const HEADING_CLASS = "flex min-h-8 items-center gap-2 text-xs font-medium text-muted-foreground";
const NOTE_CLASS = "font-normal text-muted-foreground/70 tabular-nums";
const FOLD_CLASS =
  "-mx-2 cursor-pointer list-none rounded-md px-2 outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden";
// A saved note is part of this page, so its headings stay below the page title.
const EMBEDDED_CLASS = "[&_.chat-markdown_:is(h1,h2,h3)]:text-sm!";

function Part({
  part,
  title,
  note,
  children,
}: {
  part?: Selection["part"];
  title: string;
  note: ReactNode;
  children: ReactNode;
}) {
  return (
    <section data-part={part} className="border-t border-border/60 px-4 pt-2 pb-4">
      <h3 className={HEADING_CLASS}>
        {title}
        <span className={NOTE_CLASS}>{note}</span>
      </h3>
      {children}
    </section>
  );
}
