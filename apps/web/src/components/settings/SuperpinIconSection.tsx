/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { SuperpinGlyph } from "../sidebar/superpin/SuperpinIcon";
import { SUPERPIN_ICONS, useSuperpinIcon } from "../sidebar/superpin/superpinIconChoice";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingsSection } from "./settingsLayout";

const LABELS = { cape: "Cape", crown: "Crown", emblem: "Emblem", solid: "Solid pin" } as const;

/** Custom (tkstang/superpin) */
export function SuperpinIconSection() {
  const [icon, setIcon] = useSuperpinIcon();
  return (
    <SettingsSection
      id="sidebar-superpin-icon"
      title="Superpins"
      description="The icon that marks a superpin, in the thread list and at the bottom of the sidebar. Saved on this device."
    >
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
        Superpin icon
        <ToggleGroup
          aria-label="Superpin icon"
          value={[icon]}
          onValueChange={(value) => {
            const next = SUPERPIN_ICONS.find((option) => option === value[0]);
            if (next) setIcon(next);
          }}
        >
          {SUPERPIN_ICONS.map((option) => (
            <Toggle key={option} value={option}>
              <SuperpinGlyph icon={option} />
              <span className="max-sm:sr-only">{LABELS[option]}</span>
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
    </SettingsSection>
  );
}
