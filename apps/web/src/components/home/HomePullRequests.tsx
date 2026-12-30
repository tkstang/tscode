/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-pull-requests): Home's Pull requests page. Pull requests your threads link,
// in groups by who has the next step, and a box that starts one thread for the ones you select.
import { msg, type Msg, useGT, useMessages } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { isEditableFocused } from "../../lib/editableFocus";
import { cn } from "../../lib/utils";
import { registerCommands } from "../../shortcuts/dispatcher";
import { textDirection } from "../../textDirection";
import {
  resolveSidebarThreadStatus,
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "../sidebar/SidebarThreadRow";
import { Badge } from "../ui/badge";
import { Checkbox } from "../ui/checkbox";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { homeKeysAllowed } from "./homeKeys";
import { openPullRequestsSummary, type PullRequestAttention } from "./homePage.logic";
import { coverageNotes, HomePanel, THREAD_COVERAGE_NOTES, useHome } from "./HomePage";
import { usePullRequestFilter } from "./homePullRequestFilter";
import {
  filterPullRequestGroups,
  nameOfShow,
  type PersonalSides,
  pullRequestOrganizations,
} from "./homePullRequestFilter.logic";
import {
  type PullRequestGroupId,
  type PullRequestGroupRows,
  type PullRequestRow,
  pullRequestRef,
  setSelected,
  toggleSelected,
} from "./homePullRequests.logic";
import {
  clearPullRequestSelection,
  forgetStarted,
  holdPlaces,
  releaseHeldPlaces,
  selectPullRequests,
  togglePullRequestGroup,
  useHomePullRequestsStore,
} from "./homePullRequestsStore";
import { PullRequestFilterBar } from "./PullRequestFilterBar";
import { PullRequestThreadBox } from "./PullRequestThreadBox";
import { useOpenHomePullRequest } from "./useOpenHomePullRequest";

// Reuses the pull request page's strings where one says the same thing.
const PR_LABEL: Record<PullRequestAttention, string | Msg> = {
  failing: msg("Checks failing"),
  "changes-requested": msg("Changes requested"),
  conflicting: msg("Has conflicts"),
  rebase: msg("Needs rebase"),
  pending: msg("Checks running"),
  "review-required": msg("Review required"),
  ready: msg("Checks passing"),
  approved: msg({ context: "review decision" })`Approved`,
  unknown: msg("Not synced"),
};

const PR_VARIANT: Record<PullRequestAttention, "error" | "warning" | "success" | "secondary"> = {
  failing: "error",
  "changes-requested": "warning",
  conflicting: "warning",
  rebase: "warning",
  pending: "secondary",
  "review-required": "secondary",
  ready: "success",
  approved: "success",
  unknown: "secondary",
};

const GROUP_TEXT: Record<PullRequestGroupId, { readonly name: string; readonly why: string }> = {
  needs: { name: "Needs you", why: "Something is wrong, and no thread is working on it" },
  merge: { name: "Ready to merge", why: "Checks pass and nobody has asked for changes" },
  progress: { name: "In progress", why: "A thread, a check or a reviewer has the next step" },
  unknown: { name: "Not synced", why: "T3 hasn’t read their state yet" },
};

const FOCUS_RING =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export function HomePullRequestsPage() {
  const gt = useGT();
  const messages = useMessages();
  const home = useHome();
  const allGroups = home.pullRequestGroups;
  // custom: the page lists only what the filter shows (tkstang/pull-request-filter)
  const show = usePullRequestFilter((state) => state.show);
  const accounts = usePullRequestFilter((state) => state.accounts);
  const moved = usePullRequestFilter((state) => state.moved);
  const sides: PersonalSides = { accounts: new Set(accounts), moved };
  const groups = filterPullRequestGroups(allGroups, show, sides);
  const shown = new Set(groups.flatMap(({ rows }) => rows.map((row) => row.item.key)));
  const organizations = pullRequestOrganizations(home.pullRequests);
  const hiddenIn = (some: ReadonlyArray<PullRequestGroupRows>) =>
    some.flatMap(({ rows }) => rows.map((row) => row.item.key)).filter((key) => !shown.has(key));
  const hidden = new Set(hiddenIn(allGroups));
  const openPullRequest = useOpenHomePullRequest();
  const selected = useHomePullRequestsStore((state) => state.selected);
  const last = useHomePullRequestsStore((state) => state.last);
  const open = useHomePullRequestsStore((state) => state.open);
  const status = useHomePullRequestsStore((state) => state.status);
  const started = useHomePullRequestsStore((state) => state.started);
  const hasGone = useHomePullRequestsStore((state) => state.gone.length > 0);
  const pageRef = useRef<HTMLDivElement>(null);
  // Where J and K go on from once focus has left the rows.
  const lastFocused = useRef<string | null>(null);

  const locked = status === "starting" || status === "unknown";
  const listed = groups.filter((group) => open[group.id]).flatMap((group) => group.rows);
  const selectable = (rows: ReadonlyArray<PullRequestRow>) =>
    rows.filter((row) => !row.working).map((row) => row.item.key);
  const toggle = (key: string, range: boolean) => {
    lastFocused.current = key;
    selectPullRequests(
      (current) =>
        toggleSelected({ selected: current, order: selectable(listed), key, last, range }),
      // Every row keeps its place, also one the filter hides.
      allGroups,
      key,
    );
  };

  // A message or a start whose pull requests left the list stays within reach.
  const boxed = selected.length > 0 || hasGone || locked;
  // Selecting goes on across the filter, so the box names the hidden ones too.
  const chosen = allGroups
    .flatMap((group) => group.rows)
    .filter((row) => selected.includes(row.item.key));

  const focusRow = (key: string | null) => {
    const row =
      key === null
        ? null
        : pageRef.current?.querySelector(`[data-pull-request-row="${CSS.escape(key)}"]`);
    row?.querySelector("a")?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    return row != null;
  };
  /** From the box back to the row the keys were last on. */
  const leaveBox = () => {
    if (focusRow(lastFocused.current)) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const clear = () => {
    leaveBox();
    clearPullRequestSelection();
  };
  const move = (event: KeyboardEvent, step: 1 | -1) => {
    const keys = listed.map((row) => row.item.key);
    const at = keys.indexOf(focusedRowKey(event) ?? lastFocused.current ?? "");
    const next = at < 0 ? 0 : Math.max(0, Math.min(keys.length - 1, at + step));
    focusRow(keys[next] ?? null);
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false;
    if (isEditableFocused(event.target)) return false;
    switch (event.key.toLowerCase()) {
      case "j":
        move(event, 1);
        break;
      case "k":
        move(event, -1);
        break;
      case "x": {
        const key = focusedRowKey(event);
        if (key === null) return false;
        toggle(key, event.shiftKey);
        break;
      }
      case "c": {
        const field = pageRef.current?.querySelector<HTMLTextAreaElement>(
          "[data-pull-request-message]",
        );
        if (!field) return false;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
        break;
      }
      case "escape":
        if (event.target instanceof Element && event.target.closest("[data-pull-request-box]")) {
          leaveBox();
        } else if (boxed && status !== "unknown") {
          clearPullRequestSelection();
        } else {
          return false;
        }
        break;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  });

  const holdRows = useEffectEvent(() => holdPlaces(allGroups));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the page's keys with the dispatcher while it is mounted, and holds the rows of an earlier selection still for as long
  useEffect(() => {
    const unregister = registerCommands({}, { when: homeKeysAllowed, onKeyDown: onKey });
    holdRows();
    return () => {
      unregister();
      releaseHeldPlaces();
    };
  }, []);

  const focusStarted = useEffectEvent(
    (keys: ReadonlyArray<string>, order: ReadonlyArray<string>) => {
      // Anything else in focus is where Thomas went meanwhile.
      if (document.activeElement !== document.body) return;
      const at = order.findIndex((key) => keys.includes(key));
      const nearest = order.toSorted(
        (a, b) => Math.abs(order.indexOf(a) - at) - Math.abs(order.indexOf(b) - at),
      );
      // One that came after the rows were held is missing from their order.
      const inOrder = keys.toSorted((a, b) => order.indexOf(a) - order.indexOf(b));
      // The filter can hide all of those.
      const rows = listed.map((row) => row.item.key);
      [...inOrder, ...nearest, ...rows].some(focusRow);
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the start ends outside React and takes the box, and the focus in it, away; the row it moved to has to be on screen first
  useEffect(() => {
    if (started === null) return;
    focusStarted(started.keys, started.order);
    forgetStarted();
  }, [started]);

  const summary = openPullRequestsSummary({
    openCount: home.pullRequests.length,
    unsyncedCount: home.unsyncedPullRequests,
  });
  const notes = coverageNotes(home.threadCoverage, THREAD_COVERAGE_NOTES);

  return (
    <div
      ref={pageRef}
      className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both"
      data-custom="home-pull-requests"
    >
      <div className="@container/pull-requests mx-auto flex min-h-full max-w-6xl flex-col gap-4 p-4">
        {allGroups.length === 0 ? (
          <HomePanel
            title={gt`Open pull requests`}
            count={0}
            coverage={home.threadCoverage}
            notes={THREAD_COVERAGE_NOTES}
            empty={
              summary.empty === "unconfirmed"
                ? gt`No confirmed open pull requests. Linked pull requests not synced yet, state unknown: ${home.unsyncedPullRequests}`
                : gt`No open pull requests are linked to a thread.`
            }
          >
            {null}
          </HomePanel>
        ) : (
          <>
            <PullRequestFilterBar
              keys={home.pullRequests.map(({ key }) => key)}
              organizations={organizations}
              show={show}
              sides={sides}
              environmentIds={home.liveEnvironmentIds}
              hidden={hidden.size}
              hiddenNeeds={hiddenIn(allGroups.filter(({ id }) => id === "needs")).length}
            />
            {notes.length > 0 ? (
              <div role="status" className="px-3 text-xs text-warning-foreground">
                {notes.map((note) => (
                  <p key={note.kind}>{messages(note.text)}</p>
                ))}
              </div>
            ) : null}
            {groups.length === 0 ? (
              <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
                The filter hides every open pull request: none is in{" "}
                {nameOfShow(show, organizations)}.
              </p>
            ) : null}
            {groups.map((group) => (
              <PullRequestGroup
                key={group.id}
                group={group}
                open={open[group.id]}
                selected={selected}
                locked={locked}
                onSelectAll={(on) =>
                  selectPullRequests(
                    (current) => setSelected(current, selectable(group.rows), on),
                    allGroups,
                    last,
                  )
                }
                onToggle={toggle}
                onFocusRow={(key) => {
                  lastFocused.current = key;
                }}
                onOpenThread={home.openThread}
                onOpenPullRequest={openPullRequest}
              />
            ))}
            {summary.footer ? (
              <p className="px-3 text-xs text-muted-foreground">
                {gt`Linked pull requests not synced yet, state unknown: ${home.unsyncedPullRequests}`}
              </p>
            ) : null}
          </>
        )}
        {boxed ? (
          <PullRequestThreadBox
            rows={chosen}
            hidden={hidden}
            onLeaveOut={(key) =>
              selectPullRequests((current) => setSelected(current, [key], false), allGroups, last)
            }
            onCancel={clear}
            onLeave={leaveBox}
          />
        ) : null}
      </div>
    </div>
  );
}

function focusedRowKey(event: KeyboardEvent): string | null {
  const row = event.target instanceof Element && event.target.closest("[data-pull-request-row]");
  return row ? row.getAttribute("data-pull-request-row") : null;
}

interface RowActions {
  readonly locked: boolean;
  readonly onToggle: (key: string, range: boolean) => void;
  readonly onFocusRow: (key: string) => void;
  readonly onOpenThread: ReturnType<typeof useHome>["openThread"];
  readonly onOpenPullRequest: ReturnType<typeof useOpenHomePullRequest>;
}

function PullRequestGroup({
  group,
  open,
  selected,
  onSelectAll,
  ...actions
}: RowActions & {
  readonly group: PullRequestGroupRows;
  readonly open: boolean;
  readonly selected: ReadonlyArray<string>;
  readonly onSelectAll: (on: boolean) => void;
}) {
  const { name, why } = GROUP_TEXT[group.id];
  const free = group.rows.filter((row) => !row.working);
  const allSelected = free.every((row) => selected.includes(row.item.key));
  const selecting = selected.length > 0;
  return (
    <section
      aria-label={name}
      className="group/section overflow-hidden rounded-lg border bg-card"
      data-pull-request-group={group.id}
    >
      <div className="flex items-center">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            className={cn(
              "flex min-h-9.5 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left",
              FOCUS_RING,
            )}
            onClick={() => togglePullRequestGroup(group.id)}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3.5 shrink-0 text-muted-foreground", !open && "-rotate-90")}
            />
            <span className="text-sm font-medium">{name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{group.rows.length}</span>
            <span className="ml-auto truncate text-xs text-muted-foreground @max-4xl/pull-requests:hidden">
              {why}
            </span>
          </button>
        </h2>
        {/* The space stays when there is nothing to select, so the line beside it never moves. */}
        <span className="flex w-20 shrink-0 justify-end pr-3">
          {open && free.length > 0 ? (
            <button
              type="button"
              disabled={actions.locked}
              aria-label={`${allSelected ? "Clear" : "Select all in"} ${name}`}
              className={cn(
                "cursor-pointer rounded-sm py-1 text-xs text-muted-foreground opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 hover:text-foreground disabled:cursor-default pointer-coarse:opacity-100",
                selecting && "opacity-100",
                FOCUS_RING,
              )}
              onClick={() => onSelectAll(!allSelected)}
            >
              {allSelected ? "Clear" : "Select all"}
            </button>
          ) : null}
        </span>
      </div>
      {open ? (
        <ul className="divide-y border-t">
          {group.rows.map((row) => (
            <PullRequestRowItem
              key={row.item.key}
              row={row}
              selected={selected.includes(row.item.key)}
              selecting={selecting}
              {...actions}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function PullRequestRowItem(
  props: RowActions & {
    readonly row: PullRequestRow;
    readonly selected: boolean;
    readonly selecting: boolean;
  },
) {
  const gt = useGT();
  const messages = useMessages();
  const { row, selecting } = props;
  const { item, thread, shell } = row;
  const selected = props.selected && !row.working;
  // Said instead of a plain disabled box, so the reason can be reached by keyboard too.
  const blocked = row.working
    ? `${thread?.title ?? "A thread"} is already working on it`
    : props.locked
      ? "A thread is starting"
      : null;
  const mark =
    (shell === null
      ? null
      : resolveSidebarThreadStatus(shell, shell.lastVisitedAt ?? undefined, null, gt).topStatus) ??
    // A thread Home just started has no status of its own yet.
    (row.working
      ? resolveThreadStatusPresentation(gt, {
          status: "preparing",
          goal: false,
          woke: false,
          unread: false,
        })
      : null);
  return (
    <li
      data-pull-request-row={item.key}
      onFocus={() => props.onFocusRow(item.key)}
      className={cn(
        "group/row grid min-h-9.5 grid-cols-[1rem_7.25rem_minmax(0,1fr)_auto_11rem] items-center gap-3 px-3 text-sm hover:bg-accent/50 @max-4xl/pull-requests:grid-cols-[1rem_7.25rem_minmax(0,1fr)_auto]",
        selected && "bg-primary/9 hover:bg-primary/12",
        // Room for the box, so a row reached by keyboard never ends up behind it.
        selecting && "scroll-mb-72 [&_:is(a,button)]:scroll-mb-72",
      )}
    >
      <SharedTooltipTrigger
        render={
          <span
            className={cn(
              "flex opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100",
              (selecting || selected) && "opacity-100",
              blocked !== null && !selected && "*:cursor-not-allowed *:opacity-40",
            )}
          />
        }
        label={blocked ?? "Select (X)"}
      >
        <Checkbox
          checked={selected}
          readOnly={blocked !== null}
          aria-disabled={blocked !== null}
          aria-label={`Select ${item.title}${blocked === null ? "" : `. ${blocked}`}`}
          // A Shift-click would otherwise mark the text between the rows.
          onMouseDown={(event) => {
            if (event.shiftKey) event.preventDefault();
          }}
          onClick={(event) => {
            if (blocked === null) props.onToggle(item.key, event.shiftKey);
          }}
        />
      </SharedTooltipTrigger>
      <span className="flex min-w-0">
        <Badge variant={PR_VARIANT[item.attention]} size="sm">
          {messages(PR_LABEL[item.attention])}
        </Badge>
      </span>
      {/* A real link, so middle and modified clicks reach the opener (auxclick) like a PR link. */}
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        dir={textDirection(item.title)}
        className={cn("min-w-0 cursor-pointer truncate rounded-sm hover:underline", FOCUS_RING)}
        onClick={(event) => props.onOpenPullRequest(event, item)}
        onAuxClick={(event) => props.onOpenPullRequest(event, item)}
      >
        {item.isDraft ? (
          <span className="text-muted-foreground">
            {gt({ context: "pull request filter" })`Draft`}
            {" · "}
          </span>
        ) : null}
        {item.title}
      </a>
      <span dir="ltr" className="shrink-0 text-xs text-muted-foreground">
        {pullRequestRef(item)}
      </span>
      {thread === null ? (
        <span className="@max-4xl/pull-requests:hidden" />
      ) : (
        <button
          type="button"
          aria-label={`${thread.hidden ? thread.title : `Open thread ${thread.title}`}${mark ? `, ${mark.label}` : ""}`}
          className={cn(
            "flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-left text-xs text-muted-foreground hover:text-foreground disabled:cursor-default disabled:hover:text-muted-foreground @max-4xl/pull-requests:hidden",
            FOCUS_RING,
          )}
          disabled={thread.hidden}
          onClick={() => props.onOpenThread(thread.environmentId, thread.threadId)}
        >
          <span aria-hidden className={cn("flex w-3.5 shrink-0", mark?.className)}>
            {mark ? <TopStatusIcon icon={mark.icon} /> : null}
          </span>
          <span className="truncate" dir={textDirection(thread.title)}>
            {thread.title}
          </span>
          {row.otherThreads > 0 ? <span className="shrink-0">+{row.otherThreads}</span> : null}
        </button>
      )}
    </li>
  );
}
