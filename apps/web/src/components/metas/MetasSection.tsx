/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { ChevronRightIcon, FolderOpenIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
} from "../chat/threadDetailsPanelStyles";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { RelativeTime } from "../RelativeTime";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { MetasIcon } from "./MetasIcon";
import { linkedMetas, type Index, type Meta } from "./contract";
import { LinkedMeta } from "./LinkedMeta";
import { openMeta, type Part } from "./navigation";
import { useAnswer, useThreadMeta } from "./useMetas";
import { useReader } from "./reader";

function excerpt(body: string) {
  const lines = maskMarkdownFrontmatter(body)
    .split(/\r?\n/)
    .map((line) => line.trim());
  let fence = "";
  for (const [i, line] of lines.entries()) {
    if (fence) {
      if (line.startsWith(fence)) fence = "";
      continue;
    }
    if (/^(?:```|~~~)/.test(line)) {
      fence = line.slice(0, 3);
      continue;
    }
    if (
      !line ||
      /^(?:#|>|\||[-*+]\s|\d+[.)]\s|[-=*]{3,}|<)|:(?:\*\*)?$/.test(line) ||
      /^[-=]+$/.test(lines[i + 1] ?? "")
    )
      continue;
    const plain = line
      .replace(/!?(?:\[([^\]]*)\])\([^)]+\)/g, "$1")
      .replace(/(\*\*|__|`)/g, "")
      .trim();
    if (plain && !/^[^:]{1,48}:$/.test(plain)) return plain;
  }
  return null;
}

interface Props {
  threadRef: ScopedThreadRef;
  density: "compact" | "full";
}
export function MetasSection(props: Props) {
  const { match, index } = useThreadMeta(props.threadRef);
  if (!match || !index.data) return null;
  return (
    <Section
      {...props}
      meta={match.meta}
      role={match.session.role}
      metas={index.data}
      stale={index.failure ? index.at : null}
    />
  );
}

function Section({
  threadRef,
  density,
  meta,
  role,
  metas,
  stale,
}: Props & { meta: Meta; role: string; metas: Index; stale: string | null }) {
  const reader = useReader();
  const result = useAnswer(reader.details(meta.id), density === "full", meta.revision);
  const detail = result.data;
  const selection = { id: meta.id, back: [] };
  const show = (part?: Part) => openMeta(threadRef, { ...selection, part });
  const linked = linkedMetas(meta, metas);
  const blocked = detail?.openTasks.filter((task) => task.blocker).length ?? 0;
  const away = stale ?? (result.failure ? result.at : null);
  const dim = away ? "opacity-60" : undefined;
  const summary = detail?.checkpoint ? excerpt(detail.checkpoint.body) : null;
  if (detail?.meta.closed) return null;
  return (
    <ThreadDetailsSection
      data-metas-section
      title="Metas"
      headingId="thread-metas"
      showHeading={false}
    >
      <div>
        <div className={cn(THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS, dim)}>
          <ThreadDetailsControl part="primary" onClick={() => show()}>
            <MetasIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} />
            <span dir="auto" className="min-w-0 flex-1 truncate">
              {meta.name}
            </span>
            <span className="shrink-0 text-2xs text-muted-foreground capitalize">{role}</span>
          </ThreadDetailsControl>
          <div className="flex shrink-0 pe-1">
            <SharedTooltipTrigger
              label="Meta Files"
              render={
                <ThreadDetailsControl
                  part="icon"
                  tone="primary"
                  aria-label="Meta Files"
                  onClick={() => openMeta(threadRef, selection, "meta-files")}
                />
              }
            >
              <FolderOpenIcon className="size-3.5" />
            </SharedTooltipTrigger>
          </div>
        </div>
        {density === "full" && (
          <>
            {away && (
              <p className="flex h-5.5 items-center ps-9 pe-2.5 text-xs text-muted-foreground">
                Last read&nbsp;
                <RelativeTime timestamp={away} />
              </p>
            )}
            <div className={dim}>
              {detail && (
                <div className="flex flex-col ps-7.5 pe-1 pb-1.5">
                  {detail?.checkpoint && (
                    <>
                      <Fact label="Checkpoint" onClick={() => show("checkpoint")}>
                        <RelativeTime timestamp={detail.checkpoint.savedAt} />
                      </Fact>
                      {summary && (
                        <p
                          dir="auto"
                          className="mb-1 line-clamp-2 px-1.5 text-xs text-foreground/80"
                        >
                          {summary}
                        </p>
                      )}
                    </>
                  )}
                  {detail?.rollup && (
                    <Fact label="Rollup" onClick={() => show("rollup")}>
                      <RelativeTime timestamp={detail.rollup.savedAt} />
                    </Fact>
                  )}
                  {detail && (
                    <Fact label="Open tasks" onClick={() => show("tasks")}>
                      {detail.incomplete ? "Incomplete" : detail.openTasks.length}
                      {blocked > 0 && (
                        <>
                          {" · "}
                          <span className="text-warning-foreground">{blocked} blocked</span>
                        </>
                      )}
                    </Fact>
                  )}
                </div>
              )}
              {linked.slice(0, 2).map((item) => (
                <LinkedMeta
                  key={item.meta.id}
                  {...item}
                  threadRef={threadRef}
                  selection={selection}
                />
              ))}
              {(linked.length > 2 || metas.incomplete) && (
                <ThreadDetailsControl tone="muted" onClick={() => show("linked")}>
                  <span className="flex-1 ps-6.5">
                    {metas.incomplete
                      ? "Linked Metas incomplete"
                      : `${linked.length - 2} more linked ${linked.length === 3 ? "Meta" : "Metas"}`}
                  </span>
                  <ChevronRightIcon aria-hidden className="-me-0.5 text-muted-foreground" />
                </ThreadDetailsControl>
              )}
            </div>
          </>
        )}
      </div>
    </ThreadDetailsSection>
  );
}

// The compact child row the card already uses for work under a parent row.
function Fact({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <ThreadDetailsControl part="backgroundAgent" onClick={onClick}>
      <span className="min-w-0 flex-1 truncate transition-colors group-hover/subagent:text-foreground">
        {label}
      </span>
      <span className="shrink-0 text-muted-foreground/70 tabular-nums">{children}</span>
    </ThreadDetailsControl>
  );
}
