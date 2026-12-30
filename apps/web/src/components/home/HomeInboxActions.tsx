/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox, tkstang/inbox-list): what can be done to the Inbox's selected row,
// shared by its buttons and its keys.
import { Fragment } from "react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { canSnooze, effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { hasUnseenHomeResult } from "./homePage.logic";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  CircleCheckIcon,
  CircleIcon,
  ClockIcon,
  PinIcon,
  PinOffIcon,
  SquareArrowOutUpRightIcon,
  Undo2Icon,
} from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { useThreadActions } from "../../hooks/useThreadActions";
import { readThreadQuestions } from "../../needsYou/openQuestions";
import { replyAskActions, useReplyAsksStore } from "../../replyAsks/replyAsksStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { environmentThreadStateAtom } from "../../state/threads";
import { threadTriagePermitted } from "../../state/use-orchestration-command";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { customSnoozeNeedsSeparator, isLastCustomSnooze } from "../lastCustomSnooze";
import { pickSnoozePreset, resolveSnoozePresets } from "../Sidebar.snooze";
import { resolveReadToggle } from "../sidebar/calm/rowRead";
import { useSuperpins } from "../sidebar/superpin/superpinStore";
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
  type InboxReason,
  isNewerRunRefusal,
  type LiveInbox,
  runToSettle,
} from "./homeInbox.logic";
import { finishInboxRow, leaveInboxRow, reopenInboxRow } from "./homeInboxPass";
import { isSuperseded, type PassRow } from "./homeInboxPass.logic";
import { keepThread, markKeptUnread, releaseKept } from "./homeKept";

/** S alone settles these. A question or approval would still wait on a settled thread. */
const SETTLES: ReadonlySet<InboxReason> = new Set([
  "blocked",
  "failed",
  "interrupted",
  "limited",
  "finished",
]);

/**
 * Whether the thread still has the run and request the page last drew. Keys and buttons ask right
 * before they act, so none of them reaches something newer than what was on screen.
 */
function isAsDrawn(drawn: EnvironmentThreadShell): boolean {
  const now = readThreadShell(scopeThreadRef(drawn.environmentId, drawn.id));
  return (
    now !== null &&
    now.latestRun?.runId === drawn.latestRun?.runId &&
    now.source.pendingRuntimeRequest?.id === drawn.source.pendingRuntimeRequest?.id
  );
}

export type RowActions = NonNullable<ReturnType<typeof useRowActions>>;

/** Null for a row of another app, and for a thread that is gone. */
export function useRowActions(entry: PassRow | null, live: LiveInbox) {
  const messages = useMessages();
  const {
    settleThread,
    unsettleThread,
    pinThread,
    confirmAndUnpinThread,
    snoozeThread,
    unsnoozeThread,
  } = useThreadActions();
  const row = entry?.row.kind === "thread" ? entry.row : null;
  const canOperate = useEnvironmentScope(row?.environmentId ?? null, AuthOrchestrationOperateScope);
  const superpinned = useSuperpins(
    ({ keys }) =>
      row !== null &&
      keys.includes(scopedThreadKey(scopeThreadRef(row.environmentId, row.threadId))),
  );
  const blockedShown = useReplyAsksStore((state) => state.shown);
  const shell = row === null ? undefined : live.threads.get(row.key);
  if (entry === null || row === null || shell === undefined) return null;
  const ref = scopeThreadRef(row.environmentId, row.threadId);
  const { now } = live;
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
  const isOpen = entry.outcome === null;
  // Newer work on the thread has its own row. This one can only be read, or opened.
  const superseded = isSuperseded(row, live);
  const settled = shell.settledOverride === "settled";
  const pinned = shell.pinnedAt != null || superpinned;
  const snoozed = effectiveSnoozed(shell, { now });
  const canSettle = !superseded && threadTriagePermitted(row.environmentId);
  const unread = hasUnseenHomeResult(shell);
  const blockedItem = superseded || !blockedShown ? null : replyAskActions(shell).item;
  const readAction =
    !canOperate || superseded || settled || snoozed
      ? null
      : isOpen && row.reason === "finished"
        ? "keep"
        : (row.group === "kept" || !isOpen) &&
            !unread &&
            shell.replyAsks !== true &&
            resolveReadToggle(shell, null) === "unread"
          ? "unread"
          : null;
  const asDrawn = () => !superseded && isAsDrawn(shell);
  const settles =
    settled || (row.reason === null ? row.group === "kept" : SETTLES.has(row.reason) && isOpen);
  return {
    superseded,
    asDrawn,
    settled,
    pinned,
    snoozed,
    canSettle,
    /** Whether S does what the Settle button does. */
    settleKey: canSettle && settles,
    canPin: canOperate && !superseded,
    canReply: canOperate,
    canSnoozeNow: canSettle && (snoozed || canSnooze(shell, { now })),
    readAction,
    toggleRead: () => {
      if (readAction === null || !asDrawn()) return;
      if (readAction === "unread") {
        void markKeptUnread(shell);
        return;
      }
      finishInboxRow(row.id, { label: "Kept", holds: true, sent: false });
      const reopen = () => reopenInboxRow(row.id);
      void keepThread(shell, reopen).then((kept) => {
        if (!kept) reopen();
      });
    },
    /** The label of the way out of a wrong guess, or back from it. */
    blockedLabel: blockedItem?.label ?? null,
    toggleBlocked: () => {
      if (blockedItem === null || !asDrawn()) return;
      replyAskActions(shell).handle(blockedItem.id);
      // An unread result stays on the list as one.
      if (blockedItem.id === "reply-ask-dismiss" && !unread)
        finishInboxRow(row.id, { label: "Not blocked on you", holds: false, sent: false });
    },
    toggleSettle: () => {
      if (!canSettle || !asDrawn()) return;
      if (settled) {
        void unsettleThread(ref).then(report("Couldn’t reopen the thread"));
        return;
      }
      const loaded = AsyncResult.getOrElse(
        appAtomRegistry.get(environmentThreadStateAtom(row.environmentId, row.threadId)),
        () => null,
      );
      const expectedLatestRunId = runToSettle(
        loaded && Option.getOrNull(loaded.data),
        row.runId,
        row.reason,
      );
      const leave = () => {
        if (isOpen && (row.reason === null || settles)) leaveInboxRow(row.id);
      };
      // Custom (tkstang/home-needs-you): settling asks first then, and the answer can be no.
      const isAsked = readThreadQuestions(row.key).length > 0;
      if (!isAsked) leave();
      let keepAgain = async () => {};
      void settleThread(ref, { expectedLatestRunId, onUndone: () => keepAgain() }).then(
        (result) => {
          if (result._tag === "Success") {
            keepAgain = releaseKept(ref);
            if (isAsked) leave();
          } else if (isNewerRunRefusal(squashAtomCommandFailure(result)))
            toastManager.add(
              stackedThreadToast({
                type: "error",
                title: `“${row.title}” has newer work`,
                description: "It wasn’t settled. Its row is still open.",
              }),
            );
          else report("Couldn’t settle the thread")(result);
        },
      );
    },
    togglePin: () => {
      if (!asDrawn()) return;
      void (pinned ? confirmAndUnpinThread(ref) : pinThread(ref)).then(
        report(pinned ? "Couldn’t unpin the thread" : "Couldn’t pin the thread"),
      );
    },
    snooze: (until: string) => {
      if (!asDrawn()) return;
      if (isOpen) leaveInboxRow(row.id);
      void snoozeThread(ref, until).then(report("Couldn’t snooze the thread"));
    },
    unsnooze: () => {
      if (!asDrawn()) return;
      void unsnoozeThread(ref).then(report("Couldn’t wake the thread"));
    },
  };
}

export function InboxActions(props: {
  readonly actions: RowActions | null;
  readonly environmentId: EnvironmentId;
  readonly now: string;
  readonly snoozeMenuOpen: boolean;
  readonly onSnoozeMenuOpenChange: (open: boolean) => void;
  readonly onOpen: () => void;
  /** Custom (tkstang/home-cards): on the card of a finished thread, that is the main step. */
  readonly settleFirst: boolean;
}) {
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { actions } = props;
  const presets = props.snoozeMenuOpen
    ? resolveSnoozePresets(new Date(props.now), timestampFormat, props.environmentId, messages)
    : [];
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-custom="home-inbox-actions">
      <Button
        variant={props.settleFirst ? "outline" : "default"}
        size="compact"
        onClick={props.onOpen}
      >
        <SquareArrowOutUpRightIcon />
        Open
        <MenuShortcut>⏎</MenuShortcut>
      </Button>
      {actions === null ? null : (
        <>
          {actions.readAction === null ? null : (
            <Button variant="outline" size="compact" onClick={actions.toggleRead}>
              <CircleIcon />
              {actions.readAction === "keep" ? "Keep" : "Mark unread"}
              <MenuShortcut>E</MenuShortcut>
            </Button>
          )}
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
                  <Fragment key={preset.id}>
                    {/* custom: Last sits with Custom… (tkstang/snooze-last) */}
                    {isLastCustomSnooze(preset) ? <MenuSeparator /> : null}
                    <MenuItem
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
                  </Fragment>
                ))}
                {customSnoozeNeedsSeparator(presets) ? <MenuSeparator /> : null}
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
            variant={props.settleFirst ? "default" : "outline"}
            size="compact"
            disabled={!actions.canSettle}
            onClick={actions.toggleSettle}
          >
            {actions.settled ? <Undo2Icon /> : <CircleCheckIcon />}
            {actions.settled ? "Reopen" : "Settle"}
            <MenuShortcut>{actions.settleKey ? "S" : "⇧⌘S"}</MenuShortcut>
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
          {actions.blockedLabel === null ? null : (
            <Button variant="outline" size="compact" onClick={actions.toggleBlocked}>
              {actions.blockedLabel}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
