/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/bulk-send): the `$` skill list of a plain message field, shared by the message
// to several threads and Home's box for pull requests (tkstang/home-pull-requests).
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { detectComposerTrigger, replaceTextRange } from "@t3tools/shared/composerTrigger";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useId, useState } from "react";

import { cn } from "~/lib/utils";
import { searchProviderSkills } from "~/providerSkillSearch";

const MAX_SKILLS = 50;

export interface SkillRow {
  readonly skill: ServerProviderSkill;
  /** Said at the end of the row, such as how many threads have it. */
  readonly note: string | null;
}

export const searchSkills = (skills: ReadonlyArray<ServerProviderSkill>, query: string) =>
  searchProviderSkills(skills, query, MAX_SKILLS).slice(0, MAX_SKILLS);

export function useSkillCompletion(input: {
  readonly text: string;
  readonly disabled: boolean;
  readonly find: (query: string) => ReadonlyArray<SkillRow>;
  readonly onPick: (skillName: string, text: string) => void;
  readonly field: () => HTMLTextAreaElement | null | undefined;
  /** Whether Enter stays with the open list when it has nothing to pick, instead of sending. */
  readonly holdsEnter?: boolean;
}) {
  const { text } = input;
  const listId = useId();
  const [caret, setCaret] = useState(text.length);
  const [highlighted, setHighlighted] = useState(0);
  // Escape puts the skill list away until the next `$`.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  const detected = input.disabled ? null : detectComposerTrigger(text, caret);
  const trigger =
    detected?.kind === "skill" &&
    text[detected.rangeStart] === "$" &&
    detected.rangeStart !== dismissedAt
      ? detected
      : null;
  const rows = trigger ? input.find(trigger.query) : [];
  const active = rows[Math.min(highlighted, rows.length - 1)];
  const optionId = (row: SkillRow) => `${listId}-${row.skill.name}`;

  const focus = (at?: number) => {
    const field = input.field();
    field?.focus();
    if (at !== undefined) field?.setSelectionRange(at, at);
  };
  /** Puts the caret at `at` in text that was just written for the field. */
  const moveTo = (at: number) => {
    setCaret(at);
    setHighlighted(0);
    setDismissedAt(null);
    // The field holds the new text only after this render.
    queueMicrotask(() => focus(at));
  };
  const pick = (row: SkillRow) => {
    if (!trigger) return;
    const { skill } = row;
    const next = replaceTextRange(text, trigger.rangeStart, trigger.rangeEnd, `$${skill.name} `);
    input.onPick(skill.name, next.text);
    setCaret(next.cursor);
    queueMicrotask(() => focus(next.cursor));
  };

  return {
    open: trigger !== null,
    focus,
    moveTo,
    /** Call from the field's onChange, with the text it now holds. */
    onEdit: (field: HTMLTextAreaElement) => {
      setCaret(field.selectionStart);
      setHighlighted(0);
      if (dismissedAt !== null && field.value[dismissedAt] !== "$") setDismissedAt(null);
    },
    /** Whether the open list took the key. */
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (trigger && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setDismissedAt(trigger.rangeStart);
        return true;
      }
      if (!active) {
        const held =
          input.holdsEnter === true && trigger !== null && event.key === "Enter" && !event.shiftKey;
        if (held) event.preventDefault();
        return held;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setHighlighted((rows.indexOf(active) + step + rows.length) % rows.length);
        return true;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
        event.preventDefault();
        pick(active);
        return true;
      }
      return false;
    },
    fieldProps: {
      role: "combobox",
      "aria-expanded": trigger !== null,
      "aria-controls": trigger ? listId : undefined,
      "aria-activedescendant": active ? optionId(active) : undefined,
      "aria-autocomplete": "list",
      onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) =>
        setCaret(event.currentTarget.selectionStart),
    } as const,
    /** The list, hidden while closed. `scans` says which skill scans still run. */
    list: (scans: ReactNode) => (
      <div hidden={trigger === null} className="rounded-lg border p-1">
        <div id={listId} role="listbox" aria-label="Skills" className="max-h-56 overflow-y-auto">
          {rows.map((row) => (
            <SkillOption
              key={row.skill.name}
              id={optionId(row)}
              row={row}
              active={row === active}
              onPick={() => pick(row)}
            />
          ))}
        </div>
        {/* One line: the first scan still running speaks for all of them. */}
        <p
          role="status"
          className="px-2 py-1.5 text-xs text-muted-foreground empty:hidden *:not-first:hidden"
        >
          {scans}
          {rows.length === 0 ? <span>No skill matches</span> : null}
        </p>
      </div>
    ),
  };
}

function SkillOption(props: {
  readonly id: string;
  readonly row: SkillRow;
  readonly active: boolean;
  readonly onPick: () => void;
}) {
  const { active } = props;
  const { skill, note } = props.row;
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
      {note ? <span className="shrink-0 text-muted-foreground">{note}</span> : null}
    </div>
  );
}
