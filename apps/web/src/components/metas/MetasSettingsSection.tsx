/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/metas-panels)
import { useState } from "react";
import { SettingsSection } from "../settings/settingsLayout";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { readerAddress, saveSettings, useReader, validToken } from "./reader";

export function MetasSettingsSection() {
  const settings = useReader();
  return (
    <SettingsSection
      id="home-metas"
      title="Metas"
      description="Show a thread’s Meta in thread details. The reader token can read all Metas and their files. It stays on this device."
    >
      <ReaderForm key={settings.generation} {...settings} />
    </SettingsSection>
  );
}

function ReaderForm({
  address,
  hasToken,
  refused,
}: {
  address: string;
  hasToken: boolean;
  refused: boolean;
}) {
  const [draft, setDraft] = useState(address);
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState("");
  const valid = !draft.trim() || !!readerAddress(draft);
  const changed = draft !== address;
  const save = (endpoint: string, token?: string) => {
    if (!saveSettings(endpoint, token)) setError("Could not save the settings on this device.");
  };
  return (
    <div className="flex flex-col gap-2 p-3 text-sm">
      <label htmlFor="metas-address">Reader address</label>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(draft);
        }}
      >
        <Input
          id="metas-address"
          type="url"
          spellCheck={false}
          value={draft}
          aria-invalid={!valid}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button variant="outline" size="sm" type="submit" disabled={!valid || !changed}>
          Save
        </Button>
      </form>
      {!valid ? (
        <p role="alert">Use HTTPS or a loopback HTTP address.</p>
      ) : changed && hasToken ? (
        <p>Changing the address removes the saved token.</p>
      ) : null}
      {refused && <p role="alert">Metas refused the reader token. Replace or remove it.</p>}
      {hasToken && !replacing ? (
        <div className="flex items-center gap-2">
          <span className="flex-1 text-muted-foreground">Reader token saved</span>
          <Button size="sm" variant="outline" disabled={changed} onClick={() => setReplacing(true)}>
            Replace
          </Button>
          <Button size="sm" variant="ghost" onClick={() => save(address, "")}>
            Remove
          </Button>
        </div>
      ) : address && !changed ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.querySelector("input")!;
            const token = input.value.trim();
            input.value = "";
            if (!validToken(token)) {
              setError("Use a read-only token starting with metas_reader_.");
              return;
            }
            save(address, token);
          }}
        >
          <Input
            type="password"
            autoComplete="off"
            aria-label="Metas reader token"
            placeholder="Paste the reader token"
            spellCheck={false}
          />
          <Button size="sm" variant="outline" type="submit">
            Save
          </Button>
          {replacing && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => {
                setReplacing(false);
                setError("");
              }}
            >
              Cancel
            </Button>
          )}
        </form>
      ) : null}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
