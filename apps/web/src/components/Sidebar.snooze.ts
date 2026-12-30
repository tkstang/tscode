import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { mSource, msg } from "gt-react";
import {
  pickSnoozePreset as pickSharedSnoozePreset,
  resolveSnoozePresets as resolveSharedSnoozePresets,
  snoozeWakeLabel,
  type SnoozePreset,
} from "@t3tools/client-runtime/state/thread-settled";

import type { MessageResolver } from "../i18n/messages";
import { getFormattingLocale } from "../i18n/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { serverEnvironment } from "../state/server";
import { formatShortTimestamp } from "../timestampFormat";
import { lastCustomSnooze } from "./lastCustomSnooze";
import { toastManager } from "./ui/toast";

export { snoozeWakeLabel, type SnoozePreset };

/** The snooze menu for a thread, from its environment's presets, read when the menu opens. */
export function resolveSnoozePresets(
  now: Date,
  timestampFormat: TimestampFormat,
  environmentId: EnvironmentId | null,
  resolve: MessageResolver = mSource,
): ReadonlyArray<SnoozePreset> {
  const options = snoozeOptions(timestampFormat, environmentId);
  // custom: the last custom time, after the presets (tkstang/snooze-last)
  const last = lastCustomSnooze(now, options.formatTime, options.locale);
  const presets = resolveSharedSnoozePresets(now, options, resolve);
  return last ? [...presets, last] : presets;
}

/** A shown menu choice as picked; see the shared `pickSnoozePreset`. */
export function pickSnoozePreset(
  shown: ReadonlyArray<SnoozePreset>,
  id: string,
  timestampFormat: TimestampFormat,
  environmentId: EnvironmentId | null,
  resolve: MessageResolver = mSource,
  // custom: a Space shares the preset picker (tkstang/snooze-needs)
  failureTitle?: string,
): SnoozePreset | undefined {
  const picked = pickSharedSnoozePreset({
    shown,
    id,
    now: new Date(),
    ...snoozeOptions(timestampFormat, environmentId),
    resolve,
  });
  if (!picked) {
    toastManager.add({
      type: "warning",
      title: failureTitle ?? resolve(msg("Could not snooze thread")),
      description: resolve(msg("That snooze time has passed. Choose another time.")),
    });
  }
  return picked;
}

function snoozeOptions(timestampFormat: TimestampFormat, environmentId: EnvironmentId | null) {
  const locale = getFormattingLocale();
  // custom: a Space uses defaults before a primary environment connects (tkstang/snooze-needs)
  const presets =
    environmentId &&
    appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId))?.snoozePresets;
  return {
    ...(presets ? { presets } : {}),
    formatTime: (date: Date) => formatShortTimestamp(date.toISOString(), timestampFormat, locale),
    locale,
  };
}
