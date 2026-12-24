/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom: one of the fork's own shortcuts, kept on this device. T3's Keybindings page can't hold
// them, since the server checks its commands against a list.
import { useAtomValue } from "@effect/atom-react";
import { type KeyboardEvent, useState } from "react";

import {
  effectiveShortcutsForCommand,
  formatShortcutLabel,
  shortcutConflictKey,
} from "../../keybindings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { parseHomeShortcut } from "../home/homePreferences";
import { Button } from "../ui/button";
import { commandLabel, keybindingFromKeyboardEvent } from "./KeybindingsSettings.logic";

const conflictKeyOf = (keys: string) => {
  const shortcut = parseHomeShortcut(keys);
  return shortcut ? shortcutConflictKey(shortcut) : null;
};
// Voice's start keys are no T3 keybinding (tkstang/voice).
const VOICE = { label: "Voice mode", keys: "mod+shift+space" };

export function CustomShortcutRow(props: {
  readonly id: string;
  readonly label: string;
  /** What the keys do, as in "so they don't open Home". */
  readonly does: string;
  readonly keys: string;
  readonly defaultKeys: string;
  readonly onChange: (keys: string) => void;
  /** The fork's other shortcuts, which T3 doesn't know. */
  readonly others: ReadonlyArray<{ readonly label: string; readonly keys: string }>;
}) {
  const { id, keys, defaultKeys, onChange } = props;
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [rejected, setRejected] = useState<"unusable" | "taken" | null>(null);
  const shortcut = parseHomeShortcut(keys);
  const chosen = keys !== defaultKeys;
  const conflictKey = conflictKeyOf(keys);
  const shared = [
    ...new Set(
      keybindings
        .filter(
          (binding) =>
            shortcutConflictKey(binding.shortcut) === conflictKey &&
            // Read with nothing focused: these leave a terminal's or preview's own keys alone.
            effectiveShortcutsForCommand(keybindings, binding.command).some(
              (effective) => shortcutConflictKey(effective) === conflictKey,
            ),
        )
        .map((binding) => commandLabel(binding.command)),
    ),
    ...(conflictKey === conflictKeyOf(VOICE.keys) ? [VOICE.label] : []),
  ].join(", ");

  const choose = (next: string) => {
    const nextKey = conflictKeyOf(next);
    const taken = props.others.some((other) => conflictKeyOf(other.keys) === nextKey);
    setRejected(nextKey === null ? "unusable" : taken ? "taken" : null);
    if (nextKey !== null && !taken) onChange(next);
  };
  const capture = (event: KeyboardEvent<HTMLInputElement>) => {
    // Tab and Escape keep their jobs: leave the field, close Settings.
    if (event.key === "Tab" || event.key === "Escape") return;
    event.preventDefault();
    const next = keybindingFromKeyboardEvent(event.nativeEvent, navigator.platform, {
      layoutCharacter: true,
    });
    if (next !== null) choose(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-3 p-3 text-sm">
      <label htmlFor={id} className="flex min-w-0 flex-1 flex-col">
        <span>{props.label}</span>
        <span className="text-muted-foreground text-xs" role="status">
          {rejected === "unusable"
            ? "Use ⌘ or Ctrl with another key, or a function key. Copy, paste and undo keys are taken."
            : rejected === "taken"
              ? "Another shortcut here uses those keys."
              : shared
                ? chosen
                  ? `Replaces ${shared} on these keys.`
                  : `${shared} uses these keys, so they don't ${props.does}.`
                : "Click the field, then press the keys. On this device."}
        </span>
      </label>
      <input
        id={id}
        data-keybinding-capture=""
        readOnly
        className="h-8 min-w-0 max-w-36 flex-1 rounded-md border border-input bg-background px-2.5 text-center text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        value={shortcut ? formatShortcutLabel(shortcut) : ""}
        onKeyDown={capture}
        onBlur={() => setRejected(null)}
      />
      {chosen ? (
        <Button size="sm" variant="ghost" onClick={() => choose(defaultKeys)}>
          Reset
        </Button>
      ) : null}
    </div>
  );
}
