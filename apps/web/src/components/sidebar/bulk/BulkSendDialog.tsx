/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/bulk-send): the mini composer that sends one message to several threads. See
// fork/features/bulk-send.md.
import { useAtomValue } from "@effect/atom-react";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { detectComposerTrigger, replaceTextRange } from "@t3tools/shared/composerTrigger";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { XIcon } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { cn } from "~/lib/utils";
import { searchProviderSkills } from "~/providerSkillSearch";
import { textDirection } from "~/textDirection";
import { useProviderWorkspaceSnapshotRefresh } from "../../chat/useProviderWorkspaceSnapshotRefresh";
import { DialogWindow } from "../../DialogWindow";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Textarea } from "../../ui/textarea";
import { toastManager } from "../../ui/toast";
import { countOf, sendNotice, type SendResult, skipReason } from "./bulkSend.logic";
import {
  closeBulkSend,
  currentResults,
  dueThreadKeys,
  editBulkSend,
  leaveOutOfBulkSend,
  pickBulkSkill,
  reopenBulkSend,
  startBulkSendOver,
  useBulkSendStore,
} from "./bulkSendStore";
import {
  type BulkSendTarget,
  bulkSendTargetsAtom,
  namedSkills,
  sendBulkMessage,
} from "./bulkSendTargets";

const MAX_SKILLS = 50;

const RESULT_LABEL: Record<SendResult, string> = {
  sending: "sending…",
  sent: "sent",
  queued: "queued",
  failed: "failed",
  unknown: "not confirmed",
  skipped: "skipped",
};

export function BulkSendDialogHost() {
  const openId = useBulkSendStore((state) => state.openId);
  if (openId === null) return null;
  return (
    <DialogWindow key={openId} onWindowClosed={closeBulkSend}>
      <BulkSendDialog />
    </DialogWindow>
  );
}

async function send() {
  const sending = sendBulkMessage();
  if (useBulkSendStore.getState().sending) clearSidebarSelection();
  const results = await sending;
  // The dialog, still open, says what is left to do.
  if (results === null || useBulkSendStore.getState().openId !== null) return;
  const failed = results.includes("failed");
  const id = toastManager.add({
    type: failed ? "error" : results.includes("unknown") ? "warning" : "success",
    title: sendNotice(results),
    ...(failed
      ? {
          actionProps: {
            children: "Open",
            onClick: () => {
              reopenBulkSend();
              toastManager.close(id);
            },
          },
        }
      : {}),
  });
}

function BulkSendDialog() {
  const message = useBulkSendStore();
  const { openedWith, threadKeys, text, pickedSkills, sending, sentTexts } = message;
  const results = currentResults(message);
  const [targetsAtom] = useState(() => bulkSendTargetsAtom(openedWith));
  const opened = useAtomValue(targetsAtom);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [caret, setCaret] = useState(text.length);
  const [highlighted, setHighlighted] = useState(0);
  // Escape puts the skill list away until the next `$`.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  const named = namedSkills({ text, pickedSkills }, opened);
  const targets = opened.filter((target) => threadKeys.includes(target.key));
  const due = new Set(dueThreadKeys(message));
  const chips = targets.map((target) => {
    const result = results[target.key];
    // Edited before a retry: this thread keeps the text it was sent.
    const changed =
      (result === "sent" || result === "queued") &&
      !message.earlier[target.key]?.has(text.trim()) &&
      sentTexts[target.key] !== text.trim();
    const skipped = due.has(target.key) ? skipReason({ ...target, named }) : null;
    return {
      target,
      result,
      receives: due.has(target.key) && skipped === null,
      note: skipped ?? (result ? (changed ? "got the earlier text" : RESULT_LABEL[result]) : null),
    };
  });
  const receiving = chips.filter((chip) => chip.receives).map((chip) => chip.target);
  const retrying = receiving.some((target) => results[target.key] === "failed");
  const hasResults = Object.keys(results).length > 0;

  const trigger = sending ? null : detectComposerTrigger(text, caret);
  const skillTrigger =
    trigger?.kind === "skill" &&
    text[trigger.rangeStart] === "$" &&
    trigger.rangeStart !== dismissedAt
      ? trigger
      : null;
  const skillRows = skillTrigger ? findSkills(receiving, skillTrigger.query) : [];
  const active = skillRows[Math.min(highlighted, skillRows.length - 1)];

  const focusText = (at?: number) => {
    const field = panelRef.current?.querySelector("textarea");
    field?.focus();
    if (at !== undefined) field?.setSelectionRange(at, at);
  };
  const pick = (skill: ServerProviderSkill) => {
    if (!skillTrigger) return;
    const next = replaceTextRange(
      text,
      skillTrigger.rangeStart,
      skillTrigger.rangeEnd,
      `$${skill.name} `,
    );
    pickBulkSkill(skill.name, next.text);
    setCaret(next.cursor);
    // The field holds the new text only after this render.
    queueMicrotask(() => focusText(next.cursor));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (skillTrigger && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDismissedAt(skillTrigger.rangeStart);
      return;
    }
    if (active) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setHighlighted((skillRows.indexOf(active) + step + skillRows.length) % skillRows.length);
        return;
      }
      if ((event.key === "Enter" && !event.shiftKey) || (event.key === "Tab" && !event.shiftKey)) {
        event.preventDefault();
        pick(active.skill);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) void send();
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeBulkSend();
      }}
    >
      <DialogPopup className="sm:max-w-lg" data-custom="bulk-send">
        <DialogHeader>
          <DialogTitle>
            {sending
              ? "Sending…"
              : receiving.length > 0
                ? `Sending to ${countOf(receiving.length, "thread")}`
                : hasResults
                  ? sendNotice(chips.flatMap((chip) => chip.result ?? []))
                  : "No threads to send to"}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div ref={panelRef} className="flex flex-col gap-3">
            <ul aria-label="Threads" className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {chips
                .toSorted((a, b) => Number(b.receives) - Number(a.receives))
                .map(({ target, result, receives, note }) => (
                  <TargetChip
                    key={target.key}
                    title={target.thread?.title ?? "Unknown thread"}
                    note={note}
                    failed={result === "failed"}
                    receives={receives}
                    onLeaveOut={
                      sending || !due.has(target.key)
                        ? null
                        : () => {
                            leaveOutOfBulkSend(target.key);
                            focusText();
                          }
                    }
                  />
                ))}
            </ul>
            <Notes receiving={receiving} chips={chips} />
            {text.includes("$") ? (
              // Scans run while a skill can be named, also with the list closed.
              <div hidden={skillTrigger === null} className="rounded-lg border p-1">
                <div
                  id={listId}
                  role="listbox"
                  aria-label="Skills"
                  className="max-h-56 overflow-y-auto"
                >
                  {skillRows.map((row) => (
                    <SkillOption
                      key={row.skill.name}
                      id={`${listId}-${row.skill.name}`}
                      skill={row.skill}
                      coverage={
                        row.lacking > 0
                          ? `${receiving.length - row.lacking} of ${countOf(receiving.length, "thread")}`
                          : null
                      }
                      active={row === active}
                      onPick={() => pick(row.skill)}
                    />
                  ))}
                </div>
                {/* One line: the first scan still running speaks for all of them. */}
                <p
                  role="status"
                  className="px-2 py-1.5 text-xs text-muted-foreground empty:hidden *:not-first:hidden"
                >
                  {scansOf(opened).map((scan) => (
                    <SkillScan
                      key={`${scan.environmentId}:${scan.instanceId}:${scan.gitCwd}`}
                      {...scan}
                    />
                  ))}
                  {skillRows.length === 0 ? <span>No skill matches</span> : null}
                </p>
              </div>
            ) : null}
            <Textarea
              autoFocus
              rows={3}
              value={text}
              readOnly={sending}
              role="combobox"
              aria-label="Message"
              aria-expanded={skillTrigger !== null}
              aria-controls={skillTrigger ? listId : undefined}
              aria-activedescendant={active ? `${listId}-${active.skill.name}` : undefined}
              aria-autocomplete="list"
              placeholder="Message, or $ for skills"
              onFocus={(event) => {
                if (event.currentTarget.selectionStart === 0) {
                  event.currentTarget.setSelectionRange(text.length, text.length);
                }
              }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
              onChange={(event) => {
                editBulkSend(event.target.value);
                setCaret(event.target.selectionStart);
                setHighlighted(0);
                if (dismissedAt !== null && event.target.value[dismissedAt] !== "$") {
                  setDismissedAt(null);
                }
              }}
              onKeyDown={onKeyDown}
            />
          </div>
        </DialogPanel>
        <DialogFooter>
          <span className="me-auto self-center text-xs text-muted-foreground">
            Each thread keeps its own model
          </span>
          {hasResults && !sending ? (
            <Button
              variant="outline"
              onClick={() => {
                startBulkSendOver();
                focusText();
              }}
            >
              New message
            </Button>
          ) : null}
          <Button
            disabled={sending || receiving.length === 0 || text.trim() === ""}
            onClick={() => void send()}
          >
            {sending ? "Sending…" : retrying ? `Retry ${receiving.length}` : "Send"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function Notes(props: {
  readonly receiving: ReadonlyArray<BulkSendTarget>;
  readonly chips: ReadonlyArray<{
    readonly result: SendResult | undefined;
    readonly note: string | null;
  }>;
}) {
  const { receiving, chips } = props;
  const working = receiving.filter(({ thread }) => thread && isThreadWorking(thread)).length;
  const settled = receiving.filter(({ thread }) => thread?.settledOverride === "settled").length;
  const failed = chips.filter((chip) => chip.result === "failed").length;
  const unconfirmed = chips.filter((chip) => chip.result === "unknown").length;
  const notes = [
    failed > 0
      ? `${countOf(failed, "thread")} didn't get it. Retry sends to ${failed === 1 ? "that one" : "those"} only.`
      : "",
    unconfirmed > 0
      ? `T3 didn't confirm ${countOf(unconfirmed, "thread")}. Check there first; it won't be sent again.`
      : "",
    chips.some((chip) => chip.note === "waiting on your input")
      ? "Bulk send can't message threads that are waiting on your input."
      : "",
    working > 0
      ? `${working} ${working === 1 ? "is" : "are"} still working. The message is queued there.`
      : "",
    settled > 0
      ? `${settled} ${settled === 1 ? "is" : "are"} settled. The message reopens ${settled === 1 ? "it" : "them"}.`
      : "",
  ].filter(Boolean);
  if (notes.length === 0) return null;
  return (
    <div role="status" className="text-xs text-muted-foreground">
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  );
}

function TargetChip(props: {
  readonly title: string;
  readonly note: string | null;
  readonly failed: boolean;
  readonly receives: boolean;
  readonly onLeaveOut: (() => void) | null;
}) {
  const { title, note, receives } = props;
  return (
    <li
      className={cn(
        "flex min-h-6.5 max-w-full items-center gap-1.5 rounded-md ps-2 text-xs",
        receives ? "bg-accent" : "border border-dashed text-muted-foreground",
        props.onLeaveOut ? "pe-1" : "pe-2",
      )}
    >
      <span
        className={cn("min-w-0 truncate", receives ? "max-w-72" : "max-w-44")}
        dir={textDirection(title)}
      >
        {title}
      </span>
      {note ? (
        <span className={cn("shrink-0", props.failed && "text-destructive-foreground")}>
          {note}
        </span>
      ) : null}
      {props.onLeaveOut ? (
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={`Leave out ${title}`}
          onClick={props.onLeaveOut}
        >
          <XIcon />
        </Button>
      ) : null}
    </li>
  );
}

function SkillOption(props: {
  readonly id: string;
  readonly skill: ServerProviderSkill;
  readonly coverage: string | null;
  readonly active: boolean;
  readonly onPick: () => void;
}) {
  const { skill, active } = props;
  return (
    <div
      ref={(row) => {
        if (active) row?.scrollIntoView({ block: "nearest" });
      }}
      id={props.id}
      role="option"
      aria-selected={active}
      // The message field keeps the focus.
      onPointerDown={(event) => event.preventDefault()}
      onClick={props.onPick}
      className={cn(
        "flex min-h-8 cursor-pointer items-center gap-2.5 rounded-sm px-2 text-xs hover:bg-accent",
        active && "bg-accent",
      )}
    >
      <span className="shrink-0 text-sm font-medium">{formatProviderSkillDisplayName(skill)}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground" dir="auto">
        {skill.shortDescription ?? skill.description}
      </span>
      {props.coverage ? (
        <span className="shrink-0 text-muted-foreground">{props.coverage}</span>
      ) : null}
    </div>
  );
}

/** Skills any receiving thread has, best match first, with how many threads are known to lack each. */
function findSkills(receiving: ReadonlyArray<BulkSendTarget>, query: string) {
  const lists = receiving.map((target) => target.skills);
  const found = searchProviderSkills(
    lists.flatMap((skills) => skills ?? []),
    query,
    MAX_SKILLS,
  ).slice(0, MAX_SKILLS);
  return found.map((skill) => ({
    skill,
    lacking: lists.filter(
      (skills) => skills !== null && !skills.some((candidate) => candidate.name === skill.name),
    ).length,
  }));
}

function scansOf(targets: ReadonlyArray<BulkSendTarget>) {
  const scans = targets.flatMap((target) => target.scan ?? []);
  return [
    ...new Map(
      scans.map((scan) => [`${scan.environmentId}:${scan.instanceId}:${scan.gitCwd}`, scan]),
    ).values(),
  ];
}

/** Keeps one folder's skill list fresh, as that thread's own composer would. */
function SkillScan(props: NonNullable<BulkSendTarget["scan"]>) {
  const { scanning } = useProviderWorkspaceSnapshotRefresh(props);
  return scanning ? <span>Loading skills…</span> : null;
}
