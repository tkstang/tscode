/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import type { ScopedThreadRef } from "@t3tools/contracts";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { ChevronRightIcon, DiamondIcon, FolderOpenIcon } from "lucide-react";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { RelativeTime } from "../RelativeTime";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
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
  if (detail?.meta.closed) return null;
  return (
    <ThreadDetailsSection
      data-metas-section
      title="Metas"
      headingId="thread-metas"
      showHeading={false}
    >
      <div className={away ? "opacity-60" : undefined}>
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <ThreadDetailsControl onClick={() => show()}>
              <DiamondIcon />
              <span className="flex-1 truncate">{meta.name}</span>
              <span className="text-xs text-muted-foreground capitalize">{role}</span>
            </ThreadDetailsControl>
          </div>
          <SharedTooltipTrigger
            label="Meta Files"
            render={
              <ThreadDetailsControl
                part="icon"
                aria-label="Meta Files"
                onClick={() => openMeta(threadRef, selection, "meta-files")}
              />
            }
          >
            <FolderOpenIcon />
          </SharedTooltipTrigger>
        </div>
        {density === "full" && (
          <>
            {away && (
              <p className="ps-9 text-xs">
                Last read <RelativeTime timestamp={away} />
              </p>
            )}
            {detail?.checkpoint && (
              <>
                <ThreadDetailsControl tone="muted" onClick={() => show("checkpoint")}>
                  <span className="flex-1 ps-6">Checkpoint</span>
                  <RelativeTime timestamp={detail.checkpoint.savedAt} />
                </ThreadDetailsControl>
                <p className="line-clamp-2 ps-9 pe-2 text-xs text-muted-foreground">
                  {excerpt(detail.checkpoint.body)}
                </p>
              </>
            )}
            {detail?.rollup && (
              <ThreadDetailsControl tone="muted" onClick={() => show("rollup")}>
                <span className="flex-1 ps-6">Rollup</span>
                <RelativeTime timestamp={detail.rollup.savedAt} />
              </ThreadDetailsControl>
            )}
            {detail && (
              <ThreadDetailsControl tone="muted" onClick={() => show("tasks")}>
                <span className="flex-1 ps-6">Open tasks</span>
                {detail.openTasks.length}
                {blocked > 0 && " · " + blocked + " blocked"}
              </ThreadDetailsControl>
            )}
            {linked.slice(0, 2).map((item) => (
              <LinkedMeta
                key={item.meta.id}
                {...item}
                threadRef={threadRef}
                selection={selection}
              />
            ))}
            {linked.length > 2 && (
              <ThreadDetailsControl tone="muted" onClick={() => show("linked")}>
                <span className="flex-1 ps-6">
                  {linked.length - 2} more linked {linked.length === 3 ? "Meta" : "Metas"}
                </span>
                <ChevronRightIcon />
              </ThreadDetailsControl>
            )}
          </>
        )}
      </div>
    </ThreadDetailsSection>
  );
}
