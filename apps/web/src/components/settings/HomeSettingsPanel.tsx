/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-reader): Settings › Custom T3 › Home. Everything here stays in this
// browser's storage. See fork/features/home-reader.md.
import { useAtomValue } from "@effect/atom-react";
import { type KeyboardEvent, useState } from "react";

import {
  effectiveShortcutsForCommand,
  formatShortcutLabel,
  shortcutConflictKey,
} from "../../keybindings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { PLACEMENT_LABEL } from "../home/HomeOptionsMenu";
import { useHomeReaderSettings, writeHomeReaderSettings } from "../home/homeReader";
import { type ReaderPlacement, readerUrl } from "../home/homeReader.logic";
import {
  DEFAULT_HOME_SHORTCUT,
  parseHomeShortcut,
  readOpenHomeOnStart,
  setHomeShortcut,
  useHomeShortcut,
  writeOpenHomeOnStart,
} from "../home/homePreferences";
import { Button } from "../ui/button";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Switch } from "../ui/switch";
import { commandLabel, keybindingFromKeyboardEvent } from "./KeybindingsSettings.logic";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

const inputStyle =
  "h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring";

const PLACEMENT_DETAIL: Record<ReaderPlacement, string> = {
  mixed: "In Needs you and Ready for you, after T3's own threads.",
  own: "In their own group, Other apps, after Ready for you.",
  hidden: "Not listed or counted.",
};

export function HomeSettingsPanel() {
  return (
    <SettingsPageContainer>
      <SwitchboardSection />
      <PlacementSection />
      <ShortcutSection />
      <OpenOnStartSection />
    </SettingsPageContainer>
  );
}

function SwitchboardSection() {
  const settings = useHomeReaderSettings();
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [replacing, setReplacing] = useState(false);
  const draftEndpoint = endpoint ?? settings.endpoint;
  const endpointValid = draftEndpoint.trim() === "" || readerUrl(draftEndpoint) !== undefined;
  const saveEndpoint = () => {
    if (endpoint === null || !endpointValid) return;
    writeHomeReaderSettings({ endpoint: draftEndpoint.trim() });
    setEndpoint(null);
  };
  const saveToken = () => {
    if (token.trim() === "") return;
    writeHomeReaderSettings({ token: token.trim() });
    setToken("");
    setReplacing(false);
  };
  return (
    <SettingsSection
      id="home-reader-endpoint"
      title="Switchboard"
      description="Home's Inbox lists the Orca and super.engineering sessions waiting on you from this Switchboard, read every 15 seconds while Home is open. Without an endpoint, Home lists T3 threads only."
    >
      <div className="flex flex-col gap-1.5 p-3 text-sm">
        <label htmlFor="home-reader-endpoint-url">Endpoint URL</label>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveEndpoint();
          }}
        >
          <input
            id="home-reader-endpoint-url"
            className={inputStyle}
            placeholder="https://owner.example.ts.net"
            spellCheck={false}
            value={draftEndpoint}
            aria-invalid={!endpointValid}
            aria-describedby={endpointValid ? undefined : "home-reader-endpoint-error"}
            onChange={(event) => setEndpoint(event.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            type="submit"
            disabled={endpoint === null || !endpointValid}
          >
            Save
          </Button>
        </form>
        {endpointValid ? null : (
          <p id="home-reader-endpoint-error" className="text-destructive text-xs">
            Use an http or https URL.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5 border-t p-3 text-sm">
        {settings.hasToken && !replacing ? (
          <span>Reader token</span>
        ) : (
          <label htmlFor="home-reader-token">Reader token</label>
        )}
        {settings.hasToken && !replacing ? (
          <div className="flex items-center gap-2">
            <span className="flex-1 text-muted-foreground">A token is saved. It isn't shown.</span>
            <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>
              Replace
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => writeHomeReaderSettings({ token: "" })}
            >
              Remove
            </Button>
          </div>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              saveToken();
            }}
          >
            <input
              id="home-reader-token"
              type="password"
              autoComplete="off"
              autoFocus={replacing}
              className={inputStyle}
              placeholder="Paste the reader token"
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
            <Button size="sm" variant="outline" type="submit" disabled={token.trim() === ""}>
              Save
            </Button>
            {replacing ? (
              <Button size="sm" variant="ghost" type="button" onClick={() => setReplacing(false)}>
                Cancel
              </Button>
            ) : null}
          </form>
        )}
      </div>
    </SettingsSection>
  );
}

function PlacementSection() {
  const { placement } = useHomeReaderSettings();
  return (
    <SettingsSection
      id="home-reader-placement"
      title="Orca and super.engineering"
      description="Where their sessions list in Home's Inbox. Home's options button has the same choice."
    >
      <RadioGroup
        value={placement}
        onValueChange={(value) => writeHomeReaderSettings({ placement: value as ReaderPlacement })}
      >
        {(Object.keys(PLACEMENT_LABEL) as ReaderPlacement[]).map((value, index) => (
          <label
            key={value}
            className={`flex cursor-pointer items-start gap-3 p-3 text-sm ${index > 0 ? "border-t" : ""}`}
          >
            <Radio value={value} className="mt-0.5" />
            <span className="flex flex-col">
              <span>{PLACEMENT_LABEL[value]}</span>
              <span className="text-muted-foreground text-xs">{PLACEMENT_DETAIL[value]}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </SettingsSection>
  );
}

const VOICE_CONFLICT_KEY = shortcutConflictKey(parseHomeShortcut("mod+shift+space")!);

function ShortcutSection() {
  const keys = useHomeShortcut((state) => state.keys);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [rejected, setRejected] = useState(false);
  const shortcut = parseHomeShortcut(keys);
  const chosen = keys !== DEFAULT_HOME_SHORTCUT;
  const conflictKey = shortcut ? shortcutConflictKey(shortcut) : null;
  const shared = [
    ...new Set(
      keybindings
        .filter(
          (binding) =>
            shortcutConflictKey(binding.shortcut) === conflictKey &&
            // Read with nothing focused: Home leaves a terminal's or preview's own keys alone.
            effectiveShortcutsForCommand(keybindings, binding.command).some(
              (effective) => shortcutConflictKey(effective) === conflictKey,
            ),
        )
        .map((binding) => commandLabel(binding.command)),
    ),
    // custom: voice's start keys are no T3 keybinding (tkstang/voice)
    ...(conflictKey === VOICE_CONFLICT_KEY ? ["Voice mode"] : []),
  ].join(", ");

  const capture = (event: KeyboardEvent<HTMLInputElement>) => {
    // Tab and Escape keep their jobs: leave the field, close Settings.
    if (event.key === "Tab" || event.key === "Escape") return;
    event.preventDefault();
    const next = keybindingFromKeyboardEvent(event.nativeEvent, navigator.platform, {
      layoutCharacter: true,
    });
    if (next === null) return;
    const usable = parseHomeShortcut(next) !== null;
    setRejected(!usable);
    if (usable) setHomeShortcut(next);
  };

  return (
    <SettingsSection id="home-shortcut" title="Keyboard shortcut">
      <div className="flex flex-wrap items-center gap-3 p-3 text-sm">
        <label htmlFor="home-shortcut-keys" className="flex min-w-0 flex-1 flex-col">
          <span>Go to Home</span>
          <span className="text-muted-foreground text-xs" role="status">
            {rejected
              ? "Use ⌘ or Ctrl with another key, or a function key. Copy, paste and undo keys are taken."
              : shared
                ? chosen
                  ? `Replaces ${shared} on these keys.`
                  : `${shared} uses these keys, so they don't open Home.`
                : "Click the field, then press the keys. On this device."}
          </span>
        </label>
        <input
          id="home-shortcut-keys"
          data-keybinding-capture=""
          readOnly
          className={`${inputStyle} max-w-36 text-center`}
          value={shortcut ? formatShortcutLabel(shortcut) : ""}
          onKeyDown={capture}
          onBlur={() => setRejected(false)}
        />
        {chosen ? (
          <Button size="sm" variant="ghost" onClick={() => setHomeShortcut(DEFAULT_HOME_SHORTCUT)}>
            Reset
          </Button>
        ) : null}
      </div>
    </SettingsSection>
  );
}

function OpenOnStartSection() {
  const [openOnStart, setOpenOnStart] = useState(readOpenHomeOnStart);
  return (
    <SettingsSection id="home-open-on-start" title="Open on start">
      <label className="flex cursor-pointer items-center gap-3 p-3 text-sm">
        <span className="flex flex-1 flex-col">
          <span>Open Home when T3 starts</span>
          <span className="text-muted-foreground text-xs">
            Instead of a new draft, on this device.
          </span>
        </span>
        <Switch
          checked={openOnStart}
          onCheckedChange={(checked) => {
            writeOpenHomeOnStart(checked);
            setOpenOnStart(checked);
          }}
        />
      </label>
    </SettingsSection>
  );
}
