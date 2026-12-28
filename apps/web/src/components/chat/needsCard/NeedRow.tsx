/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/needs-card): one thing a thread needs, with its answers. It knows nothing of the
// message it comes from, so other places can show it too.
import type { ThreadNeed } from "@t3tools/client-runtime/state/models";
import { needName } from "@tscode/shared/mobile-spaces/replyNeeds.logic";
import { PencilIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";

import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { TopStatusIcon } from "../../sidebar/SidebarThreadRow";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";

export interface NeedRowChoice {
  readonly id: string;
  /** Such as "A · Local, in stock" or "Done". */
  readonly label: string;
  /** What follows from it. */
  readonly detail?: string | null;
}

/** Side by side with the words, longer buttons would leave those no room. */
const MAX_BESIDE = 24;

export function NeedRow(props: {
  readonly need: Pick<ThreadNeed, "kinds" | "time" | "noRush">;
  /** Such as D1. */
  readonly label: string | null;
  readonly words: ReactNode;
  /** Goes to where it is explained. The words are the link then, or the label when they hold links. */
  readonly onExplain: (() => void) | null;
  readonly wordsHoldLinks: boolean;
  readonly choices: ReadonlyArray<NeedRowChoice>;
  readonly picked: string | null;
  readonly onPick: (id: string) => void;
  /** What else its thread says about answering, such as "or what to change". */
  readonly note: string | null;
  /** More about it, between the words and the answers. */
  readonly details?: ReactNode;
  /** Beside its words, such as a button that closes it. */
  readonly aside?: ReactNode;
  /** Null where it takes no words. `value` is null until the user wants to type. */
  readonly typing: {
    readonly value: string | null;
    readonly onChange: (value: string | null) => void;
    /** Enter in the field. */
    readonly onDone: () => void;
  } | null;
  /** It can't be answered here any more: the choices show as text. */
  readonly quiet: boolean;
  /** It can't be answered, but keeps its size. */
  readonly disabled: boolean;
}) {
  const { need, label, words, onExplain, choices, picked, typing, quiet } = props;
  const name = needName(need);
  const typed = typing?.value ?? null;
  const pencilRef = useRef<HTMLButtonElement>(null);
  /** Until the field has the focus. One that opens without a click here, as in another pane, takes none. */
  const isClicked = useRef(false);
  const toggleTyping = () => {
    isClicked.current = typed === null;
    typing?.onChange(typed === null ? "" : null);
  };
  const width = choices.map((choice) => choice.label).join("") + (typing ? "Pen" : "");
  const hasMore =
    props.aside !== undefined ||
    props.details !== undefined ||
    choices.some((choice) => choice.detail);
  const beside = width.length <= MAX_BESIDE && !hasMore;
  const linked =
    "cursor-pointer text-start underline decoration-dotted underline-offset-4 outline-none hover:decoration-solid focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring rounded-sm";
  const explainLabel = `Show where ${label ?? "this"} is explained`;
  const labelLinks = onExplain !== null && props.wordsHoldLinks;
  return (
    <div
      role="listitem"
      data-need-row={label ?? ""}
      className={cn(
        "grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1.5 px-3 py-1.5",
        beside && "@md:grid-cols-[1rem_minmax(0,1fr)_auto]",
        props.aside !== undefined && "grid-cols-[1rem_minmax(0,1fr)_auto]",
      )}
    >
      <span
        role="img"
        aria-label={name}
        className={cn(
          "flex h-5.5 items-center",
          need.noRush ? "text-muted-foreground" : NEEDS_INPUT_INDIGO.text,
        )}
      >
        <TopStatusIcon icon={need.kinds[0]!} className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="wrap-anywhere">
          {label === null ? null : labelLinks ? (
            <button
              type="button"
              aria-label={explainLabel}
              onClick={onExplain}
              className={cn("me-2 font-semibold tabular-nums", linked)}
            >
              {label}
            </button>
          ) : (
            <span className="me-2 font-semibold tabular-nums">{label}</span>
          )}
          {onExplain !== null && !labelLinks ? (
            <button type="button" onClick={onExplain} className={cn("inline", linked)}>
              {words}
            </button>
          ) : (
            words
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {name}
          {need.time === null ? null : ` · ${need.time}`}
          {props.note === null ? null : ` · ${props.note}`}
        </div>
      </div>
      {props.aside}
      {props.details === undefined ? null : (
        <div className="col-start-2 -col-end-1 min-w-0">{props.details}</div>
      )}
      {quiet ? (
        // "Done" says nothing once it can't be clicked.
        choices.length > 1 ? (
          <div className="col-start-2 text-xs text-muted-foreground">
            {choices.map((choice) => choice.label).join("  /  ")}
          </div>
        ) : null
      ) : choices.length > 0 || typing ? (
        <div
          role="group"
          aria-label={`Answers${label === null ? "" : ` for ${label}`}`}
          className={cn(
            "col-start-2 flex flex-wrap gap-1.5",
            hasMore && "-col-end-1",
            beside && "@md:col-start-3 @md:row-start-1 @md:justify-end",
          )}
        >
          {choices.map((choice) => (
            <Button
              key={choice.id}
              size="xs-multiline"
              variant={picked === choice.id ? "default" : "outline"}
              aria-pressed={picked === choice.id}
              disabled={props.disabled}
              onClick={() => props.onPick(choice.id)}
            >
              <span className="min-w-0 text-start wrap-anywhere">
                {choice.label}
                {choice.detail ? (
                  <span className="block font-normal opacity-75">{choice.detail}</span>
                ) : null}
              </span>
            </Button>
          ))}
          {!typing ? null : choices.length === 0 ? (
            // Alone, a pencil would be easy to miss.
            <Button
              ref={pencilRef}
              size="xs-multiline"
              variant={typed === null ? "outline" : "default"}
              aria-pressed={typed !== null}
              disabled={props.disabled}
              onClick={toggleTyping}
            >
              <PencilIcon />
              Write in
            </Button>
          ) : (
            <SharedTooltipTrigger
              label="Write in"
              render={
                <Button
                  ref={pencilRef}
                  size="icon-xs"
                  variant={typed === null ? "ghost-muted" : "default"}
                  aria-label="Write in"
                  aria-pressed={typed !== null}
                  disabled={props.disabled}
                  onClick={toggleTyping}
                />
              }
            >
              <PencilIcon />
            </SharedTooltipTrigger>
          )}
        </div>
      ) : null}
      {!quiet && typing && typed !== null ? (
        <div className={cn("col-start-2 @md:col-end-[-1]", hasMore && "-col-end-1")}>
          <Input
            ref={(field: HTMLInputElement | null) => {
              if (!field || !isClicked.current) return;
              isClicked.current = false;
              field.focus();
            }}
            readOnly={props.disabled}
            size="sm"
            aria-label={`Your answer${label === null ? "" : ` to ${label}`}`}
            placeholder={choices.length === 0 ? "Your answer" : "In your own words"}
            value={typed}
            onChange={(event) => typing.onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || props.disabled) return;
              if (event.key === "Enter") {
                event.preventDefault();
                typing.onDone();
              } else if (event.key === "Escape") {
                event.stopPropagation();
                pencilRef.current?.focus();
                typing.onChange(null);
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
