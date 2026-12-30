/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { AlarmClockOffIcon, ClockIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { clearSidebarSelection } from "~/groupSelectionStore";
import { getClientSettings } from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { pickSnoozePreset, resolveSnoozePresets } from "../../Sidebar.snooze";
import { requestCustomSnooze } from "../../customSnoozeDialogStore";
import { customSnoozeNeedsSeparator, isLastCustomSnooze } from "../../lastCustomSnooze";
import {
  MenuItem,
  MenuItemDetail,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuSeparator,
} from "../../ui/menu";
import { availableSnoozes, bulkLabels, runBulkSnooze, type BulkAction } from "./bulkSnooze";
import { threadScopes, type SnoozeScope } from "./snoozeScope";
export function threadSnoozeMenu(thread: Parameters<typeof threadScopes>[0]) {
  return bulkSnoozeMenu(threadScopes(thread), thread.environmentId);
}

export function bulkSnoozeMenu(
  scopes: readonly SnoozeScope[],
  environmentId = appAtomRegistry.get(primaryEnvironmentIdAtom),
) {
  const items: ContextMenuItem<`bulk-snooze:${string}`>[] = [];
  const handlers = new Map<string, () => void>();
  if (scopes.length) {
    const format = getClientSettings().timestampFormat;
    const presets = resolveSnoozePresets(new Date(), format, environmentId);
    for (const scope of scopes) {
      const enabled = availableSnoozes(scope);
      const prefix =
        `bulk-snooze:${scope.kind}:${scope.kind === "groups" ? "" : scope.id}:` as const;
      const actions: ContextMenuItem<`bulk-snooze:${string}`>[] = [];
      for (const action of Object.keys(bulkLabels) as BulkAction[]) {
        const id = `${prefix}${action}` as const;
        const item = { id, label: bulkLabels[action], disabled: !enabled[action] };
        if (action === "release" || action === "wake") {
          handlers.set(id, () => void runBulkSnooze(scope, action));
          actions.push(item);
          continue;
        }
        const children: ContextMenuItem<`bulk-snooze:${string}`>[] = presets.map((preset) => {
          const key = `${id}:${preset.id}` as const;
          handlers.set(key, () => {
            const picked = pickSnoozePreset(presets, preset.id, format, environmentId);
            if (picked) void runBulkSnooze(scope, action, picked.snoozedUntil);
          });
          return {
            id: key,
            label: preset.label,
            detail: preset.whenLabel,
            separatorBefore: isLastCustomSnooze(preset),
          };
        });
        handlers.set(
          id + ":custom",
          () =>
            void requestCustomSnooze().then((pick) => {
              if (pick) void runBulkSnooze(scope, action, pick.snoozedUntil);
            }),
        );
        children.push({
          id: `${id}:custom`,
          label: "Custom…",
          separatorBefore: customSnoozeNeedsSeparator(presets),
        });
        actions.push({ ...item, children });
      }
      if (scopes.length > 1)
        items.push({
          id: prefix,
          label: scope.kind === "captain" ? "Snooze team" : "Snooze Meta",
          children: actions,
        });
      else items.push(...actions);
    }
  }
  return {
    items,
    handle: (id: string | null | undefined) => {
      const run = id && handlers.get(id);
      if (!run) return false;
      clearSidebarSelection();
      run();
      return true;
    },
  };
}

export function BulkSnoozeItems({ scope }: { scope: SnoozeScope }) {
  const [menu] = useState(() => bulkSnoozeMenu([scope]));
  return menu.items.map((item) =>
    item.children ? (
      <MenuSub key={item.id}>
        <MenuSubTrigger disabled={item.disabled}>
          <ClockIcon />
          {item.label}
        </MenuSubTrigger>
        <MenuSubPopup>
          {item.children.map((child) => (
            <Fragment key={child.id}>
              {child.separatorBefore ? <MenuSeparator /> : null}
              <MenuItem onClick={() => menu.handle(child.id)}>
                {child.label}
                {child.detail ? <MenuItemDetail>{child.detail}</MenuItemDetail> : null}
              </MenuItem>
            </Fragment>
          ))}
        </MenuSubPopup>
      </MenuSub>
    ) : (
      <MenuItem key={item.id} disabled={item.disabled} onClick={() => menu.handle(item.id)}>
        <AlarmClockOffIcon />
        {item.label}
      </MenuItem>
    ),
  );
}
