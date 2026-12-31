/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-view): the Metas in the sidebar, by area, project, mission and portfolio,
// each opening the thread that leads it. See metas-view.md in the maintainer docs.
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  arrangeMetas,
  type MetaKind,
  type MetaNode,
  startsUnfolded,
} from "@tscode/shared/metas-view";
import { Link } from "@tanstack/react-router";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { readLocalApi } from "~/localApi";
import { bulkSnoozeMenu } from "../bulk/BulkSnoozeItems";
import { cn } from "~/lib/utils";
import { MetasIcon } from "../../metas/MetasIcon";
import { openMeta } from "../../metas/navigation";
import { RelativeTime } from "../../RelativeTime";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { useSectionFolds } from "../useSectionFolds";
import { CollapsibleSectionHeader } from "../../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Toggle, ToggleGroup } from "../../ui/toggle-group";
import { type CompactRowContext, CompactThreadRow } from "../CompactThreadRow";
import { KindIcon, KindWords } from "./MetaKindMark";
import { isArrangement, setMetasView, useMetasViewStore } from "./metasViewStore";
import type { MetasList, MetasView } from "./useMetasView";

type Thread = EnvironmentThreadShell;
type Node = MetaNode<Thread>;

const SECTION_NAMES: Readonly<Record<MetaKind, string>> = {
  area: "Areas",
  project: "Projects",
  mission: "Missions",
  portfolio: "Portfolios",
};
const LEAD_NOTES = {
  none: "No thread",
  unloaded: "Not loaded",
  /** The Space, the machine filter or the Filters leave it out, or it is archived. */
  hidden: "Hidden",
} as const;
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Under the Space's name: the arrangement, the started threads, and how fresh the Metas are. */
export function MetasViewBar({
  view,
  list,
}: {
  readonly view: MetasView;
  readonly list: MetasList;
}) {
  const { arrangement, showStarted } = useMetasViewStore();
  const { data, at, failure } = view.index;
  const startedCount = list.openThreads.filter(
    (thread) => view.places.get(keyOf(thread))?.role === "started" && list.includes(thread),
  ).length;
  const problem = view.refused ? (
    <>
      Metas refused the reader token.{" "}
      <Link to="/settings/metas" className="underline underline-offset-2">
        Settings
      </Link>
    </>
  ) : failure && at ? (
    <>
      Metas last read <RelativeTime timestamp={at} />
    </>
  ) : failure ? (
    "Metas isn’t answering. Trying again every minute."
  ) : !data ? (
    "Reading Metas…"
  ) : data.incomplete ? (
    "Some Metas couldn’t be read."
  ) : null;
  return (
    <div data-custom="sidebar-metas-bar" className="flex flex-col gap-1 px-2 pt-1.5">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <ToggleGroup
          aria-label="Arrange by"
          className="flex-1 *:flex-1 *:whitespace-nowrap"
          value={[arrangement]}
          onValueChange={([next]) => {
            if (isArrangement(next)) setMetasView({ arrangement: next });
          }}
        >
          <Toggle value="metas">Metas</Toggle>
          <Toggle value="by-meta">By Meta</Toggle>
          <Toggle value="groups">By group</Toggle>
        </ToggleGroup>
        <SharedTooltipTrigger
          label="Threads that a Meta’s thread started"
          render={
            <button
              type="button"
              aria-pressed={showStarted}
              onClick={() => setMetasView({ showStarted: !showStarted })}
              className={cn(
                "flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs tabular-nums outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                showStarted ? "text-sidebar-foreground" : "text-sidebar-muted-foreground",
              )}
            />
          }
        >
          {showStarted ? <CheckIcon aria-hidden className="size-3" /> : null}
          {`${startedCount} started`}
        </SharedTooltipTrigger>
      </div>
      {problem === null ? null : (
        <p role="status" className="px-0.5 text-2xs text-sidebar-muted-foreground">
          {problem}
        </p>
      )}
    </div>
  );
}

export function MetaKindLabel(props: {
  kind: MetaKind;
  count: number;
  expanded: boolean;
  onToggle: (all: boolean) => void;
}) {
  return (
    <h3>
      <CollapsibleSectionHeader
        variant="sidebar"
        data-sidebar-row={`shelf:meta-${props.kind}`}
        expanded={props.expanded}
        onClick={(event) => props.onToggle(event.shiftKey)}
        accessory={<span className="font-normal tabular-nums">{props.count}</span>}
      >
        {SECTION_NAMES[props.kind]}
      </CollapsibleSectionHeader>
    </h3>
  );
}

function unfoldMetas(nodes: readonly Node[], open: boolean, all: boolean) {
  const next = { ...useMetasViewStore.getState().unfolded };
  const pending = [...nodes];
  for (const current of pending) {
    if (current.children.length || current.contributors.length || current.started.length)
      next[current.meta.id] = open;
    if (all) pending.push(...current.children);
  }
  setMetasView({ unfolded: next });
}

/** What the usual list says while none of its active threads belong to a Meta. */
export function MetasGroupsEmpty() {
  return <span>No active threads of Metas here</span>;
}

export function SidebarMetas({
  view,
  list,
  context,
  threads,
}: {
  readonly view: MetasView;
  readonly list: MetasList;
  readonly context: CompactRowContext;
  /** Every loaded thread. */
  readonly threads: readonly Thread[];
}) {
  const showStarted = useMetasViewStore((state) => state.showStarted);
  const folds = useSectionFolds("metas");
  const metas = view.index.data;
  if (!metas) return null;
  const sections = arrangeMetas<Thread>({
    metas,
    places: view.places,
    threads: new Map(threads.map((thread) => [keyOf(thread), thread])),
    openKeys: new Set(list.openThreads.map(keyOf)),
    waitingKeys: new Set(list.waitingThreads.map(keyOf)),
    includes: list.includes,
    everySpace: list.everySpace,
    showStarted,
    activityOf: (thread) => Date.parse(resolveThreadActivityTimestamp(thread) ?? "") || 0,
  });
  if (sections.length === 0) {
    return (
      <p role="status" className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground">
        {list.everySpace ? "No open Metas." : "No Metas in this Space."}
      </p>
    );
  }
  return (
    <div data-custom="sidebar-metas">
      {sections.map(({ kind, nodes }) => (
        <section key={kind} aria-label={SECTION_NAMES[kind]} className="pb-2">
          <MetaKindLabel
            kind={kind}
            count={nodes.length}
            expanded={folds.isOpen(kind)}
            onToggle={(all) => {
              const open = !folds.isOpen(kind);
              if (all) unfoldMetas(nodes, open, true);
              folds.setOpen(kind, open);
            }}
          />
          {folds.isOpen(kind) && (
            <ul className="flex flex-col">
              {nodes.map((node) => (
                <MetaRow key={node.meta.id} node={node} context={context} nested={false} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function MetaRow({
  node,
  context,
  nested,
}: {
  readonly node: Node;
  readonly context: CompactRowContext;
  readonly nested: boolean;
}) {
  const { meta, lead, children, contributors, started } = node;
  const chosen = useMetasViewStore((state) => state.unfolded[meta.id]);
  const unfolded = chosen ?? startsUnfolded(node);
  const below = children.length + contributors.length + started.length;
  const arrow =
    below === 0 ? (
      <span aria-hidden className="-ms-1 -me-0.5 w-3 shrink-0" />
    ) : (
      <button
        type="button"
        aria-label={`${below} under ${meta.name}${!unfolded && node.waits ? ", needs you" : ""}`}
        aria-expanded={unfolded}
        onClick={(event) => {
          event.stopPropagation();
          unfoldMetas([node], !unfolded, event.shiftKey);
        }}
        // Its row opens the thread on Enter and Space.
        onKeyDown={(event) => event.stopPropagation()}
        className={cn(
          "relative -ms-1 -me-0.5 flex h-5 w-3 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none before:absolute before:-inset-x-1 before:-inset-y-0.5 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !unfolded && node.waits ? NEEDS_INPUT_INDIGO.text : "text-icon-muted",
        )}
      >
        <ChevronDownIcon aria-hidden className={cn("size-3 shrink-0", !unfolded && "-rotate-90")} />
      </button>
    );
  const rows: ReactNode =
    below > 0 && unfolded ? (
      <>
        {children.length + contributors.length > 0 ? (
          <ul className="ms-3.5 flex flex-col border-s border-sidebar-border">
            {children.map((child) => (
              <MetaRow key={child.meta.id} node={child} context={context} nested />
            ))}
            {contributors.map((thread) => (
              <CompactThreadRow
                key={keyOf(thread)}
                thread={thread}
                context={context}
                titleNote="contributor"
              />
            ))}
          </ul>
        ) : null}
        {started.length > 0 ? (
          <ul
            aria-label={`Started by ${meta.name}`}
            className="ms-3.5 flex flex-col border-s border-dashed border-sidebar-border"
          >
            {started.map((thread) => (
              <CompactThreadRow key={keyOf(thread)} thread={thread} context={context} />
            ))}
          </ul>
        ) : null}
      </>
    ) : null;
  const kindLabel = useMetasViewStore((state) => state.kindLabel);
  const note = nested && kindLabel === "none" ? meta.kind : undefined;
  if (lead === null) {
    const beside = context.routeThreadKey ? parseScopedThreadKey(context.routeThreadKey) : null;
    return (
      <li className="list-none">
        <div
          onContextMenu={async (event) => {
            event.preventDefault();
            event.stopPropagation();
            const menu = bulkSnoozeMenu([{ kind: "meta", id: meta.id }]);
            menu.handle(
              await readLocalApi()?.contextMenu.show(
                menu.items,
                { x: event.clientX, y: event.clientY },
                contextMenuSourceOf(event),
              ),
            );
          }}
          className="flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover"
        >
          {arrow}
          <MetasIcon className="size-4 shrink-0 opacity-50 grayscale" />
          <KindIcon kind={meta.kind} at="before" />
          <SharedTooltipTrigger
            label={beside ? "Open Meta Details" : "Open a thread to read this Meta beside it"}
            render={
              <button
                type="button"
                onKeyDown={openContextMenuFromKeyboard}
                aria-disabled={beside === null}
                onClick={() => {
                  if (beside) openMeta(beside, { id: meta.id, back: [] });
                }}
                className="min-w-0 cursor-pointer truncate rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
          >
            <KindWords kind={meta.kind} at="before" />
            <span dir="auto">{meta.name}</span>
            <KindWords kind={meta.kind} at="after" />
            {note ? <span className="text-xs"> · {note}</span> : null}
          </SharedTooltipTrigger>
          <KindIcon kind={meta.kind} at="after" />
          <span className="ms-auto shrink-0 text-xs">{LEAD_NOTES[node.leadMissing ?? "none"]}</span>
        </div>
        {rows}
      </li>
    );
  }
  return (
    <CompactThreadRow
      thread={{ ...lead, title: meta.name }}
      context={context}
      leading={arrow}
      titleNote={note}
      nestedRows={rows}
    />
  );
}
