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
import { handsArgs, handsId, locked, setupHands } from "../voiceMode/voiceHands";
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
  const { hands, disconnectedHands } = useVoiceModeSettings();
  const { environments } = useEnvironments();
  const projects = useProjects();
  const [machine, setMachine] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [manual, setManual] = useState(false);
  const connected = environments.filter((e) => e.connection.phase === "connected");
  const host =
    connected.find((e) => e.environmentId === machine) ??
    (machine === null ? connected[0] : undefined);
  const id = host?.environmentId ?? null;
  const canAdd = useEnvironmentScope(id, AuthProvidersManageScope);
  const canSend = useEnvironmentScope(id, AuthOrchestrationOperateScope);
  const config = host?.serverConfig;
  const instance = config?.settings.providerInstances[handsId];
  const choices = projects.filter((p) => p.environmentId === id && !p.archivedAt && !p.isScratch);
  const selected =
    choices.find((p) => p.id === project) ?? (project === null ? choices[0] : undefined);
  const reusable =
    disconnectedHands?.environmentId === id &&
    disconnectedHands.projectId === selected?.id &&
    locked(config?.settings.providerInstances[disconnectedHands.instanceId]);
  const fallback =
    manual || failed || (!reusable && (instance === undefined ? !canAdd : !locked(instance)));
  const threads = useVisibleThreadShells(!hands && fallback).filter(
    (t) =>
      t.environmentId === id &&
      t.projectId === selected?.id &&
      t.worktreePath === null &&
      locked(config?.settings.providerInstances[t.providerInstanceId]),
  );
  const save = (ref: HandsRef) => {
    writeVoiceModeSettings({ hands: ref, disconnectedHands: undefined });
    if (readVoiceModeSettings().hands?.threadId !== ref.threadId) {
      setFailed(true);
      return;
    }
    useSidebarSpacesStore
      .getState()
      .setThreadHidden(scopedThreadKey(scopeThreadRef(ref.environmentId, ref.threadId)), true);
  };
  const setup = async () => {
    if (!selected || busy) return;
    setBusy(true);
    const ref = await setupHands(selected.environmentId, selected.id).catch(() => undefined);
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
      description="Ask a longer question and keep talking. A read-only Claude thread gets the question, six lines of the call and the end of the threads you ask about. It can also read project files."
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
              onClick={() => writeVoiceModeSettings({ hands: undefined, disconnectedHands: hands })}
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
                setFailed(false);
                setManual(false);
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
            {!host ? (
              <p>Connect a machine first.</p>
            ) : !canSend ? (
              <p>This connection cannot send questions.</p>
            ) : !config?.environment.capabilities.freshContext ? (
              <p>Update T3 on this machine to start each question with a fresh context.</p>
            ) : fallback ? (
              <>
                <p>
                  {failed
                    ? "Setup could not finish. "
                    : !manual
                      ? "This connection cannot safely add the provider. "
                      : ""}
                  Use a dedicated Claude entry with the default command. Copy these launch
                  arguments, then create a Voice Hands thread with that entry in this project.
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
                {canAdd && (!instance || locked(instance)) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setManual(false);
                      setFailed(false);
                    }}
                  >
                    Back to setup
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <p>
                  Use a dedicated provider and a hidden thread with Sonnet 5.6 at low effort. Setup
                  reuses the last thread if it still has the read-only settings.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy || !selected} onClick={() => void setup()}>
                    Set up Voice Hands
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setManual(true)}>
                    Use an existing thread
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </SettingsSection>
  );
}
