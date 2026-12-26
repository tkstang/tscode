/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/bulk-send): the mini composer that sends one message to several threads. See
// fork/features/bulk-send.md.
import { useAtomValue } from "@effect/atom-react";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { XIcon } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { clearSidebarSelection } from "~/groupSelectionStore";
import { cn } from "~/lib/utils";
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
import { useNowMinute } from "~/hooks/useNowMinute";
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
import { searchSkills, type SkillRow, useSkillCompletion } from "./skillCompletion";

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

async function send(receiving: ReadonlyArray<BulkSendTarget>) {
  const sending = sendBulkMessage(new Set(receiving.map((target) => target.key)));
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

  const named = namedSkills({ text, pickedSkills }, opened);
  const targets = opened.filter((target) => threadKeys.includes(target.key));
  const due = new Set(dueThreadKeys(message));
  const now = `${useNowMinute()}:00Z`;
  const chips = targets.map((target) => {
    const result = results[target.key];
    // Edited before a retry: this thread keeps the text it was sent.
    const changed =
      (result === "sent" || result === "queued") &&
      !message.earlier[target.key]?.has(text.trim()) &&
      sentTexts[target.key] !== text.trim();
    const skipped = due.has(target.key)
      ? skipReason({ ...target, named, source: message.source, now })
      : null;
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

  const completion = useSkillCompletion({
    text,
    disabled: sending,
    find: (query) => findSkills(receiving, query),
    onPick: pickBulkSkill,
    field: () => panelRef.current?.querySelector("textarea"),
  });
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || completion.onKeyDown(event)) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) void send(receiving);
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
                            completion.focus();
                          }
                    }
                  />
                ))}
            </ul>
            <Notes receiving={receiving} chips={chips} />
            {/* Scans run while a skill can be named, also with the list closed. */}
            {text.includes("$")
              ? completion.list(
                  scansOf(opened).map((scan) => (
                    <SkillScan
                      key={`${scan.environmentId}:${scan.instanceId}:${scan.gitCwd}`}
                      {...scan}
                    />
                  )),
                )
              : null}
            <Textarea
              autoFocus
              rows={3}
              value={text}
              readOnly={sending}
              {...completion.fieldProps}
              aria-label="Message"
              placeholder="Message, or $ for skills"
              onFocus={(event) => {
                if (event.currentTarget.selectionStart === 0) {
                  event.currentTarget.setSelectionRange(text.length, text.length);
                }
              }}
              onChange={(event) => {
                editBulkSend(event.target.value);
                completion.onEdit(event.target);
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
                completion.focus();
              }}
            >
              New message
            </Button>
          ) : null}
          <Button
            disabled={sending || receiving.length === 0 || text.trim() === ""}
            onClick={() => void send(receiving)}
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

export function TargetChip(props: {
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

/** Skills any receiving thread has, best match first, with how many threads have one that some lack. */
function findSkills(receiving: ReadonlyArray<BulkSendTarget>, query: string): SkillRow[] {
  const lists = receiving.map((target) => target.skills);
  return searchSkills(
    lists.flatMap((skills) => skills ?? []),
    query,
  ).map((skill) => {
    const lacking = lists.filter(
      (skills) => skills !== null && !skills.some((candidate) => candidate.name === skill.name),
    ).length;
    return {
      skill,
      note:
        lacking > 0
          ? `${receiving.length - lacking} of ${countOf(receiving.length, "thread")}`
          : null,
    };
  });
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
