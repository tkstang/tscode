/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { FileTree, useFileTree } from "@pierre/trees/react";
import { ChevronRightIcon, DiamondIcon, XIcon } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useTheme } from "~/hooks/useTheme";
import { T3_PIERRE_ICONS } from "~/pierre-icons";
import { PIERRE_TREE_UNSAFE_CSS, pierreTreeStyle } from "~/pierre-tree-theme";
import { FileExplorerPane } from "../files/FileExplorerPane";
import { isMarkdownPreviewFile } from "../files/filePreviewMode";
import { FILE_SURFACE_SUBHEADER_CLASS, FileSurfaceAction } from "../files/fileSurfaceChrome";
import ReadOnlySourcePreview from "../files/ReadOnlySourcePreview";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { InputGroup, InputGroupInput } from "../ui/input-group";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { LocalImage, MetaMarkdown } from "./MetaMarkdown";
import { BackButton, ClosedStatus, MetaPanel, ReadState, type ContentProps } from "./MetaPanel";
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
    if (searching) return model.resetPaths(paths);
    const initialExpandedPaths = model
      .getVisibleRows(0, model.getVisibleCount())
      .filter((row) => row.isExpanded)
      .map((row) => row.path);
    model.resetPaths(paths, { initialExpandedPaths });
  }, [model, paths, searching]);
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
  const segments = path.split("/");
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className={FILE_SURFACE_SUBHEADER_CLASS}>
        <nav aria-label="File path" className="flex min-w-0 flex-1 items-center text-xs" dir="ltr">
          {segments.map((segment, index) => (
            <Fragment key={segments.slice(0, index + 1).join("/")}>
              {index > 0 && (
                <ChevronRightIcon
                  aria-hidden
                  className="mx-1 size-3.5 shrink-0 text-muted-foreground/60"
                />
              )}
              {index === segments.length - 1 ? (
                <span aria-current="page" className="min-w-0 truncate font-medium">
                  {segment}
                </span>
              ) : (
                <span className="max-w-24 min-w-4 shrink-99 truncate text-muted-foreground">
                  {segment}
                </span>
              )}
            </Fragment>
          ))}
        </nav>
        <FileSurfaceAction
          label="Close file"
          onPress={() => openMeta(threadRef, { ...selection, file: undefined }, "meta-files")}
        >
          <XIcon className="size-3.5" />
        </FileSurfaceAction>
      </div>
      <ReadState answer={answer} retry={() => void resource.load(undefined, true)}>
        {body instanceof Blob ? (
          <div className="min-h-0 flex-1 overflow-auto p-4">
            <LocalImage body={body} alt={path} />
          </div>
        ) : (
          body !== null &&
          (isMarkdownPreviewFile(path) ? (
            <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto max-w-4xl px-6 py-5 text-sm">
                <MetaMarkdown
                  threadRef={threadRef}
                  selection={selection}
                  visible={visible}
                  source={path}
                  commit={commit}
                  text={body}
                />
              </div>
            </div>
          ) : (
            <ReadOnlySourcePreview name={path} text={body} wordWrap />
          ))
        )}
      </ReadState>
    </div>
  );
}

function Files({
  threadRef,
  selection,
  detail,
  meta,
  visible,
  refreshDetail,
  back,
  headingRef,
}: ContentProps) {
  const reader = useReader();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const file = selection.file;
  const requested = file?.commit ?? detail.workspaceCommit;
  const listing = reader.listing(meta.id, requested);
  const current = useAnswer(listing, visible);
  // Keep clicks, generated records and the timestamp on the displayed snapshot until it swaps.
  const [previous, setPrevious] = useState(current);
  if (current.data && current !== previous) setPrevious(current);
  const answer =
    !file && !current.data && previous.data ? { ...previous, failure: current.failure } : current;
  const commit = answer.data?.commit ?? requested;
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
    if (latest !== requested) {
      refreshSelection(threadRef, selection, latest);
      return;
    }
    void listing.load(undefined, true);
    if (expanded && answer.data?.records) void folded.load(undefined, true);
    if (file) void reader.file(meta.id, commit, file.path).load(undefined, true);
  };
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <header className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border/60 px-2 text-xs">
        <BackButton back={back} />
        <DiamondIcon aria-hidden className="ms-1 size-3.5 shrink-0 text-muted-foreground" />
        <h2 ref={headingRef} tabIndex={-1} dir="auto" className="min-w-0 truncate font-medium">
          {meta.name}
        </h2>
        <ClosedStatus closed={meta.closed} />
        {answer.at && (
          <SharedTooltipTrigger
            label={commit}
            render={<span className="ms-auto shrink-0 ps-2 pe-1 text-2xs text-muted-foreground" />}
          >
            Read <RelativeTime timestamp={answer.at} />
          </SharedTooltipTrigger>
        )}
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
            <div className="flex h-10 min-h-10 shrink-0 items-center gap-1 border-b border-border/60 px-2">
              <SharedTooltipTrigger
                label="Refresh files"
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Refresh Meta files"
                    onClick={refresh}
                  />
                }
              >
                <RefreshIcon />
              </SharedTooltipTrigger>
              <div className="flex min-w-0 flex-1">
                <InputGroup variant="ghost" className="h-7 min-w-0 flex-1">
                  <InputGroupInput
                    size="sm"
                    dir="ltr"
                    type="text"
                    role="searchbox"
                    aria-label="Search files"
                    placeholder="Search files"
                    spellCheck={false}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </InputGroup>
              </div>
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
                <p role="status" className="flex-1 px-3 py-4 text-xs text-muted-foreground">
                  No matching files.
                </p>
              )}
              {!!answer.data?.records && (
                <details
                  open={expanded}
                  onToggle={(event) => setExpanded(event.currentTarget.open)}
                  className="group max-h-1/2 shrink-0 overflow-y-auto border-t border-border/60 p-1 text-xs"
                >
                  <summary className="flex h-7 cursor-pointer list-none items-center gap-1.5 rounded-md ps-5 pe-2 text-muted-foreground outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
                    />
                    <span className="min-w-0 truncate">
                      <span className="font-medium">records</span> · {answer.data.records} generated
                      files
                    </span>
                  </summary>
                  {expanded && (
                    <ReadState
                      compact
                      answer={records}
                      retry={() => void folded.load(undefined, true)}
                    >
                      {records.data?.files
                        .filter((item) => item.path.toLowerCase().includes(search))
                        .map((item) => (
                          <button
                            type="button"
                            key={item.path}
                            dir="ltr"
                            className="block h-6 w-full cursor-pointer truncate rounded-md ps-10 pe-2 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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
