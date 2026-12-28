// Custom (tkstang/side-panel): the side panel's own settings, kept in the extension's storage.
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as Schema from "effect/Schema";

import {
  getLocalStorageItem,
  setLocalStorageItem,
  useLocalStorage,
} from "../hooks/useLocalStorage";
import { isExtensionPage } from "./extensionPage";

const SETTINGS_KEY = "tscode:side-panel:settings:v1";

/** Names are kept so the panel can say what is missing. */
export const PanelPlace = Schema.Struct({
  environmentId: EnvironmentId,
  serverName: Schema.String,
  project: Schema.NullOr(Schema.Struct({ id: ProjectId, name: Schema.String })),
});
export type PanelPlace = typeof PanelPlace.Type;

const PanelSettings = Schema.Struct({
  /** Null: no project, on the only server there is. */
  place: Schema.NullOr(PanelPlace),
  group: Schema.NullOr(ThreadGroup),
  /** Null: T3's own default. */
  accessLevel: Schema.NullOr(RuntimeMode),
  titlePrefix: Schema.String,
  instructions: Schema.String,
});
export type PanelSettings = typeof PanelSettings.Type;

export const DEFAULT_PANEL_SETTINGS: PanelSettings = {
  place: null,
  group: null,
  accessLevel: null,
  titlePrefix: "",
  instructions: "",
};

function useStoredPanelSettings() {
  const [settings, setSettings] = useLocalStorage(
    SETTINGS_KEY,
    DEFAULT_PANEL_SETTINGS,
    PanelSettings,
  );
  const update = (patch: Partial<PanelSettings>) =>
    setSettings((current) => ({ ...current, ...patch }));
  return [settings, update] as const;
}

type PanelSettingsHook = () => readonly [PanelSettings, (patch: Partial<PanelSettings>) => void];

/** Outside the side panel, the defaults without a look at storage. */
export const usePanelSettings: PanelSettingsHook = isExtensionPage
  ? useStoredPanelSettings
  : () => [DEFAULT_PANEL_SETTINGS, () => {}];

/** What new threads start with. The defaults, which change nothing, outside the side panel. */
export function readPanelSettings(): PanelSettings {
  if (!isExtensionPage) return DEFAULT_PANEL_SETTINGS;
  try {
    return getLocalStorageItem(SETTINGS_KEY, PanelSettings) ?? DEFAULT_PANEL_SETTINGS;
  } catch {
    return DEFAULT_PANEL_SETTINGS;
  }
}

/** Threads started here that still wait for T3's title, so they can get the prefix after it. */
const AwaitingTitle = Schema.Array(
  Schema.Struct({
    environmentId: EnvironmentId,
    threadId: ThreadId,
    prefix: Schema.String,
    startedAt: Schema.Finite,
  }),
);
export type AwaitingTitle = (typeof AwaitingTitle.Type)[number];

const AWAITING_TITLE_KEY = "tscode:side-panel:awaiting-title:v1";
// A thread that never got a title, such as one deleted at once, is forgotten.
const AWAITING_TITLE_MS = 7 * 24 * 60 * 60_000;

export function readAwaitingTitle(): ReadonlyArray<AwaitingTitle> {
  try {
    const kept = getLocalStorageItem(AWAITING_TITLE_KEY, AwaitingTitle) ?? [];
    return kept.filter((entry) => Date.now() - entry.startedAt < AWAITING_TITLE_MS);
  } catch {
    return [];
  }
}

export function setAwaitingTitle(threadId: ThreadId, entry: AwaitingTitle | null): void {
  const others = readAwaitingTitle().filter((candidate) => candidate.threadId !== threadId);
  try {
    setLocalStorageItem(
      AWAITING_TITLE_KEY,
      entry === null ? others : [...others, entry],
      AwaitingTitle,
    );
  } catch {
    // Without storage the thread keeps T3's title.
  }
}
