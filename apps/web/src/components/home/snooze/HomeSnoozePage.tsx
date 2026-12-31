/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-snooze)
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import type { SnoozeResult } from "@tscode/shared/mobile-spaces/bulkSnooze";
import { useMessages } from "gt-react";
import { InfoIcon, MoonIcon, Undo2Icon } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { useNowAfter } from "~/hooks/useDeadline";
import { registerCommands } from "~/shortcuts/dispatcher";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { Button } from "../../ui/button";
import { coverageNotes, THREAD_COVERAGE_NOTES, useHome } from "../HomePage";
import { homeKeysAllowed } from "../homeKeys";
import { previewFor, useSnoozeData } from "./useSnoozeData";
import { notifyAfterLeaving, runSnooze } from "./runSnooze";
import { SnoozeTable, type Selection } from "./SnoozeTable";
import { SnoozeUntil, useSnoozeTime } from "./SnoozeUntil";
import {
  columns,
  previewText,
  holdOrder,
  cell,
  canApply,
  toggle,
  visibleRows,
  type Column,
} from "./snoozePage.logic";

export function HomeSnoozePage() {
  const data = useSnoozeData();
  const { threadCoverage, nowMs, openThread } = useHome();
  const messages = useMessages();
  const choice = useSnoozeTime();
  const [only, setOnly] = useState(false);
  const [column, setColumn] = useState<Column>("needs");
  const [folds, setFolds] = useState(new Set<string>());
  const [full, setFull] = useState(new Set<string>());
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SnoozeResult>();
  const [undo, setUndo] = useState<SnoozeResult["undo"]>();
  // Machines and questions still load at first, and those that ask belong on top until he starts.
  const [touched, setTouched] = useState(false);
  const touch = () => setTouched(true);
  const [held, setHeld] = useState(() => holdOrder(data.nodes));
  const order =
    held.source === data.nodes ? held : holdOrder(data.nodes, touched ? held : undefined);
  if (order !== held) setHeld(order);
  const origin = useRef<HTMLTableCellElement | null>(null);
  const previewFocused = useRef(false);
  const undoButton = useRef<HTMLButtonElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const choiceNow = useNowAfter(Date.parse(choice.until));
  function focusOrigin() {
    const td = origin.current;
    if (td?.checkVisibility({ visibilityProperty: true }))
      (td.querySelector<HTMLButtonElement>("button:enabled") ?? td).focus();
    else undoButton.current?.focus();
  }
  function cancel() {
    setSelection(null);
    focusOrigin();
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restore keyboard focus when a live update removes the preview
  useLayoutEffect(() => {
    if (!selection && previewFocused.current && !busy) focusOrigin();
    if (!selection) previewFocused.current = false;
  }, [selection, busy, focusOrigin]);
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!selection || event.isComposing || event.key !== "Escape") return false;
    event.preventDefault();
    cancel();
    return true;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape belongs to this page only while it is mounted
  useEffect(() => registerCommands({}, { when: homeKeysAllowed, onKeyDown: onKey }), []);

  const { following, count, keys, partial, unchecked, coveredGroups } = data;
  const { nodes, extra } = order;
  const spaces = new Map<string, string>();
  for (const node of nodes) if (node.scope?.kind === "space") spaces.set(node.scope.id, node.name);
  const rows = visibleRows(nodes, folds, full, only ? keys : null, { extra, partial, unchecked });
  const row = selection && rows.find((r) => r.node.key === selection.key);
  const quiet = selection && row?.node[selection.column]?.quiet;
  const earlier = selection?.column === "needs" && row?.earlierUntil !== undefined;
  const alternate = !!row && row.node.kind !== "space" && (!!quiet || earlier);
  const current = row && selection && cell(row, selection.column, String).action;
  const valid =
    selection &&
    (selection.action === current ||
      (alternate && (selection.action === "release" || selection.action === "wake")));
  const preview = valid && row ? previewFor(data, row.node, selection.action, choice.until) : null;
  if (selection && !preview) setSelection(null);
  const detail = row && preview && previewText(row, preview, coveredGroups);
  const passed = !!preview?.until && Date.parse(preview.until) <= choiceNow;
  const space = row?.node.kind === "space";
  const when = (ms: number) => {
    const iso = new Date(ms).toISOString();
    return isIndefiniteSnooze(iso)
      ? "Indefinitely"
      : formatUpcomingTimestamp(iso, choice.format, nowMs);
  };
  const notes = coverageNotes(threadCoverage, THREAD_COVERAGE_NOTES);
  const missing =
    threadCoverage.kind === "loading"
      ? "Loading threads…"
      : threadCoverage.kind === "unavailable"
        ? "No machine has sent its threads yet."
        : null;

  function showPreview(next: Selection) {
    flushSync(() => {
      setSelection(next);
      setResult(undefined);
    });
    (applyButton.current?.disabled ? cancelButton : applyButton).current?.focus();
  }
  function select(next: Selection, button: HTMLButtonElement) {
    if (selection?.key === next.key && selection.column === next.column) return cancel();
    origin.current = button.closest("td");
    showPreview(next);
  }
  async function run(change: NonNullable<SnoozeResult["undo"]>, undoing = false) {
    setBusy(true);
    setSelection(null);
    const outcome = await runSnooze(
      change,
      choice.format,
      undoing ? undefined : row?.node,
      undoing ? undefined : (preview ?? undefined),
    );
    if (!undoButton.current) return notifyAfterLeaving(outcome, choice.format);
    flushSync(() => {
      setBusy(false);
      setResult(outcome);
      if (outcome.undo || undoing) setUndo(() => outcome.undo);
    });
    if (outcome.undo) undoButton.current.focus();
    else if (!undoing) focusOrigin();
  }
  function filter(next: boolean) {
    if (next === only) return;
    setSelection(null);
    setOnly(next);
    setFolds(new Set());
    setFull(new Set());
  }
  const offerWake = alternate && (selection?.action === "hold" || selection?.action === "sleep");
  return (
    <section
      aria-label="Snooze"
      onPointerDownCapture={touch}
      onWheelCapture={touch}
      onKeyDownCapture={touch}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.repeat) event.preventDefault();
      }}
      className="@container scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-y-auto"
    >
      <div className="mx-auto max-w-[56rem] p-3 @min-[640px]:p-5">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <MoonIcon className="size-5 text-primary" />
          Snooze
        </h2>
        <p className="text-sm text-muted-foreground">
          Choose a time, then select a row action to preview what will go quiet.
        </p>
        <div className="my-3 flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Show"
            className="flex gap-0.5 rounded-lg border bg-muted/50 p-0.5"
          >
            <Button
              size="compact"
              variant={only ? "ghost-muted" : "outline"}
              aria-pressed={!only}
              onClick={() => filter(false)}
            >
              All
            </Button>
            <Button
              size="compact"
              variant={only ? "outline" : "ghost-muted"}
              aria-pressed={only}
              onClick={() => filter(true)}
            >
              Snoozed · {!missing ? count : "–"}
            </Button>
          </div>
          <div className="ms-auto">
            <SnoozeUntil choice={choice} label={when(Date.parse(choice.until))} />
          </div>
          <div
            role="group"
            aria-label="Snooze column"
            className="flex gap-0.5 rounded-lg border bg-muted/50 p-0.5 @min-[640px]:hidden"
          >
            {(["needs", "threads"] as const).map((c) => (
              <Button
                key={c}
                size="compact"
                variant={c === column ? "outline" : "ghost-muted"}
                aria-pressed={c === column}
                onClick={() => {
                  setSelection(null);
                  setColumn(c);
                }}
              >
                {columns[c]}
              </Button>
            ))}
          </div>
          <Button
            ref={undoButton}
            variant="outline"
            size="compact"
            aria-disabled={!undo || busy}
            tabIndex={undo && !busy ? 0 : -1}
            onClick={() => {
              if (undo && !busy) void run(undo, true);
            }}
          >
            <Undo2Icon />
            Undo
          </Button>
        </div>
        <div role="status" className="mb-2 text-xs text-warning-foreground">
          {following && (
            <p>
              This Mac follows another Mac’s Spaces. Spaces, approvals and other requests can only
              be snoozed there. Agents’ questions and threads can be snoozed here.
            </p>
          )}
          {data.questionsStale && <p>Agents’ questions may be missing or out of date.</p>}
          {missing && <p>{missing}</p>}
          {notes.map((note) => (
            <p key={note.kind}>{messages(note.text)}</p>
          ))}
        </div>
        <div className="flex max-h-[max(20rem,calc(100dvh-14rem))] flex-col overflow-hidden rounded-xl border bg-card">
          <div className="min-h-24 overflow-y-auto">
            {rows.length ? (
              <SnoozeTable
                rows={rows}
                spaces={spaces}
                column={column}
                selected={selection}
                following={following}
                busy={busy}
                when={when}
                openThread={(key) => {
                  const ref = parseScopedThreadKey(key);
                  if (ref) openThread(ref.environmentId, ref.threadId);
                }}
                fold={(key) => {
                  setSelection(null);
                  setFolds(toggle(folds, key));
                }}
                more={(key) => setFull(toggle(full, key))}
                select={select}
              />
            ) : (
              <p className="p-5 text-center text-sm text-muted-foreground">
                {only
                  ? data.questionsStale || missing || notes.length
                    ? "No active snoozes found so far."
                    : "No active snoozes. Choose All to see every Space."
                  : (missing ??
                    (notes.length
                      ? "Nothing here from the machines that answered."
                      : "No Spaces or threads to show."))}
              </p>
            )}
          </div>
          <div
            aria-live="polite"
            onFocusCapture={() => {
              previewFocused.current = true;
            }}
            onBlurCapture={(event) => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                previewFocused.current = false;
            }}
            className="max-h-[min(45dvh,max(12rem,calc(100dvh-21rem)))] shrink-0 overflow-y-auto border-t bg-primary/5 p-3 text-sm wrap-anywhere @min-[640px]:p-4"
          >
            {preview && detail && selection ? (
              <>
                <strong className="text-sm">{detail.title}</strong>
                <p className="my-1 text-muted-foreground">{detail.detail}</p>
                {detail.skips.length > 0 && (
                  <div className="text-muted-foreground">
                    Skipped
                    <ul>
                      {detail.skips.map((skip) => (
                        <li key={skip.key}>{skip.text}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {preview.refusal && <p>{preview.refusal}</p>}
                {passed && <p>Choose a future time.</p>}
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  {offerWake ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        showPreview({
                          ...selection,
                          action: selection.column === "needs" ? "release" : "wake",
                        })
                      }
                    >
                      {earlier ? "Unsnooze the earlier ones" : "Unsnooze " + quiet}
                    </Button>
                  ) : null}
                  <Button ref={cancelButton} size="sm" variant="outline" onClick={cancel}>
                    Cancel
                  </Button>
                  <Button
                    ref={applyButton}
                    size="sm-multiline"
                    disabled={!canApply(preview, space, choiceNow)}
                    onClick={() => {
                      if (!canApply(preview, space)) return;
                      void run(preview.run);
                    }}
                  >
                    {detail.verb}
                    {preview.until && !passed
                      ? isIndefiniteSnooze(preview.until)
                        ? " indefinitely"
                        : " until " + when(Date.parse(preview.until))
                      : ""}
                  </Button>
                </div>
              </>
            ) : busy ? (
              "Saving…"
            ) : result ? (
              <p className={result.incomplete ? "text-warning-foreground" : ""}>
                {result.title} {result.description}
              </p>
            ) : (
              <p className="flex items-center gap-2">
                <InfoIcon className="size-4 shrink-0 text-primary" />
                Quiet a Space to include new requests. Use a group to set aside only what’s waiting
                now.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
