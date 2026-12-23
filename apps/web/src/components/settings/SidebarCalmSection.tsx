/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { SIDEBAR_CALM_MODES } from "@t3tools/client-runtime/thread-row-calm";

import { SIDEBAR_CALM_LABELS } from "../sidebar/calm/SidebarCalmButton";
import { setSidebarCalm, useSidebarCalmStore } from "../sidebar/calm/sidebarCalmStore";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingsSection } from "./settingsLayout";

/** Custom (tkstang/sidebar-calm): the calm button's choices. */
export function SidebarCalmSection() {
  const { mode, machineNames } = useSidebarCalmStore();
  return (
    <SettingsSection
      id="sidebar-calm"
      title="Calm mode"
      description="Normal keeps your own row layout. Calm shows each thread on one line. Zen also grays project icons until you point at a row. Also on the moon button beside the sidebar's search."
    >
      <div className="flex items-center justify-between gap-3 p-3 text-sm">
        Thread rows
        <ToggleGroup
          aria-label="Thread rows"
          value={[mode]}
          onValueChange={(value) => {
            const next = SIDEBAR_CALM_MODES.find((option) => option === value[0]);
            if (next) setSidebarCalm({ mode: next });
          }}
        >
          {SIDEBAR_CALM_MODES.map((option) => (
            <Toggle key={option} value={option}>
              {SIDEBAR_CALM_LABELS[option]}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      <label className="flex items-center justify-between gap-3 border-t p-3 text-sm">
        <span>
          Show machine names
          <span className="block text-xs text-muted-foreground">
            Off shows only the machine&apos;s icon. Calm and Zen always do.
          </span>
        </span>
        <Switch
          checked={machineNames}
          onCheckedChange={(checked) => setSidebarCalm({ machineNames: checked === true })}
        />
      </label>
    </SettingsSection>
  );
}
