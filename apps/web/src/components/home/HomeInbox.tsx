/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox, tkstang/inbox-list): Home's Inbox, a list to work through. What
// could be listed comes from `homeInbox.logic.ts`; `homeInboxPass.ts` holds the list still.
import { useMessages } from "gt-react";
import { type Ref, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { isEditableFocused } from "../../lib/editableFocus";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { openFirstAnswer, type QuestionsHandle } from "../../needsYou/NeedsYouPanel";
import { useOpenQuestions } from "../../needsYou/openQuestions";
import { registerCommands } from "../../shortcuts/dispatcher";
import { environmentThreadStateAtom } from "../../state/threads";
import { HomeInboxBar } from "./HomeInboxBar";
import {
  deriveLiveInbox,
  type InboxRow,
  type LiveInbox,
  matchesInboxFilter,
  needsKind,
  type ThreadInboxRow,
} from "./homeInbox.logic";
import { InboxActions, useRowActions } from "./HomeInboxActions";
import { currentCard, HomeInboxDeck } from "./HomeInboxDeck";
import { HomeInboxEmpty } from "./HomeInboxEmpty";
import { HomeInboxEnd } from "./HomeInboxEnd";
import { HomeInboxList } from "./HomeInboxList";
import {
  enterInbox,
  openRequestedCards,
  filterInbox,
  finishInboxRow,
  showInboxCards,
  stepInbox,
  syncInbox,
  touchInbox,
  useInboxPass,
} from "./homeInboxPass";
import {
  type InboxFilter,
  isFiltering,
  NO_FILTER,
  type PassRow,
  rowAfter,
  rowBeside,
  selectedRow,
  tallyPass,
  viewPass,
} from "./homeInboxPass.logic";
import { HomeInboxPreview } from "./HomeInboxPreview";
import { releaseSettledKeeps, useKeptKeys } from "./homeKept";
import { homeKeysAllowed } from "./homeKeys";
import { coverageNotes, THREAD_COVERAGE_NOTES, useHome } from "./HomePage";
import { useHomeReader, useHomeReaderSettings } from "./homeReader";
import { deriveReaderRows, readerNotes } from "./homeReader.logic";
import { HomeReaderPreview } from "./HomeReaderPreview";
import type { ShownRecap } from "./HomeRecap";
import { recapFor, rowLine } from "./homeRecaps.logic";
import type { RequestCardKeys } from "./RequestCards";
import type { Turn } from "./useCardSwipe";

const formatClock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Switchboard counts as one more machine to hear from, once for each of its two lists. */
const READER_SOURCE = "reader";
const QUESTIONS_SOURCE = "questions";

const isInQuestions = ({ target }: KeyboardEvent) =>
  target instanceof Element && target.closest("[data-needs-you-panel]") !== null;
/** Those of a card. The Inbox's others stay out of the panel, which has buttons of its own. */
const isCardKey = ({ key }: KeyboardEvent) => /^([1-9]|w|ArrowLeft|ArrowRight)$/i.test(key);

export function HomeInboxPage() {
  const home = useHome();
  const pass = useInboxPass();
  const messages = useMessages();
  const reader = useHomeReader();
  const { placement, recaps: recapsShown, configured, hasToken } = useHomeReaderSettings();
  const keptKeys = useKeptKeys();
  const questionsReader = useOpenQuestions((state) => (state.list === null ? null : state.reader));
  const filterRef = useRef<HTMLInputElement>(null);
  const deckRef = useRef<HTMLElement>(null);
  const questionsRef = useRef<QuestionsHandle>(null);
  const previewKeys = useRef<RequestCardKeys | null>(null);
  // Per row, so a selection that moves never carries the open menu to another thread.
  const [snoozeMenuFor, setSnoozeMenuFor] = useState<string | null>(null);

  const live = deriveLiveInbox({
    threads: home.threads,
    waiting: home.waiting,
    apps: deriveReaderRows(reader.answer, {
      placement,
      hidden: reader.hidden,
      unreachable: reader.failure !== null,
    }),
    keptKeys,
    held: pass.rows,
    now: home.now,
  });
  const matchesFilter =
    ({ query, kind }: InboxFilter) =>
    (row: InboxRow) =>
      (kind === null || needsKind(row, kind)) &&
      matchesInboxFilter(
        row,
        row.kind === "app"
          ? (row.reader.session.project ?? null)
          : home.projectTitle(row.environmentId, row.projectId),
        query,
      );
  const matches = matchesFilter(pass);
  const filtering = isFiltering(pass);
  const recaps = recapsShown === "off" ? [] : (reader.answer?.recaps ?? []);
  const recapsOld = reader.failure !== null;
  const nowById = new Map(live.work.map((row) => [row.id, row]));
  const lineOf = (held: InboxRow) => {
    // As T3 has it now: a result can turn out to ask something after it was listed.
    const row = nowById.get(held.id);
    if (row === undefined) return undefined;
    return row.kind === "app" ? null : rowLine(row, recapFor(row, recaps));
  };
  const view = viewPass(pass, live);
  const entry = selectedRow(pass, view);
  const actions = useRowActions(entry, live);
  const shownRecapOf = (row: InboxRow) => {
    const recap = recapFor(row, recaps);
    return recap === undefined
      ? null
      : {
          recap,
          from: recapsOld && reader.answeredAt !== null ? formatClock(reader.answeredAt) : null,
        };
  };
  const next = entry === null ? null : (rowAfter(pass, view, entry.row.id, matches)?.row ?? null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the held list outlives the page and must know what T3 has now, before the page paints
  useLayoutEffect(() => {
    syncInbox({
      live,
      matches: matchesFilter,
      lineOf,
      sources: [
        ...home.liveEnvironmentIds,
        ...(reader.answer === null ? [] : [`${READER_SOURCE}:${reader.reading}`]),
        // Until then a thread with an open question looks like a result.
        ...(questionsReader === null ? [] : [`${QUESTIONS_SOURCE}:${questionsReader}`]),
      ],
      apps: `${placement}:${reader.reading}`,
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mounting the page is what makes a visit; it folds what was finished before
  useLayoutEffect(() => {
    enterInbox();
    openRequestedCards();
  }, []);

  const connected = home.liveEnvironmentIds.join(" ");
  const releaseKeeps = useEffectEvent(() =>
    releaseSettledKeeps(
      home.threads.filter((thread) => home.liveEnvironmentIds.includes(thread.environmentId)),
    ),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a machine coming back is when what it missed can be put right
  useEffect(() => {
    if (connected !== "") releaseKeeps();
  }, [connected]);

  const preloadEnvironment = next?.kind === "thread" ? next.environmentId : null;
  const preloadThread = next?.kind === "thread" ? next.threadId : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds one thread subscription, so the next row opens without a wait
  useEffect(() => {
    if (preloadEnvironment === null || preloadThread === null) return;
    const release = appAtomRegistry.mount(
      environmentThreadStateAtom(preloadEnvironment, preloadThread),
    );
    // After this commit's effects: by then the reader holds the thread itself, if it moved there.
    return () => void setTimeout(release, 0);
  }, [preloadEnvironment, preloadThread]);

  const open = (row: InboxRow | null) => {
    if (row?.kind === "thread") home.openThread(row.environmentId, row.threadId);
  };

  const besideCard = (turn: Turn) =>
    entry === null && !pass.full ? null : rowBeside(pass, view, turn, matches);
  /** Custom (tkstang/home-cards): on to another card. What was picked on this one goes out. */
  const turnCard = (turn: Turn) => {
    const hasEnd = pass.full && turn === 1 && entry !== null;
    if (besideCard(turn) === null && !hasEnd) return;
    questionsRef.current?.leave();
    stepInbox(turn);
  };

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
    const letter = /^[a-z]$/i.test(event.key);
    if (letter && event.shiftKey) return false;
    // A focused control keeps Enter and Space for itself, and so does a row that isn't selected.
    const control =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("button, a, [role='button']")
        : null;
    if (
      control !== null &&
      (event.key === "Enter" || event.key === " ") &&
      (entry === null || control.dataset.inboxRow !== entry.row.id)
    )
      return false;
    // The preview's question takes its digits and Enter first (Thomas, S1).
    if (previewKeys.current?.key(event)) {
      touchInbox();
      event.preventDefault();
      return true;
    }
    const key = letter ? event.key.toLowerCase() : event.key;
    // Held down, only moving repeats: the row under the key changes once it has acted.
    const once = (act: () => void) => {
      if (!event.repeat) act();
    };
    switch (key) {
      case "ArrowDown":
      case "j":
        stepInbox(1);
        break;
      case "ArrowUp":
      case "k":
        stepInbox(-1);
        break;
      case "ArrowRight":
      case "ArrowLeft":
        turnCard(key === "ArrowRight" ? 1 : -1);
        break;
      case "Enter":
        // Meant for an answer whose card is still on its way out.
        if (questionsRef.current?.isSending()) break;
        once(() => open(entry?.row ?? null));
        break;
      case "e":
        if (!actions?.readAction) return false;
        once(actions.toggleRead);
        break;
      case "s":
        if (!actions?.settleKey) return false;
        once(actions.toggleSettle);
        break;
      case "r": {
        const field = currentCard(deckRef.current)?.querySelector<HTMLTextAreaElement>(
          "textarea:enabled",
        );
        if (!field) return false;
        field.focus();
        break;
      }
      // Custom (tkstang/home-needs-you): to the questions its agent left open.
      case "a": {
        const questions = currentCard(deckRef.current)?.querySelector<HTMLElement>(
          "[data-needs-you-panel]",
        );
        if (!questions) return false;
        openFirstAnswer(questions);
        break;
      }
      // Custom (tkstang/home-cards): the first open question in one's own words.
      case "w":
        if (!questionsRef.current?.toOwnWords()) return false;
        break;
      case "z":
        if (actions === null || !actions.canSnoozeNow) return false;
        if (actions.snoozed) once(actions.unsnooze);
        else setSnoozeMenuFor(entry?.row.id ?? null);
        break;
      case "/":
        if (pass.full) flushSync(() => showInboxCards(false));
        filterRef.current?.focus();
        break;
      case "Escape":
        if (pass.full) showInboxCards(false);
        else if (filtering) filterInbox(NO_FILTER);
        else return false;
        break;
      default:
        if (!/^[1-9]$/.test(key) || !questionsRef.current?.toOption(Number(key))) return false;
    }
    event.preventDefault();
    return true;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the Inbox's keys with the dispatcher while the page is mounted
  useEffect(
    () =>
      registerCommands(
        { "thread.settle": onSettleKey, "thread.pin": onPinKey },
        {
          // Also keeps ⇧⌘S and ⇧⌘P out of text fields: a key `onKey` declines goes on to those.
          // The same holds in the panel of open questions, which has buttons of its own.
          when: (event) =>
            homeKeysAllowed(event) &&
            !isEditableFocused(event.target) &&
            (!isInQuestions(event) || isCardKey(event)),
          onKeyDown: onKey,
        },
      ),
    [],
  );

  const notes = coverageNotes(home.threadCoverage, THREAD_COVERAGE_NOTES);
  const switchboardNotes =
    placement === "hidden" && recapsShown === "off"
      ? []
      : readerNotes({
          // What couldn't be read of other apps matters only while their sessions are shown.
          answer: placement === "hidden" ? null : reader.answer,
          failure: reader.failure,
          answeredAt: reader.answeredAt,
          formatTime: formatClock,
        });

  const noticeLines =
    notes.length > 0 || switchboardNotes.length > 0 ? (
      <div role="status" className="border-b px-3 py-1.5 text-xs text-warning-foreground">
        {notes.map((note) => (
          <p key={note.kind}>{messages(note.text)}</p>
        ))}
        {switchboardNotes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    ) : null;
  const tally = pass.full && entry === null ? tallyPass(pass, view, matches) : null;

  const renderCard = ({ row, outcome }: PassRow, isCurrent: boolean) =>
    row.kind === "app" ? (
      <HomeReaderPreview
        row={row.reader}
        nowMs={home.nowMs}
        onHide={() => finishInboxRow(row.id, { label: "Hidden", holds: false, sent: false })}
      />
    ) : (
      <InboxCard
        entry={{ row, outcome }}
        live={live}
        recap={shownRecapOf(row)}
        newer={view.arrivals.find((other) => other.key === row.key) ?? null}
        isCurrent={isCurrent}
        keysRef={isCurrent ? previewKeys : null}
        questionsRef={isCurrent ? questionsRef : null}
        settleFirst={pass.full && row.reason === "finished"}
        snoozeMenuOpen={isCurrent && snoozeMenuFor === row.id}
        onSnoozeMenuOpenChange={(isOpen) => setSnoozeMenuFor(isOpen ? row.id : null)}
        onOpen={() => open(row)}
      />
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-custom="home-inbox">
      <HomeInboxBar pass={pass} view={view} appsGroup={placement === "own"} />
      <div
        className={
          pass.full
            ? "flex min-h-0 flex-1 flex-col"
            : "grid min-h-0 flex-1 max-md:auto-rows-max max-md:overflow-y-auto md:grid-cols-[minmax(18rem,26rem)_minmax(0,1fr)]"
        }
      >
        {pass.full ? (
          noticeLines
        ) : (
          <div className="flex min-h-0 min-w-0 flex-col md:border-r" onWheelCapture={touchInbox}>
            <div className="border-b px-3 py-2">
              <input
                ref={filterRef}
                type="search"
                value={pass.query}
                placeholder="Filter by title or project  /"
                aria-label="Filter the inbox"
                onChange={(event) => filterInbox({ query: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    stepInbox(event.key === "ArrowDown" ? 1 : -1);
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    if (!event.repeat) open(entry?.row ?? null);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    if (filtering) filterInbox(NO_FILTER);
                    else event.currentTarget.blur();
                  }
                }}
                className="w-full rounded-md border bg-background px-2 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            </div>
            {noticeLines}
            <HomeInboxList
              pass={pass}
              view={view}
              matches={matches}
              onOpen={open}
              showLines={recapsShown === "both"}
              recapsOld={recapsOld}
            />
          </div>
        )}
        <HomeInboxDeck
          ref={deckRef}
          full={pass.full}
          previous={besideCard(-1)}
          current={entry}
          next={besideCard(1)}
          renderCard={renderCard}
          onTurn={turnCard}
          end={
            tally !== null &&
            (pass.ended !== null || Object.values(tally).some((count) => count > 0)) ? (
              <HomeInboxEnd tally={tally} arrivals={view.arrivals.length} />
            ) : (
              <HomeInboxEmpty
                view={view}
                live={live}
                coverage={home.threadCoverage}
                apps={
                  !configured || !hasToken
                    ? "ready"
                    : questionsReader === null
                      ? reader.failure === null
                        ? "loading"
                        : "missing"
                      : placement === "hidden"
                        ? "ready"
                        : switchboardNotes.length > 0
                          ? "missing"
                          : reader.answer === null
                            ? "loading"
                            : "ready"
                }
                filtering={filtering}
              />
            )
          }
        />
      </div>
    </div>
  );
}

/** A thread's preview with its own actions, since a card beside the current one is drawn as well. */
function InboxCard(props: {
  readonly entry: PassRow & { readonly row: ThreadInboxRow };
  readonly live: LiveInbox;
  readonly recap: ShownRecap | null;
  readonly newer: InboxRow | null;
  readonly isCurrent: boolean;
  readonly keysRef: Ref<RequestCardKeys | null>;
  readonly questionsRef: Ref<QuestionsHandle>;
  readonly settleFirst: boolean;
  readonly snoozeMenuOpen: boolean;
  readonly onSnoozeMenuOpenChange: (open: boolean) => void;
  readonly onOpen: () => void;
}) {
  const actions = useRowActions(props.entry, props.live);
  return (
    <HomeInboxPreview
      entry={props.entry}
      rowActions={actions}
      recap={props.recap}
      newer={props.newer}
      isCurrent={props.isCurrent}
      keysRef={props.keysRef}
      questionsRef={props.questionsRef}
      actions={
        <InboxActions
          actions={actions}
          environmentId={props.entry.row.environmentId}
          now={props.live.now}
          settleFirst={props.settleFirst}
          snoozeMenuOpen={props.snoozeMenuOpen}
          onSnoozeMenuOpenChange={props.onSnoozeMenuOpenChange}
          onOpen={props.onOpen}
        />
      }
    />
  );
}
