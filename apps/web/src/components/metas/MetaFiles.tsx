/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { FileTree, useFileTree } from "@pierre/trees/react";
import { RefreshCwIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useTheme } from "~/hooks/useTheme";
import { T3_PIERRE_ICONS } from "~/pierre-icons";
import { PIERRE_TREE_UNSAFE_CSS, pierreTreeStyle } from "~/pierre-tree-theme";
import { FileExplorerPane } from "../files/FileExplorerPane";
import { isMarkdownPreviewFile } from "../files/filePreviewMode";
import ReadOnlySourcePreview from "../files/ReadOnlySourcePreview";
import { RelativeTime } from "../RelativeTime";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { LocalImage, MetaMarkdown } from "./MetaMarkdown";
import { ClosedStatus, MetaPanel, ReadState, type ContentProps } from "./MetaPanel";
import { openMeta, refreshSelection, type PanelProps } from "./navigation";
import { useReader } from "./reader";
import { useAnswer } from "./useMetas";

export default function MetaFiles(props: PanelProps) {
  return <MetaPanel {...props} Content={Files} />;
}

function Tree({
  paths,
  onOpen,
  searching,
  selectedPath,
}: {
  paths: string[];
  searching: boolean;
  selectedPath: string | undefined;
  onOpen: (path: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const select = useStableCallback((path: string) => {
    if (paths.includes(path)) onOpen(path);
  });
  const { model } = useFileTree({
    paths: [],
    icons: T3_PIERRE_ICONS,
    unsafeCSS: PIERRE_TREE_UNSAFE_CSS,
    density: "compact",
    initialExpansion: searching ? "open" : "closed",
    search: false,
    onSelectionChange: (selected) => {
      const path = selected.at(-1);
      if (path) select(path);
    },
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pierre owns the expanded folders and visible paths.
  useEffect(() => {
    model.resetPaths(paths);
  }, [model, paths]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A link or closing a preview changes selection outside the tree.
  useEffect(() => {
    for (const path of model.getSelectedPaths()) {
      if (path !== selectedPath && paths.includes(path)) model.getItem(path)?.deselect();
    }
  }, [model, selectedPath, paths]);
  return (
    <FileTree
      model={model}
      aria-label="Meta files"
      className="min-h-0 flex-1 overflow-hidden"
      style={pierreTreeStyle(resolvedTheme)}
    />
  );
}

function Preview({
  threadRef,
  selection,
  visible,
  path,
  commit,
}: PanelProps & Pick<ContentProps, "selection"> & { path: string; commit: string }) {
  const reader = useReader();
  const resource = reader.file(selection.id, commit, path);
  const answer = useAnswer(resource, visible);
  const body = answer.data;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b p-2">
        <span className="flex-1 truncate text-xs" dir="ltr">
          {path}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close file"
          onClick={() => openMeta(threadRef, { ...selection, file: undefined }, "meta-files")}
        >
          <XIcon />
        </Button>
      </div>
      <ReadState answer={answer} retry={() => void resource.load(undefined, true)}>
        {body instanceof Blob ? (
          <div className="overflow-auto p-3">
            <LocalImage body={body} alt={path} />
          </div>
        ) : (
          body !== null &&
          (isMarkdownPreviewFile(path) ? (
            <div className="overflow-y-auto p-4 text-sm">
              <MetaMarkdown
                threadRef={threadRef}
                selection={selection}
                visible={visible}
                source={path}
                commit={commit}
                text={body}
              />
            </div>
          ) : (
            <ReadOnlySourcePreview name={path} text={body} wordWrap />
          ))
        )}
      </ReadState>
    </div>
  );
}

function Files({ threadRef, selection, detail, meta, visible, refreshDetail }: ContentProps) {
  const reader = useReader();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const file = selection.file;
  const commit = file?.commit ?? detail.workspaceCommit;
  const listing = reader.listing(meta.id, commit);
  const answer = useAnswer(listing, visible);
  const folded = reader.listing(meta.id, commit, true);
  const records = useAnswer(folded, visible && expanded && !!answer.data?.records);
  const search = query.trim().toLowerCase();
  const paths = (answer.data?.files ?? [])
    .map((item) => item.path)
    .filter((path) => path.toLowerCase().includes(search));
  const open = (path: string) =>
    openMeta(threadRef, { ...selection, file: { commit, path } }, "meta-files");
  const refresh = async () => {
    const latest = await refreshDetail();
    if (!latest || useReader.getState().generation !== reader.generation) return;
    if (latest !== commit) {
      refreshSelection(threadRef, selection, latest);
      return;
    }
    void listing.load(undefined, true);
    if (expanded && answer.data?.records) void folded.load(undefined, true);
    if (file) void reader.file(meta.id, commit, file.path).load(undefined, true);
  };
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b p-2 text-xs">
        <strong className="flex-1 truncate">{meta.name}</strong>
        <ClosedStatus closed={meta.closed} />
        {answer.at && (
          <SharedTooltipTrigger label={commit} render={<span className="text-muted-foreground" />}>
            Read <RelativeTime timestamp={answer.at} />
          </SharedTooltipTrigger>
        )}
        <Button size="icon-xs" variant="ghost" aria-label="Refresh Meta files" onClick={refresh}>
          <RefreshCwIcon />
        </Button>
      </header>
      <div
        className={
          file ? "flex min-h-0 flex-1 @max-[440px]:[&>aside]:hidden" : "flex min-h-0 flex-1"
        }
      >
        {file && (
          <Preview
            key={file.path}
            threadRef={threadRef}
            selection={selection}
            visible={visible}
            {...file}
          />
        )}

        <FileExplorerPane
          resizable={!!file}
          storageKey="tkstang:metas:explorer-width"
          defaultWidthFraction={0.32}
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="p-2">
              <Input
                size="sm"
                dir="ltr"
                type="search"
                aria-label="Search files"
                placeholder="Search files"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <ReadState answer={answer} retry={() => void listing.load(undefined, true)}>
              {paths.length ? (
                <Tree
                  key={search ? "matches" : "tree"}
                  paths={paths}
                  searching={!!search}
                  selectedPath={file?.path}
                  onOpen={open}
                />
              ) : (
                <p className="p-2 text-xs">No matching files.</p>
              )}
              {!!answer.data?.records && (
                <details
                  open={expanded}
                  onToggle={(event) => setExpanded(event.currentTarget.open)}
                  className="max-h-1/2 overflow-auto border-t p-2 text-xs"
                >
                  <summary className="cursor-pointer">
                    records · {answer.data.records} generated files
                  </summary>
                  {expanded && (
                    <ReadState answer={records} retry={() => void folded.load(undefined, true)}>
                      {records.data?.files
                        .filter((item) => item.path.toLowerCase().includes(search))
                        .map((item) => (
                          <button
                            type="button"
                            key={item.path}
                            dir="ltr"
                            className="block w-full truncate p-1 text-left hover:bg-muted"
                            onClick={() => open(item.path)}
                          >
                            {item.path.slice(8)}
                          </button>
                        ))}
                    </ReadState>
                  )}
                </details>
              )}
            </ReadState>
          </div>
        </FileExplorerPane>
      </div>
    </div>
  );
}
