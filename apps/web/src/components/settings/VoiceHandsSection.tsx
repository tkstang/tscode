/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useState } from "react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useMergedSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import {
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "../../providerInstances";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
} from "../../state/environments";
import { useProjects } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Button } from "../ui/button";
import { Select, SelectTrigger, SelectItem, SelectPopup, SelectValue } from "../ui/select";
import { setupHands } from "../voiceMode/voiceHands";
import {
  readVoiceModeSettings,
  useVoiceModeSettings,
  writeVoiceModeSettings,
} from "../voiceMode/voiceModeSettings";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME, SettingsSection } from "./settingsLayout";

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
  const [picked, setPicked] = useState<ModelSelection | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const connected = environments.filter((e) => e.connection.phase === "connected");
  const host =
    connected.find((e) => e.environmentId === machine) ??
    (machine === null ? connected[0] : undefined);
  const id = host?.environmentId ?? null;
  const canSend = useEnvironmentScope(id, AuthOrchestrationOperateScope);
  const choices = projects.filter((p) => p.environmentId === id && !p.archivedAt && !p.isScratch);
  const selected =
    choices.find((p) => p.id === project) ?? (project === null ? choices[0] : undefined);
  const settings = useMergedSettings(host?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS);
  const byEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const providers = (id && byEnvironment.get(id)) ?? [];
  const projectId = selected?.id ?? null;
  const entries = providerInstanceEntriesFor(providers, settings, projectId).filter(
    (e) => e.enabled,
  );
  const configured = resolveProjectSettings(settings, projectId, selected).settings
    .defaultModelSelection;
  const { selection } = resolveNewThreadModelSelection({
    explicitSelection: picked,
    defaultSelection:
      configured && entries.some((e) => e.instanceId === configured.instanceId)
        ? configured
        : resolveProjectDefaultProviderModelSelection(providers, settings, projectId),
    fallbackSelection: settings.fallbackModelSelection,
    providers,
    settings,
    projectId,
    now: Date.parse(useNowMinute()),
  });
  const entry = entries.find((e) => e.instanceId === selection?.instanceId);
  const setup = async () => {
    if (!selected || !selection || busy) return;
    setBusy(true);
    const ref = await setupHands(selected.environmentId, selected.id, selection).catch(
      () => undefined,
    );
    if (ref) writeVoiceModeSettings({ hands: ref });
    setFailed(!ref || readVoiceModeSettings().hands?.threadId !== ref.threadId);
    setBusy(false);
  };
  const location =
    hands &&
    projects.find((p) => p.environmentId === hands.environmentId && p.id === hands.projectId);
  return (
    <SettingsSection
      id="voice-mode-hands"
      title="Voice Hands"
      description="Voice Hands answers longer questions and does tasks in a normal thread. It gets up to six lines of the call and the ends of threads you ask about. It starts with Full access, so a misheard request could change files. You can change access and model in the thread."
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
                setPicked(null);
                setFailed(false);
              }}
              disabled={busy}
            />
            <Picker
              label="Project"
              choices={choices.map((p) => ({ value: p.id, label: p.title }))}
              value={selected?.id ?? null}
              choose={(value) => {
                setProject(value);
                setPicked(null);
                setFailed(false);
              }}
              disabled={busy}
            />
            {!host ? (
              <p>Connect a machine first.</p>
            ) : !canSend ? (
              <p>This connection cannot send messages.</p>
            ) : !selected ? (
              <p>Choose a project first.</p>
            ) : !selection ? (
              <p>No providers available.</p>
            ) : (
              <>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <ProviderModelPicker
                    environmentId={id}
                    activeInstanceId={selection.instanceId}
                    model={selection.model}
                    lockedProvider={null}
                    instanceEntries={entries}
                    modelOptionsByInstance={getCustomModelOptionsByInstance(
                      settings,
                      providers,
                      selection.instanceId,
                      selection.model,
                    )}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    disabled={busy}
                    onInstanceModelChange={(instanceId, model) =>
                      setPicked(pickModelSelection(selection, instanceId, model))
                    }
                  />
                  {entry && (
                    <TraitsPicker
                      provider={entry.driverKind}
                      models={entry.models}
                      model={selection.model}
                      modelOptions={selection.options ?? []}
                      closeOnClick={false}
                      allowPromptInjectedEffort={false}
                      triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                      onModelOptionsChange={(options) =>
                        setPicked(
                          createModelSelection(selection.instanceId, selection.model, options),
                        )
                      }
                    />
                  )}
                </div>
                {failed && <p role="alert">Could not set up Voice Hands. Try again.</p>}
                <Button size="sm" disabled={busy || !entry} onClick={() => void setup()}>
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
