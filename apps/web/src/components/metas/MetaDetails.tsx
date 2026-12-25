/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { useLayoutEffect, useRef } from "react";
import { FolderOpenIcon, RefreshCwIcon } from "lucide-react";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { linkedMetas, matchThread } from "./contract";
import { LinkedMeta } from "./LinkedMeta";
import { ClosedStatus, MetaPanel, type ContentProps } from "./MetaPanel";
import { MetaMarkdown } from "./MetaMarkdown";
import { openMeta, type PanelProps } from "./navigation";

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
}: ContentProps) {
  const { checkpoint, openTasks, proposals, rollup, inboxWaiting } = detail;
  const role = matchThread(new Map([[meta.id, meta]]), threadRef, true)?.session.role;
  const links = linkedMetas(meta, metas, true);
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
      className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]"
    >
      <header>
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 font-semibold">{meta.name}</h2>
          <span className="text-xs text-muted-foreground capitalize">
            {meta.kind}
            {role && " · " + role}
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Refresh Meta details"
            onClick={refreshDetail}
          >
            <RefreshCwIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Meta Files"
            onClick={() => openMeta(threadRef, selection, "meta-files")}
          >
            <FolderOpenIcon />
          </Button>
        </div>
        <ClosedStatus closed={meta.closed} />
        <p className="text-muted-foreground">{meta.description}</p>
      </header>
      {checkpoint && (
        <section data-part="checkpoint">
          <h3 className="mb-2 font-medium">
            Checkpoint · <RelativeTime timestamp={checkpoint.savedAt} />
          </h3>
          <MetaMarkdown {...markdown} text={checkpoint.body} />
        </section>
      )}
      <section data-part="tasks">
        <h3 className="font-medium">Open tasks · {openTasks.length}</h3>
        <ul className="divide-y">
          {openTasks.map((task) => (
            <li className="py-2" key={task.id}>
              {task.title}
              {task.status === "in-progress" && (
                <span className="text-xs text-muted-foreground"> · In progress</span>
              )}
              {task.blocker && <p className="text-warning-foreground">Blocked: {task.blocker}</p>}
              {task.nextAction && (
                <p className="text-muted-foreground">Next step · {task.nextAction}</p>
              )}
            </li>
          ))}
        </ul>
      </section>
      {proposals.length > 0 && (
        <section>
          <h3 className="font-medium">Pending proposals</h3>
          <ul className="list-disc ps-5">
            {proposals.map((item) => (
              <li key={item.id}>{item.statement}</li>
            ))}
          </ul>
        </section>
      )}
      {links.length > 0 && (
        <section data-part="linked">
          <h3 className="font-medium">Linked Metas</h3>
          {links.map((item) => (
            <LinkedMeta key={item.meta.id} {...item} threadRef={threadRef} selection={selection} />
          ))}
        </section>
      )}
      {rollup && (
        <details data-part="rollup">
          <summary className="cursor-pointer font-medium">
            Rollup · <RelativeTime timestamp={rollup.savedAt} />
            {!meta.closed && rollup.due && " · refresh due"}
          </summary>
          <MetaMarkdown {...markdown} text={rollup.body} />
        </details>
      )}
      <footer className="text-xs text-muted-foreground">
        Revision {detail.meta.revision} · {inboxWaiting}{" "}
        {inboxWaiting === 1 ? "message" : "messages"} waiting
      </footer>
    </div>
  );
}
