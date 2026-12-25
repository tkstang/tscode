/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox): Home's Inbox page. Sections on the left, the selected thread's
// preview on the right, answered and triaged without leaving Home.
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useSuperpins } from "../sidebar/superpin/superpinStore";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { canSnooze, effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  ClockIcon,
  PinIcon,
  PinOffIcon,
  SquareArrowOutUpRightIcon,
  Undo2Icon,
} from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { create } from "zustand";

import { useClientSettings } from "../../hooks/useSettings";
import { useThreadActions } from "../../hooks/useThreadActions";
import { isEditableFocused } from "../../lib/editableFocus";
import { cn } from "../../lib/utils";
import { registerCommands } from "../../shortcuts/dispatcher";
import { useEnvironmentScope } from "../../state/session";
import { threadTriagePermitted } from "../../state/use-orchestration-command";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets, snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "../ui/menu";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  deriveInboxSections,
  type InboxRow,
  type InboxSectionId,
  matchesInboxFilter,
  moveInboxSelection,
  visibleInboxRows,
} from "./homeInbox.logic";
import { HomeInboxPreview } from "./HomeInboxPreview";
import type { RequestCardKeys } from "./RequestCards";
import { useHomeReader, useHomeReaderSettings } from "./homeReader";
import {
  APP_LABEL,
  deriveReaderRows,
  kindLabel,
  type ReaderRow,
  readerNotes,
} from "./homeReader.logic";
import { HomeReaderPreview } from "./HomeReaderPreview";
import { homeKeysAllowed } from "./homeKeys";
import { formatAgo } from "./homePage.logic";
import { readerColor, WAITING_COLOR, WORKING_DOT } from "./homeStatusColors";
import { coverageNotes, THREAD_COVERAGE_NOTES, useHome, WAITING_LABEL } from "./HomePage";

type ListSectionId = InboxSectionId | "apps";
// Custom (tkstang/home-reader): Orca and super.engineering rows list beside T3's own.
type ListRow = InboxRow | ReaderRow;
const isReaderRow = (row: ListRow): row is ReaderRow => "session" in row;

const SECTION_LABEL: Record<ListSectionId, string> = {
  needs: "Needs you",
  ready: "Ready for you",
  apps: "Other apps",
  working: "Working",
  snoozed: "Snoozed",
};

const formatClock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** The Inbox's view state outlives the page, so switching to another Home page keeps it. */
const useInboxView = create<{
  readonly selected: string | null;
  readonly index: number;
  readonly folded: ReadonlyArray<InboxSectionId>;
  readonly query: string;
}>(() => ({
  selected: null,
  index: 0,
  folded: ["working", "snoozed"],
  query: "",
}));

function selectRow(rows: ReadonlyArray<ListRow>, key: string | null) {
  const index =
    key === null
      ? 0
      : Math.max(
          0,
          rows.findIndex((row) => row.key === key),
        );
  useInboxView.setState({ selected: key, index });
}

export function HomeInboxPage() {
  const home = useHome();
  const view = useInboxView();
  const filterRef = useRef<HTMLInputElement>(null);
  const previewKeys = useRef<RequestCardKeys | null>(null);

  const project = (row: InboxRow) => home.projectTitle(row.environmentId, row.projectId);
  const filtering = view.query.trim() !== "";
  const reader = useHomeReader();
  const { placement } = useHomeReaderSettings();
  const readerRows = deriveReaderRows(reader.answer, {
    placement,
    hidden: reader.hidden,
    unreachable: reader.failure !== null,
  }).filter((row) => matchesInboxFilter(row.session, row.session.project ?? null, view.query));
  const sections = deriveInboxSections(home.threads, home.waiting, { now: home.now }).flatMap(
    (section): Array<{ readonly id: ListSectionId; readonly rows: ReadonlyArray<ListRow> }> => {
      const own = section.rows.filter((row) => matchesInboxFilter(row, project(row), view.query));
      const joined = {
        ...section,
        rows: [...own, ...readerRows.filter((row) => row.section === section.id)],
      };
      const apps = readerRows.filter((row) => row.section === "apps");
      return section.id === "ready" && apps.length > 0
        ? [joined, { id: "apps", rows: apps }]
        : [joined];
    },
  );
  const folded = new Set<string>(view.folded);
  const rows = visibleInboxRows(sections, folded, filtering);
  // Derived, not synced: a selection that left the list falls to the row now in its place.
  const selectedKey = moveInboxSelection(rows, view.selected, 0, view.index);
  const selectedRow = rows.find((row) => row.key === selectedKey) ?? null;
  const selectedReader = selectedRow !== null && isReaderRow(selectedRow) ? selectedRow : null;
  const selected = selectedRow !== null && !isReaderRow(selectedRow) ? selectedRow : null;
  const shell =
    selected === null
      ? undefined
      : home.threads.find(
          (thread) =>
            thread.environmentId === selected.environmentId && thread.id === selected.threadId,
        );
  const actions = useRowActions(selected, shell, home.now);
  // Per row, so a selection that moves never carries the open menu to another thread.
  const [snoozeMenuFor, setSnoozeMenuFor] = useState<string | null>(null);
  // Acting on a fallback selection keeps it, so the row it replaced can't take it back.
  const holdSelection = () => {
    if (selectedKey !== view.selected) selectRow(rows, selectedKey);
  };
  const notes = coverageNotes(home.threadCoverage, THREAD_COVERAGE_NOTES);
  const switchboardNotes =
    placement === "hidden"
      ? []
      : readerNotes({
          answer: reader.answer,
          failure: reader.failure,
          answeredAt: reader.answeredAt,
          formatTime: formatClock,
        });
  const messages = useMessages();

  const open = (row: InboxRow | null) => {
    if (row) home.openThread(row.environmentId, row.threadId);
  };
  const move = (step: -1 | 1) => selectRow(rows, moveInboxSelection(rows, selectedKey, step));

  const onSettleKey = useEffectEvent((event: KeyboardEvent) => {
    if (actions === null || !actions.canSettle) return false;
    if (!event.repeat) actions.toggleSettle();
  });
  const onPinKey = useEffectEvent((event: KeyboardEvent) => {
    if (actions === null || !actions.canPin) return false;
    if (!event.repeat) actions.togglePin();
  });
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false;
    if (isEditableFocused(event.target)) return false;
    // A focused control other than a row keeps Enter and Space for itself.
    const onControl =
      event.target instanceof Element &&
      event.target.closest("button, a, [role='button']") !== null &&
      event.target.closest("[data-inbox-row]") === null;
    if (onControl && (event.key === "Enter" || event.key === " ")) return false;
    holdSelection();
    // The preview's question takes its digits and Enter first (Thomas, S1).
    if (previewKeys.current?.key(event)) {
      event.preventDefault();
      return true;
    }
    switch (event.key) {
      case "ArrowDown":
      case "j":
        move(1);
        break;
      case "ArrowUp":
      case "k":
        move(-1);
        break;
      case "Enter":
        open(selected);
        break;
      case "z":
        if (actions === null || !actions.canSnoozeNow) return false;
        if (actions.snoozed) actions.unsnooze();
        else setSnoozeMenuFor(selected?.key ?? null);
        break;
      case "/":
        filterRef.current?.focus();
        break;
      case "Escape":
        if (!filtering) return false;
        useInboxView.setState({ query: "" });
        break;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the Inbox's keys with the dispatcher while the page is mounted
  useEffect(
    () =>
      registerCommands(
        { "thread.settle": onSettleKey, "thread.pin": onPinKey },
        { when: homeKeysAllowed, onKeyDown: onKey },
      ),
    [],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-custom="home-inbox">
      <div className="grid min-h-0 flex-1 max-md:overflow-y-auto md:grid-cols-[minmax(18rem,26rem)_1fr]">
        <div className="flex min-h-0 flex-col md:border-r">
          <div className="border-b px-3 py-2">
            <input
              ref={filterRef}
              type="search"
              value={view.query}
              placeholder="Filter by title or project  /"
              aria-label="Filter the inbox"
              onChange={(event) => useInboxView.setState({ query: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  move(event.key === "ArrowDown" ? 1 : -1);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  open(selected);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  if (filtering) useInboxView.setState({ query: "" });
                  else event.currentTarget.blur();
                }
              }}
              className="w-full rounded-md border bg-background px-2 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          </div>
          {notes.length > 0 || switchboardNotes.length > 0 ? (
            <div role="status" className="border-b px-3 py-1.5 text-xs text-warning-foreground">
              {notes.map((note) => (
                <p key={note.kind}>{messages(note.text)}</p>
              ))}
              {switchboardNotes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          ) : null}
          <div className="min-h-0 flex-1 md:overflow-y-auto">
            {sections.map((section) => {
              if (section.id !== "needs" && section.rows.length === 0) return null;
              const isFolded = !filtering && folded.has(section.id);
              const foldable = section.id === "needs" || section.id === "apps" ? null : section.id;
              return (
                <section key={section.id} aria-label={SECTION_LABEL[section.id]}>
                  <h3 className="sticky top-0 z-10 bg-background">
                    {foldable === null ? (
                      <span className="flex items-center gap-2 px-3 pt-3 pb-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">
                        {SECTION_LABEL[section.id]}
                        <span className="tabular-nums">{section.rows.length}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-expanded={!isFolded}
                        className="flex w-full cursor-pointer items-center gap-1 px-3 pt-3 pb-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase hover:text-foreground"
                        onClick={() =>
                          useInboxView.setState(({ folded: current }) => ({
                            folded: current.includes(foldable)
                              ? current.filter((id) => id !== foldable)
                              : [...current, foldable],
                          }))
                        }
                      >
                        <ChevronRightIcon
                          className={cn("size-3", isFolded ? "" : "rotate-90")}
                          aria-hidden
                        />
                        {SECTION_LABEL[section.id]}
                        <span className="ml-1 tabular-nums">{section.rows.length}</span>
                      </button>
                    )}
                  </h3>
                  {section.id === "needs" && section.rows.length === 0 ? (
                    <p className="px-3 py-2 text-sm text-muted-foreground">
                      {filtering
                        ? "Nothing here matches the filter."
                        : home.threadCoverage.kind === "complete"
                          ? "Nothing needs you."
                          : home.threadCoverage.kind === "loading"
                            ? "Loading…"
                            : "Nothing here from the environments that answered."}
                    </p>
                  ) : isFolded ? null : (
                    <ul>
                      {section.rows.map((row) =>
                        isReaderRow(row) ? (
                          <ReaderRowItem
                            key={row.key}
                            row={row}
                            selected={row.key === selectedKey}
                            nowMs={home.nowMs}
                            onSelect={() => selectRow(rows, row.key)}
                          />
                        ) : (
                          <InboxRowItem
                            key={row.key}
                            row={row}
                            selected={row.key === selectedKey}
                            project={project(row)}
                            environment={home.environmentLabel(row.environmentId)}
                            now={home.now}
                            nowMs={home.nowMs}
                            onSelect={() => selectRow(rows, row.key)}
                            onOpen={() => open(row)}
                          />
                        ),
                      )}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
        <div
          className="flex min-h-0 flex-col max-md:border-t md:overflow-y-auto"
          onPointerDownCapture={holdSelection}
          onFocusCapture={holdSelection}
        >
          {selectedReader ? (
            <HomeReaderPreview key={selectedReader.key} row={selectedReader} nowMs={home.nowMs} />
          ) : selected ? (
            <HomeInboxPreview
              key={selected.key}
              row={selected}
              shell={shell}
              project={project(selected)}
              environment={home.environmentLabel(selected.environmentId)}
              keysRef={previewKeys}
              actions={
                <InboxActions
                  actions={actions}
                  environmentId={selected.environmentId}
                  now={home.now}
                  snoozeMenuOpen={snoozeMenuFor === selected.key}
                  onSnoozeMenuOpenChange={(open) => setSnoozeMenuFor(open ? selected.key : null)}
                  onOpen={() => open(selected)}
                />
              }
            />
          ) : (
            <p className="p-4 text-sm text-muted-foreground">
              Select a thread to see its latest reply. ↑ ↓ move, ⏎ opens.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const dotOf = (row: Pick<InboxRow, "reason" | "running">) =>
  row.reason !== null
    ? WAITING_COLOR[row.reason].dot
    : row.running
      ? WORKING_DOT
      : "bg-muted-foreground/40";

function StatusBadge(props: { readonly className: string; readonly children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-4 shrink-0 items-center rounded-sm px-1 text-2xs font-medium",
        props.className,
      )}
    >
      {props.children}
    </span>
  );
}

function InboxRowItem(props: {
  readonly row: InboxRow;
  readonly selected: boolean;
  readonly project: string | null;
  readonly environment: string | null;
  readonly now: string;
  readonly nowMs: number;
  readonly onSelect: () => void;
  readonly onOpen: () => void;
}) {
  const messages = useMessages();
  const { row } = props;
  const when =
    row.at === null
      ? null
      : row.section === "snoozed"
        ? `wakes ${snoozeWakeLabel(row.at, { now: props.now }, messages)}`
        : formatAgo(row.at, props.nowMs);
  const meta = [props.project, props.environment, when].filter(Boolean).join(" · ");
  const ref = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the keyboard selection in view as it moves
  useEffect(() => {
    if (props.selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [props.selected]);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        data-inbox-row
        aria-current={props.selected ? "true" : undefined}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-start gap-2 border-l-2 border-transparent px-3 py-1.5 text-left hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.selected && "border-primary bg-accent",
        )}
        onClick={props.onSelect}
        onDoubleClick={props.onOpen}
      >
        <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", dotOf(row))} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.title}</span>
            {row.reason !== null && row.section === "needs" ? (
              <StatusBadge className={WAITING_COLOR[row.reason].badge}>
                {messages(WAITING_LABEL[row.reason])}
              </StatusBadge>
            ) : null}
          </span>
          {meta ? (
            <span className="block truncate text-xs text-muted-foreground">{meta}</span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

/** An Orca or super.engineering row: Home can't open it, so Enter and double-click do nothing. */
function ReaderRowItem(props: {
  readonly row: ReaderRow;
  readonly selected: boolean;
  readonly nowMs: number;
  readonly onSelect: () => void;
}) {
  const { session } = props.row;
  const ago = formatAgo(session.since, props.nowMs);
  const meta = [
    APP_LABEL[session.app],
    session.project,
    session.machine,
    ago === "" ? null : ago === "now" ? "now" : `${ago} ago`,
  ]
    .filter(Boolean)
    .join(" · ");
  const badge = props.row.needsYou ? kindLabel(session.kind) : null;
  const color = readerColor(session.kind);
  const ref = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the keyboard selection in view as it moves
  useEffect(() => {
    if (props.selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [props.selected]);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        data-inbox-row
        data-reader-row
        aria-current={props.selected ? "true" : undefined}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-start gap-2 border-l-2 border-transparent px-3 py-1.5 text-left hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.selected && "border-primary bg-accent",
          props.row.dimmed && "opacity-60",
        )}
        onClick={props.onSelect}
      >
        <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", color.dot)} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{session.title}</span>
            {badge ? <StatusBadge className={color.badge}>{badge}</StatusBadge> : null}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{meta}</span>
        </span>
      </button>
    </li>
  );
}

type RowActions = NonNullable<ReturnType<typeof useRowActions>>;

/** Settle, pin and snooze for the selected row, shared by its buttons and its keys. */
function useRowActions(
  row: InboxRow | null,
  shell: EnvironmentThreadShell | undefined,
  now: string,
) {
  const messages = useMessages();
  const {
    settleThread,
    unsettleThread,
    pinThread,
    confirmAndUnpinThread,
    snoozeThread,
    unsnoozeThread,
  } = useThreadActions();
  const canOperate = useEnvironmentScope(row?.environmentId ?? null, AuthOrchestrationOperateScope);
  const superpinned = useSuperpins(
    ({ keys }) =>
      row !== null &&
      keys.includes(scopedThreadKey(scopeThreadRef(row.environmentId, row.threadId))),
  );
  if (row === null || shell === undefined) return null;
  const ref = scopeThreadRef(row.environmentId, row.threadId);
  const report = (title: string) => (result: AtomCommandResult<unknown, unknown>) => {
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: errorDisplayMessage(error, messages) ?? undefined,
      }),
    );
  };
  const settled = shell.settledOverride === "settled";
  const pinned = shell.pinnedAt != null || superpinned;
  const snoozed = effectiveSnoozed(shell, { now });
  const canSettle = threadTriagePermitted(row.environmentId);
  return {
    settled,
    pinned,
    snoozed,
    canSettle,
    canPin: canOperate,
    canSnoozeNow: canSettle && (snoozed || canSnooze(shell, { now })),
    toggleSettle: () =>
      void (settled ? unsettleThread(ref) : settleThread(ref)).then(
        report(settled ? "Couldn’t reopen the thread" : "Couldn’t settle the thread"),
      ),
    togglePin: () =>
      void (pinned ? confirmAndUnpinThread(ref) : pinThread(ref)).then(
        report(pinned ? "Couldn’t unpin the thread" : "Couldn’t pin the thread"),
      ),
    snooze: (until: string) =>
      void snoozeThread(ref, until).then(report("Couldn’t snooze the thread")),
    unsnooze: () => void unsnoozeThread(ref).then(report("Couldn’t wake the thread")),
  };
}

function InboxActions(props: {
  readonly actions: RowActions | null;
  readonly environmentId: InboxRow["environmentId"];
  readonly now: string;
  readonly snoozeMenuOpen: boolean;
  readonly onSnoozeMenuOpenChange: (open: boolean) => void;
  readonly onOpen: () => void;
}) {
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { actions } = props;
  const presets = props.snoozeMenuOpen
    ? resolveSnoozePresets(new Date(props.now), timestampFormat, props.environmentId, messages)
    : [];
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-custom="home-inbox-actions">
      <Button size="compact" onClick={props.onOpen}>
        <SquareArrowOutUpRightIcon />
        Open
        <MenuShortcut>⏎</MenuShortcut>
      </Button>
      {actions === null ? null : (
        <>
          {actions.snoozed ? (
            <Button
              variant="outline"
              size="compact"
              disabled={!actions.canSnoozeNow}
              onClick={actions.unsnooze}
            >
              <AlarmClockOffIcon />
              Wake
              <MenuShortcut>Z</MenuShortcut>
            </Button>
          ) : (
            <Menu open={props.snoozeMenuOpen} onOpenChange={props.onSnoozeMenuOpenChange}>
              <MenuTrigger
                disabled={!actions.canSnoozeNow}
                render={<Button variant="outline" size="compact" />}
              >
                <ClockIcon />
                Snooze
                <MenuShortcut>Z</MenuShortcut>
              </MenuTrigger>
              <MenuPopup align="start">
                {presets.map((preset) => (
                  <MenuItem
                    key={preset.id}
                    onClick={() => {
                      const choice = pickSnoozePreset(
                        presets,
                        preset.id,
                        timestampFormat,
                        props.environmentId,
                        messages,
                      );
                      if (choice) actions.snooze(choice.snoozedUntil);
                    }}
                  >
                    {preset.label}
                    <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                  </MenuItem>
                ))}
                {presets.length ? <MenuSeparator /> : null}
                <MenuItem
                  onClick={async () => {
                    const choice = await requestCustomSnooze();
                    if (choice) actions.snooze(choice.snoozedUntil);
                  }}
                >
                  Custom…
                </MenuItem>
              </MenuPopup>
            </Menu>
          )}
          <Button
            variant="outline"
            size="compact"
            disabled={!actions.canSettle}
            onClick={actions.toggleSettle}
          >
            {actions.settled ? <Undo2Icon /> : <CircleCheckIcon />}
            {actions.settled ? "Reopen" : "Settle"}
            <MenuShortcut>⇧⌘S</MenuShortcut>
          </Button>
          <Button
            variant="outline"
            size="compact"
            disabled={!actions.canPin}
            onClick={actions.togglePin}
          >
            {actions.pinned ? <PinOffIcon /> : <PinIcon />}
            {actions.pinned ? "Unpin" : "Pin"}
            <MenuShortcut>⇧⌘P</MenuShortcut>
          </Button>
        </>
      )}
    </div>
  );
}
