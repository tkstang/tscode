/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useAtomValue } from "@effect/atom-react";
import { ChevronDownIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { pickSnoozePreset, resolveSnoozePresets } from "../../Sidebar.snooze";
import { requestCustomSnooze } from "../../customSnoozeDialogStore";
import { customSnoozeNeedsSeparator, isLastCustomSnooze } from "../../lastCustomSnooze";
import { Button } from "../../ui/button";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import { initialUntil } from "./snoozePage.logic";

export function useSnoozeTime() {
  const format = useClientSettings((s) => s.timestampFormat);
  const environment = useAtomValue(primaryEnvironmentIdAtom);
  const [until, setUntil] = useState(() => {
    const now = new Date();
    return initialUntil(resolveSnoozePresets(now, format, environment), now);
  });
  return { format, environment, until, setUntil };
}

export function SnoozeUntil({
  choice,
  label: time,
}: {
  choice: ReturnType<typeof useSnoozeTime>;
  label: string;
}) {
  const label = time.charAt(0).toUpperCase() + time.slice(1);
  const { format, environment, setUntil } = choice;
  const [presets, setPresets] = useState<ReturnType<typeof resolveSnoozePresets>>([]);
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      Until
      <Menu
        onOpenChange={(open) => {
          if (open) setPresets(resolveSnoozePresets(new Date(), format, environment));
        }}
      >
        <MenuTrigger
          aria-label={"Until " + label}
          render={<Button variant="outline" size="compact" />}
        >
          {label}
          <ChevronDownIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          {presets.map((preset) => (
            <Fragment key={preset.id}>
              {isLastCustomSnooze(preset) && <MenuSeparator />}
              <MenuItem
                onClick={() => {
                  const pick = pickSnoozePreset(
                    presets,
                    preset.id,
                    format,
                    environment,
                    undefined,
                    "Choose a future time",
                  );
                  if (pick) setUntil(pick.snoozedUntil);
                }}
              >
                {preset.label}
                <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
              </MenuItem>
            </Fragment>
          ))}
          {customSnoozeNeedsSeparator(presets) && <MenuSeparator />}
          <MenuItem
            onClick={async () => {
              const pick = await requestCustomSnooze();
              if (pick) setUntil(pick.snoozedUntil);
            }}
          >
            Custom…
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}
