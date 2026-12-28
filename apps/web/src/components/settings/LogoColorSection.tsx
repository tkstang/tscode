/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { LOGO_COLORS, useLogoColor } from "../sidebar/logoColor";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingsSection } from "./settingsLayout";

const LABELS = { green: "Green", text: "Text color" } as const;

/** Custom (tkstang/header-logo) */
export function LogoColorSection() {
  const [color, setColor] = useLogoColor();
  return (
    <SettingsSection
      id="sidebar-logo"
      title="Logo"
      description="The TS logo at the top of the sidebar. Over header artwork it is always white. Saved on this device."
    >
      <div className="flex items-center justify-between gap-3 p-3 text-sm">
        Logo color
        <ToggleGroup
          aria-label="Logo color"
          value={[color]}
          onValueChange={(value) => {
            const next = LOGO_COLORS.find((option) => option === value[0]);
            if (next) setColor(next);
          }}
        >
          {LOGO_COLORS.map((option) => (
            <Toggle key={option} value={option}>
              {LABELS[option]}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
    </SettingsSection>
  );
}
