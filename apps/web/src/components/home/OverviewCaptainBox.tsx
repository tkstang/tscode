/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/overview-send): ask the Overview thread a follow-up without leaving Home.
// See fork/features/overview-send.md.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ArrowUpIcon, ListPlusIcon, Undo2Icon } from "lucide-react";
import { useRef, useState } from "react";

import { useQuietThreadShells } from "../../state/entities";
import { ComposerSurface } from "../chat/ComposerSurface";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  editOverviewCaptainDraft,
  pickOverviewCaptainTarget,
  sendOverviewCaptainDraft,
  useOverviewCaptainDraft,
} from "./overviewCaptainDraft";
import { sendToThread } from "./overviewSend";
import { threadsMentioned } from "./overviewSend.logic";
import type { OverviewSendTarget } from "./OverviewSendBox";

/**
 * The thread composer's card, floating over the report, without the chat's own controls. It
 * messages the captain unless Thomas picks one of the threads the report links to.
 */
export function OverviewCaptainBox(props: {
  readonly captain: OverviewSendTarget;
  readonly report: string;
}) {
  const { captain, report } = props;
  const { text, states, picked } = useOverviewCaptainDraft(captain.ref);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const shells = useQuietThreadShells();
  const captainKey = scopedThreadKey(captain.ref);

  const shellOf = (ref: ScopedThreadRef) =>
    shells.find((shell) => shell.environmentId === ref.environmentId && shell.id === ref.threadId);
  const withTitle = ({ ref, title }: OverviewSendTarget): OverviewSendTarget => ({
    ref,
    title: shellOf(ref)?.title ?? title,
  });
  const target = picked ? withTitle(picked) : captain;
  const key = scopedThreadKey(target.ref);
  const state = states[key] ?? "idle";
  const latestRun = shellOf(target.ref)?.latestRun;
  const running = latestRun != null && latestRun.completedAt === null;

  const mentioned = threadsMentioned(
    report,
    captain.ref.environmentId,
    shells.map((shell) => scopeThreadRef(shell.environmentId, shell.id)),
  )
    .map(({ ref, label }) => withTitle({ ref, title: label || "Untitled thread" }))
    .filter((option) => scopedThreadKey(option.ref) !== captainKey);
  const options = [
    captain,
    ...(picked && !mentioned.some((option) => scopedThreadKey(option.ref) === key) ? [target] : []),
    ...mentioned,
  ];

  const pick = (next: string | null) => {
    const option = options.find((candidate) => scopedThreadKey(candidate.ref) === next);
    if (!option || next === key) return;
    pickOverviewCaptainTarget(captain.ref, next === captainKey ? null : option);
    setSentTo(null);
  };

  const send = async (via: "enter" | "button") => {
    if (text.trim() === "") return;
    setSentTo(null);
    const outcome = await sendOverviewCaptainDraft(captain.ref, via, sendToThread);
    if (outcome === "sent") setSentTo(target.title);
  };

  const problem =
    state === "failed"
      ? "Couldn’t send. Try again."
      : state === "unknown"
        ? "T3 didn’t confirm it. Check the thread before sending again."
        : null;
  const sendLabel =
    state === "sending"
      ? "Submitting message"
      : state === "unknown"
        ? "Send again"
        : running
          ? "Queue message"
          : "Submit message";

  return (
    <div
      className="pointer-events-none sticky bottom-0 z-10 mt-auto -mb-4"
      data-custom="overview-captain-box"
    >
      <ComposerSurface.Shell className="pointer-events-auto max-w-none">
        <ComposerSurface.Host>
          <form
            className="relative z-10"
            onSubmit={(event) => {
              event.preventDefault();
              void send("button");
            }}
          >
            <textarea
              ref={textareaRef}
              value={text}
              readOnly={state === "sending"}
              className="field-sizing-content block max-h-52 min-h-[calc(2lh+1.5rem)] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 sm:pt-4 font-(family-name:--font-composer,var(--font-sans)) text-(length:--font-size-prompt,var(--text-sm)) leading-relaxed text-foreground outline-none wrap-anywhere placeholder:text-placeholder max-sm:pointer-coarse:text-(length:--font-size-prompt-touch)"
              aria-label={`Message to ${target.title}`}
              placeholder={`Ask ${target.title}…`}
              onChange={(event) => {
                editOverviewCaptainDraft(captain.ref, event.target.value);
                setSentTo(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send("enter");
                }
              }}
            />
            <p role="alert" className="px-4 pb-2 text-xs text-destructive empty:hidden">
              {problem}
            </p>
            <div className="flex items-center gap-2 px-2 pb-2">
              {options.length > 1 ? (
                <Select value={key} onValueChange={pick} disabled={state === "sending"}>
                  <SelectTrigger
                    aria-label="Send to"
                    className="w-auto min-w-0 max-w-72"
                    size="xs"
                    variant="ghost"
                  >
                    <SelectValue>{target.title}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup side="top" alignItemWithTrigger={false} finalFocus={textareaRef}>
                    {options.map((option) => (
                      <SelectItem
                        key={scopedThreadKey(option.ref)}
                        value={scopedThreadKey(option.ref)}
                        label={option.title}
                      >
                        {option.title}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              ) : null}
              {picked ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="min-w-0 shrink"
                  disabled={state === "sending"}
                  onClick={() => {
                    pick(captainKey);
                    textareaRef.current?.focus();
                  }}
                >
                  <Undo2Icon aria-hidden />
                  <span className="truncate">Back to {captain.title}</span>
                </Button>
              ) : null}
              <span
                role="status"
                className="min-w-0 flex-1 truncate ps-2 text-xs text-muted-foreground"
              >
                {sentTo === null ? null : `✓ Sent to ${sentTo}`}
              </span>
              <Tooltip>
                <TooltipTrigger render={<span className="inline-flex" />}>
                  <button
                    type="submit"
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-message-action text-message-action-foreground shadow-xs transition-all duration-150 enabled:cursor-pointer enabled:shadow-message-action/24 enabled:inset-shadow-control-highlight hover:scale-105 hover:bg-message-action-hover active:shadow-none active:inset-shadow-control-pressed disabled:pointer-events-none disabled:bg-foreground/12 disabled:text-muted-foreground disabled:shadow-none sm:size-8"
                    disabled={state === "sending" || text.trim() === ""}
                    aria-label={sendLabel}
                    onPointerDown={(event) => event.preventDefault()}
                  >
                    {state === "sending" ? (
                      <Spinner size="sm" aria-hidden />
                    ) : running ? (
                      <ListPlusIcon aria-hidden className="size-4" />
                    ) : (
                      <ArrowUpIcon aria-hidden className="size-4" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipPopup>{sendLabel}</TooltipPopup>
              </Tooltip>
            </div>
          </form>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
      {/* The chat composer's bottom inset. */}
      <div
        aria-hidden
        className="h-[calc(env(safe-area-inset-bottom)+1rem)] bg-background sm:h-[calc(env(safe-area-inset-bottom)+1.25rem)]"
      />
    </div>
  );
}
