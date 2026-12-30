/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useState } from "react";
import { useEnvironments } from "../../state/environments";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import { Button } from "../ui/button";
import { Select, SelectTrigger, SelectItem, SelectPopup, SelectValue } from "../ui/select";
import {
  handsArgs,
  handsCommands,
  handsEntry,
  handsEntryUses,
  setupHands,
} from "../voiceMode/voiceHands";
import {
  type HandsRef,
  readVoiceModeSettings,
  useVoiceModeSettings,
  writeVoiceModeSettings,
} from "../voiceMode/voiceModeSettings";
import { SettingsSection } from "./settingsLayout";

function Picker({
  label,
  choices,
  value,
  choose,
  disabled,
}: {
  label: string;
  choices: readonly { value: string; label: string }[];
  value: string | null;
  choose: (value: string | null) => void;
  disabled: boolean;
}) {
  return (
    <Select
      items={choices}
      value={value}
      onValueChange={choose}
      disabled={disabled || !choices.length}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectPopup>
        {choices.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function VoiceHandsSection() {
  const { hands } = useVoiceModeSettings();
  const { environments } = useEnvironments();
  const projects = useProjects();
  const [machine, setMachine] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [command, setCommand] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const connected = environments.filter((e) => e.connection.phase === "connected");
  const host =
    connected.find((e) => e.environmentId === machine) ??
    (machine === null ? connected[0] : undefined);
  const id = host?.environmentId ?? null;
  const canAdd = useEnvironmentScope(id, AuthProvidersManageScope);
  const canSend = useEnvironmentScope(id, AuthOrchestrationOperateScope);
  const config = host?.serverConfig;
  const instances = config?.settings.providerInstances ?? {};
  const commands = handsCommands(instances);
  const signIn = commands.find((c) => c.value === command) ?? commands[0];
  const choices = projects.filter((p) => p.environmentId === id && !p.archivedAt && !p.isScratch);
  const selected =
    choices.find((p) => p.id === project) ?? (project === null ? choices[0] : undefined);
  const fallback =
    failed || (signIn && !canAdd && handsEntry(instances, signIn.value) === undefined);
  const threads = useVisibleThreadShells(!hands && !!fallback).filter(
    (t) =>
      t.environmentId === id &&
      t.projectId === selected?.id &&
      t.worktreePath === null &&
      signIn &&
      handsEntryUses(instances[t.providerInstanceId], signIn.value),
  );
  const save = (ref: HandsRef) => {
    writeVoiceModeSettings({ hands: ref });
    if (readVoiceModeSettings().hands?.threadId !== ref.threadId) {
      setFailed(true);
      return;
    }
    useSidebarSpacesStore
      .getState()
      .setThreadHidden(scopedThreadKey(scopeThreadRef(ref.environmentId, ref.threadId)), true);
  };
  const setup = async () => {
    if (!selected || !signIn || busy) return;
    setBusy(true);
    const ref = await setupHands(selected.environmentId, selected.id, signIn.value).catch(
      () => undefined,
    );
    setBusy(false);
    if (ref) save(ref);
    else setFailed(true);
  };
  const location =
    hands &&
    projects.find((p) => p.environmentId === hands.environmentId && p.id === hands.projectId);
  return (
    <SettingsSection
      id="voice-mode-hands"
      title="Voice Hands"
      description="Ask a longer question and keep talking. A separate Claude helper that can only read gets the question, six lines of the call and the end of the threads you ask about. It can read all files in the project you choose except files whose names start with .env and files in attachments folders."
    >
      <div className="flex flex-col items-start gap-2 p-3 text-sm">
        {hands ? (
          <>
            <p role="status">
              Connected on this device{location ? " to " + location.title : ""} ·{" "}
              {environments.find((e) => e.environmentId === hands.environmentId)?.label ??
                "Machine unavailable"}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => writeVoiceModeSettings({ hands: undefined })}
            >
              Disconnect Voice Hands
            </Button>
          </>
        ) : (
          <>
            <Picker
              label="Machine"
              choices={connected.map((e) => ({ value: e.environmentId, label: e.label }))}
              value={id}
              choose={(value) => {
                setMachine(value);
                setProject(null);
                setCommand(null);
                setFailed(false);
              }}
              disabled={busy}
            />
            <Picker
              label="Project"
              choices={choices.map((p) => ({ value: p.id, label: p.title }))}
              value={selected?.id ?? null}
              choose={setProject}
              disabled={busy}
            />
            {commands.length > 1 && (
              <Picker
                label="Claude entry"
                choices={commands}
                value={signIn?.value ?? null}
                choose={setCommand}
                disabled={busy}
              />
            )}
            {!host ? (
              <p>Connect a machine first.</p>
            ) : !canSend ? (
              <p>This connection cannot send questions.</p>
            ) : !config?.environment.capabilities.freshContext ? (
              <p>Update T3 on this machine to start each question with a fresh context.</p>
            ) : !signIn ? (
              <p>
                Turn on a Claude entry without a config folder or environment variables on this
                machine first.
              </p>
            ) : fallback ? (
              <>
                <p>
                  {failed
                    ? "Setup could not finish. "
                    : "This connection cannot safely add the provider. "}
                  Add a separate Claude entry with the command {signIn.value} and these launch
                  arguments. Then create a Voice Hands thread with that entry in this project.
                </p>
                <code className="max-w-full select-all text-xs break-all">{handsArgs}</code>
                <Picker
                  label="Choose a locked thread"
                  value={null}
                  disabled={busy}
                  choices={threads.map((t) => ({ value: t.id, label: t.title }))}
                  choose={(value) => {
                    const thread = threads.find((t) => t.id === value);
                    if (thread)
                      save({
                        environmentId: thread.environmentId,
                        threadId: thread.id,
                        projectId: thread.projectId,
                        instanceId: thread.providerInstanceId,
                      });
                  }}
                />
              </>
            ) : (
              <>
                <p>
                  The helper runs the same command as {signIn.label}, without that entry's launch
                  arguments. It uses Sonnet 5.6 at low effort in a hidden thread.
                </p>
                <Button size="sm" disabled={busy || !selected} onClick={() => void setup()}>
                  Set up Voice Hands
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </SettingsSection>
  );
}
