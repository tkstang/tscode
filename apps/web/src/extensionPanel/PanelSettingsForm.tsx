/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/side-panel): what threads started from the panel begin with.
import { useAtomValue } from "@effect/atom-react";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useMessages } from "gt-react";
import { type ReactNode, useId } from "react";

import { resolveRuntimeModeOption, runtimeModeOptions } from "../components/chat/runtimeModeConfig";
import {
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";
import { useServerConfigs } from "../state/entities";
import { environmentThreadShells } from "../state/threads";
import { usePanelProjects, usePanelServers } from "./panelServers";
import { type PanelPlace, type PanelSettings, usePanelSettings } from "./panelSettings";
import { PANEL_INSTRUCTIONS_MAX_CHARS } from "./panelThreads.logic";

interface SettingProps {
  readonly settings: PanelSettings;
  readonly update: (patch: Partial<PanelSettings>) => void;
}

export function PanelSettingsForm() {
  const [settings, update] = usePanelSettings();
  const props = { settings, update };
  return (
    <DialogPopup>
      <DialogHeader>
        <DialogTitle>Panel settings</DialogTitle>
        <DialogDescription>
          For chats you start from this panel. Saved in this browser.
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <PlaceSetting {...props} />
        <GroupSetting {...props} />
        <AccessSetting {...props} />
        <PrefixSetting {...props} />
        <InstructionsSetting {...props} />
      </DialogPanel>
    </DialogPopup>
  );
}

function Setting(props: {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{props.label}</Label>
      {props.children(id)}
      {props.hint === undefined ? null : (
        <p className="text-xs text-muted-foreground">{props.hint}</p>
      )}
    </div>
  );
}

const placeKey = (place: PanelPlace) => JSON.stringify([place.environmentId, place.project?.id]);

function PlaceSetting({ settings, update }: SettingProps) {
  const servers = usePanelServers();
  const projects = usePanelProjects();
  const options = servers.map((server) => {
    const at = { environmentId: server.environmentId, serverName: server.name };
    const places: ReadonlyArray<PanelPlace> = [
      ...(server.noProject ? [{ ...at, project: null }] : []),
      ...projects
        .filter((project) => project.environmentId === server.environmentId)
        .map((project) => ({ ...at, project: { id: project.id, name: project.title } }))
        .toSorted((a, b) => a.project.name.localeCompare(b.project.name)),
    ];
    return { server, places };
  });
  const places = new Map(
    options.flatMap((option) => option.places.map((place) => [placeKey(place), place] as const)),
  );
  const { place } = settings;
  const several = servers.length > 1;
  const chosen = place === null ? null : (places.get(placeKey(place)) ?? null);
  const placeName = (option: PanelPlace) => option.project?.name ?? "No project";
  const label =
    place === null
      ? several
        ? "Choose where"
        : "No project"
      : `${placeName(chosen ?? place)}${several || chosen === null ? ` · ${place.serverName}` : ""}`;
  const placeServer = servers.find((server) => server.environmentId === place?.environmentId);
  const hint =
    servers.length === 0
      ? "Connect a computer to choose a project."
      : place === null
        ? several
          ? "More than one computer is connected, so new chats need to know which."
          : undefined
        : placeServer === undefined
          ? `${place.serverName} was removed from this panel.`
          : placeServer.state !== "connected"
            ? `${place.serverName} isn't connected right now.`
            : chosen === null
              ? "This isn't available any more. Choose another."
              : undefined;
  return (
    <Setting label="Project" hint={hint}>
      {(id) => (
        <Select
          value={place === null ? null : placeKey(place)}
          disabled={places.size === 0}
          onValueChange={(key) => {
            const next = key === null ? undefined : places.get(key);
            if (next) update({ place: next });
          }}
        >
          <SelectTrigger id={id}>
            <SelectValue>{label}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            {options.map((option) => (
              <SelectGroup key={option.server.environmentId}>
                {several ? <SelectGroupLabel>{option.server.name}</SelectGroupLabel> : null}
                {option.places.map((candidate) => (
                  <SelectItem key={placeKey(candidate)} value={placeKey(candidate)}>
                    {placeName(candidate)}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectPopup>
        </Select>
      )}
    </Setting>
  );
}

const NONE = "";

function GroupSetting({ settings, update }: SettingProps) {
  const listed = useAtomValue(environmentThreadShells.listedThreadGroupsAtom);
  const configs = useServerConfigs();
  const servers = usePanelServers();
  const { group, place } = settings;
  const groups =
    group === null || listed.some(({ id }) => id === group.id) ? listed : [group, ...listed];
  const server =
    place === null && servers.length === 1
      ? servers[0]
      : servers.find(({ environmentId }) => environmentId === place?.environmentId);
  const config = server && configs.get(server.environmentId);
  const groupsOff = config !== undefined && !config.settings.threadGroupsEnabled;
  return (
    <Setting
      label="Thread group"
      hint={
        groupsOff && group !== null
          ? `Thread groups are off on ${server?.name}, so new chats there join none.`
          : undefined
      }
    >
      {(id) => (
        <Select
          value={group?.id ?? NONE}
          onValueChange={(next) => {
            update({ group: groups.find((candidate) => candidate.id === next) ?? null });
          }}
        >
          <SelectTrigger id={id}>
            <SelectValue>
              {groups.find((candidate) => candidate.id === group?.id)?.name ?? "No group"}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            <SelectItem value={NONE}>No group</SelectItem>
            {groups.map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                {candidate.name}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
    </Setting>
  );
}

function AccessSetting({ settings, update }: SettingProps) {
  const m = useMessages();
  const { accessLevel } = settings;
  const option = accessLevel === null ? null : resolveRuntimeModeOption(accessLevel, m);
  return (
    <Setting
      label="Access"
      hint={option?.description ?? "What new threads get in T3 Code. You can change it per chat."}
    >
      {(id) => (
        <Select
          value={accessLevel ?? NONE}
          onValueChange={(next) => {
            update({ accessLevel: next === NONE ? null : (next as RuntimeMode | null) });
          }}
        >
          <SelectTrigger id={id}>
            <SelectValue>{option?.label ?? "T3's default"}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            <SelectItem value={NONE}>T3's default</SelectItem>
            {runtimeModeOptions.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {resolveRuntimeModeOption(mode, m).label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
    </Setting>
  );
}

function PrefixSetting({ settings, update }: SettingProps) {
  return (
    <Setting label="Title prefix" hint="Added once T3 has written the title.">
      {(id) => (
        <Input
          id={id}
          value={settings.titlePrefix}
          maxLength={40}
          placeholder="[Browser]"
          onChange={(event) => update({ titlePrefix: event.target.value })}
        />
      )}
    </Setting>
  );
}

function InstructionsSetting({ settings, update }: SettingProps) {
  return (
    <Setting
      label="Custom instructions"
      hint="Sent with the first message of every new chat, where you can open them. Not with a / command."
    >
      {(id) => (
        <Textarea
          id={id}
          value={settings.instructions}
          maxLength={PANEL_INSTRUCTIONS_MAX_CHARS}
          placeholder="Answer briefly, in plain language."
          onChange={(event) => update({ instructions: event.target.value })}
        />
      )}
    </Setting>
  );
}
