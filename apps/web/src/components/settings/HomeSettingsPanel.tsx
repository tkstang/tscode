/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-reader): Settings › Custom T3 › Home. Everything here stays in this
// browser's storage. See fork/features/home-reader.md.
import { useState } from "react";

import {
  DEFAULT_NEW_BESIDE_SHORTCUT,
  setNewBesideShortcut,
  useNewBesideShortcut,
} from "../../splitPanes/NewBesideShortcut";
import { PLACEMENT_LABEL, RECAPS_LABEL } from "../home/HomeOptionsMenu";
import { useHomeReaderSettings, writeHomeReaderSettings } from "../home/homeReader";
import { type ReaderPlacement, readerUrl } from "../home/homeReader.logic";
import type { RecapPlacement } from "../home/homeRecaps.logic";
import {
  DEFAULT_HOME_SHORTCUT,
  readOpenHomeOnStart,
  setHomeShortcut,
  useHomeShortcut,
  writeOpenHomeOnStart,
} from "../home/homePreferences";
import { Button } from "../ui/button";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Switch } from "../ui/switch";
import { CustomShortcutRow } from "./CustomShortcutRow";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

const inputStyle =
  "h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring";

const PLACEMENT_DETAIL: Record<ReaderPlacement, string> = {
  mixed: "In Needs you and Ready for you, after T3's own threads.",
  own: "In their own group, Other apps, after Ready for you.",
  hidden: "Not listed or counted.",
};

const RECAPS_DETAIL: Record<RecapPlacement, string> = {
  both: "Results say what was done, and blocked threads what they need, under their title.",
  preview: "Rows show no text.",
  off: "Neither rows nor the preview.",
};

export function HomeSettingsPanel() {
  return (
    <SettingsPageContainer>
      <SwitchboardSection />
      <PlacementSection />
      <RecapsSection />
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
      description="Home's Inbox lists the Orca and super.engineering sessions waiting on you from this Switchboard, read every 15 seconds while Home is open. Questions agents leave open there show above the message box of their thread. Without an endpoint, Home lists T3 threads only."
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

/** Custom (tkstang/home-recaps) */
function RecapsSection() {
  const { recaps } = useHomeReaderSettings();
  return (
    <SettingsSection
      id="home-recaps"
      title="Recaps"
      description="Short summaries Switchboard writes of T3 threads, and the words a blocked thread uses for what it needs. Home's options button has the same choice."
    >
      <RadioGroup
        value={recaps}
        onValueChange={(value) => writeHomeReaderSettings({ recaps: value as RecapPlacement })}
      >
        {(Object.keys(RECAPS_LABEL) as RecapPlacement[]).map((value, index) => (
          <label
            key={value}
            className={`flex cursor-pointer items-start gap-3 p-3 text-sm ${index > 0 ? "border-t" : ""}`}
          >
            <Radio value={value} className="mt-0.5" />
            <span className="flex flex-col">
              <span>{RECAPS_LABEL[value]}</span>
              <span className="text-muted-foreground text-xs">{RECAPS_DETAIL[value]}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </SettingsSection>
  );
}

function ShortcutSection() {
  const homeKeys = useHomeShortcut((state) => state.keys);
  const besideKeys = useNewBesideShortcut((state) => state.keys);
  return (
    <SettingsSection id="home-shortcut" title="Keyboard shortcuts">
      <CustomShortcutRow
        id="home-shortcut-keys"
        label="Go to Home"
        does="open Home"
        keys={homeKeys}
        defaultKeys={DEFAULT_HOME_SHORTCUT}
        onChange={setHomeShortcut}
        others={[{ label: "New thread beside this one", keys: besideKeys }]}
      />
      {/* custom: tkstang/new-beside */}
      <CustomShortcutRow
        id="new-beside-shortcut-keys"
        label="New thread beside this one"
        does="open a new thread"
        keys={besideKeys}
        defaultKeys={DEFAULT_NEW_BESIDE_SHORTCUT}
        onChange={setNewBesideShortcut}
        others={[{ label: "Go to Home", keys: homeKeys }]}
      />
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
