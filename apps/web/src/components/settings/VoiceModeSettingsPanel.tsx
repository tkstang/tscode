/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/voice): Settings → TS Code → Voice mode. See fork/features/voice.md.
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { sessionKeyUrl } from "@tscode/shared/voice-mode/keyEndpoint.logic";
import {
  DEFAULT_VOICE_SKILLS,
  useVoiceModeSettings,
  writeVoiceModeSettings,
} from "../voiceMode/voiceModeSettings";
import { clearVoiceMeasures, useVoiceMeasures } from "../voiceMode/voiceModeMeasures";
import { voiceMode } from "../voiceMode/voiceModeController";
import { VOICE_MODE_SHORTCUT_LABEL } from "../voiceMode/voiceModeShortcut.logic";
import { Button } from "../ui/button";
import { VoiceHandsSection } from "./VoiceHandsSection";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

const inputStyle =
  "h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring";

export function VoiceModeSettingsPanel() {
  return (
    <SettingsPageContainer>
      <KeyEndpointSection />
      <VoiceHandsSection />
      <SkillsSection />
      <ConversationsSection />
      <MeasuresSection />
    </SettingsPageContainer>
  );
}

function KeyEndpointSection() {
  const settings = useVoiceModeSettings();
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [replacing, setReplacing] = useState(false);
  const draftEndpoint = endpoint ?? settings.endpoint;
  const endpointValid = draftEndpoint.trim() === "" || sessionKeyUrl(draftEndpoint) !== undefined;
  const saveToken = () => {
    if (token.trim() === "") return;
    writeVoiceModeSettings({ token: token.trim() });
    setToken("");
    setReplacing(false);
  };
  return (
    <SettingsSection
      id="voice-mode-key-endpoint"
      title="Key endpoint"
      description={`Each voice session (${VOICE_MODE_SHORTCUT_LABEL}, or the waveform beside Home) asks this endpoint for a short-lived OpenAI key. Both values stay in this browser's storage.`}
    >
      <div className="flex flex-col gap-1.5 p-3 text-sm">
        <label htmlFor="voice-mode-endpoint">Endpoint URL</label>
        <div className="flex gap-2">
          <input
            id="voice-mode-endpoint"
            className={inputStyle}
            placeholder="https://owner.example.ts.net"
            spellCheck={false}
            value={draftEndpoint}
            onChange={(event) => setEndpoint(event.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={endpoint === null || !endpointValid}
            onClick={() => {
              writeVoiceModeSettings({ endpoint: draftEndpoint.trim() });
              setEndpoint(null);
            }}
          >
            Save
          </Button>
        </div>
        {endpointValid ? null : (
          <p className="text-destructive text-xs">Use an http or https URL.</p>
        )}
      </div>
      <div className="flex flex-col gap-1.5 border-t p-3 text-sm">
        <label htmlFor="voice-mode-token">Voice token</label>
        {settings.hasToken && !replacing ? (
          <div className="flex items-center gap-2">
            <span className="flex-1 text-muted-foreground">A token is saved. It isn't shown.</span>
            <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>
              Replace
            </Button>
            <Button size="sm" variant="ghost" onClick={() => writeVoiceModeSettings({ token: "" })}>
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
              id="voice-mode-token"
              type="password"
              autoComplete="off"
              className={inputStyle}
              placeholder="Paste the voice token"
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

function SkillsSection() {
  const { skills } = useVoiceModeSettings();
  const [draft, setDraft] = useState("");
  const name = draft.trim().replace(/^\//, "");
  // Voice only runs plain names: providers cut trailing punctuation ("review." runs "review").
  const plain = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(name);
  const add = () => {
    if (!plain || skills.includes(name)) return;
    writeVoiceModeSettings({ skills: [...skills, name] });
    setDraft("");
  };
  return (
    <SettingsSection
      id="voice-mode-skills"
      title="Skills voice can launch"
      description="Voice starts these skills as new threads when you ask, without reading the prompt back first."
    >
      <div className="flex flex-wrap gap-1.5 p-3">
        {skills.length === 0 ? (
          <span className="text-muted-foreground text-sm">No skills. Voice can't launch any.</span>
        ) : (
          skills.map((skill) => (
            <span
              key={skill}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-sm"
            >
              /{skill}
              <button
                type="button"
                aria-label={`Remove ${skill}`}
                className="text-muted-foreground hover:text-foreground"
                onClick={() =>
                  writeVoiceModeSettings({ skills: skills.filter((entry) => entry !== skill) })
                }
              >
                <XIcon className="size-3.5" />
              </button>
            </span>
          ))
        )}
      </div>
      <form
        className="flex gap-2 border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          className={inputStyle}
          placeholder="Skill name, such as debrief"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button size="sm" variant="outline" type="submit" disabled={!plain}>
          <PlusIcon />
          Add
        </Button>
        {skills.join() === DEFAULT_VOICE_SKILLS.join() ? null : (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => writeVoiceModeSettings({ skills: DEFAULT_VOICE_SKILLS })}
          >
            Reset
          </Button>
        )}
      </form>
    </SettingsSection>
  );
}

function ConversationsSection() {
  const [state, setState] = useState<"kept" | "forgotten" | "failed">("kept");
  return (
    <SettingsSection
      id="voice-mode-conversations"
      title="Last conversations"
      description="Voice keeps what was said in the last few conversations in this browser's storage, so it can pick up a dropped call when you ask. After a week they're deleted the next time the app starts or you use voice."
    >
      <div className="flex items-center gap-2 p-3">
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void voiceMode.forgetTalks().then((done) => setState(done ? "forgotten" : "failed"))
          }
        >
          Forget conversations
        </Button>
        {state === "kept" ? null : (
          <p role="status" className="text-sm">
            {state === "forgotten"
              ? "Forgotten, with any call still running."
              : "Couldn't delete them. Try again."}
          </p>
        )}
      </div>
    </SettingsSection>
  );
}

const SHOWN_SESSIONS = 5;

function MeasuresSection() {
  const sessions = useVoiceMeasures();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(JSON.stringify(sessions, null, 2))
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  };
  return (
    <SettingsSection
      id="voice-mode-measures"
      title="Recent sessions"
      description="How fast voice answered and what it cost, for the last 50 sessions. Only numbers and error codes are kept, in this browser's storage: never what was said, thread names or messages."
    >
      {sessions.length === 0 ? (
        <p className="p-3 text-muted-foreground text-sm">No sessions measured yet.</p>
      ) : (
        <>
          <div className="overflow-x-auto p-3">
            <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
              <thead className="text-muted-foreground text-xs">
                <tr>
                  <th className="pr-4 pb-1 font-normal">Started</th>
                  <th className="pr-4 pb-1 font-normal">Length</th>
                  <th className="pr-4 pb-1 font-normal">Cost</th>
                  <th className="pr-4 pb-1 font-normal">Reply</th>
                  <th className="pb-1 font-normal">Reply after a tool</th>
                </tr>
              </thead>
              <tbody>
                {sessions
                  .slice(-SHOWN_SESSIONS)
                  .toReversed()
                  .map((session) => (
                    <tr key={session.startedAt}>
                      <td className="pr-4 py-0.5">
                        {new Date(session.startedAt).toLocaleString([], {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="pr-4 py-0.5">{sessionLength(session.seconds)}</td>
                      <td className="pr-4 py-0.5">${session.usd.toFixed(2)}</td>
                      <td className="pr-4 py-0.5">{typical(session.replyMs.direct?.medianMs)}</td>
                      <td className="py-0.5">{typical(session.replyMs.afterTool?.medianMs)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t p-3">
            <p className="min-w-0 flex-1 text-muted-foreground text-xs">
              Reply times are typical ones, from the end of your turn to the first sound. Cost is an
              estimate.
            </p>
            <Button size="sm" variant="outline" onClick={copy}>
              {copied ? "Copied" : "Copy all as JSON"}
            </Button>
            <Button size="sm" variant="ghost" onClick={clearVoiceMeasures}>
              Clear
            </Button>
          </div>
        </>
      )}
    </SettingsSection>
  );
}

function sessionLength(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function typical(ms: number | undefined): string {
  return ms === undefined ? "–" : `${(ms / 1000).toFixed(1)} s`;
}
