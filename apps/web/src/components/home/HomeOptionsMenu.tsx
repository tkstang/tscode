/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-reader): Home's options button, which replaced its ⋯ menu. Settings ›
// Custom T3 › Home has the same choices plus the Switchboard endpoint and token.
import { useNavigate } from "@tanstack/react-router";
import { SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "../ui/menu";
import { formatShortcutLabel } from "../../keybindings";
import {
  showHiddenSessions,
  useHomeReader,
  useHomeReaderSettings,
  writeHomeReaderSettings,
} from "./homeReader";
import type { ReaderPlacement } from "./homeReader.logic";
import type { RecapPlacement } from "./homeRecaps.logic";
import {
  parseHomeShortcut,
  readOpenHomeOnStart,
  useHomeShortcut,
  writeOpenHomeOnStart,
} from "./homePreferences";

export const PLACEMENT_LABEL: Record<ReaderPlacement, string> = {
  mixed: "Mixed in",
  own: "Own group",
  hidden: "Hidden",
};

/** Custom (tkstang/home-recaps) */
export const RECAPS_LABEL: Record<RecapPlacement, string> = {
  both: "Rows and preview",
  preview: "Preview only",
  off: "Off",
};

export function HomeOptionsMenu() {
  const navigate = useNavigate();
  const { configured, placement, recaps } = useHomeReaderSettings();
  const hiddenCount = useHomeReader((state) => Object.keys(state.hidden).length);
  const [openOnStart, setOpenOnStart] = useState(readOpenHomeOnStart);
  const shortcut = parseHomeShortcut(useHomeShortcut((state) => state.keys));
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="icon-xs" aria-label="Home options">
            <SlidersHorizontalIcon />
          </Button>
        }
      />
      <MenuPopup align="end" data-custom="home-reader-options">
        {configured ? (
          <>
            <MenuGroup>
              <MenuGroupLabel>Recaps</MenuGroupLabel>
              <MenuRadioGroup
                value={recaps}
                onValueChange={(value) =>
                  writeHomeReaderSettings({ recaps: value as RecapPlacement })
                }
              >
                {(Object.keys(RECAPS_LABEL) as RecapPlacement[]).map((value) => (
                  <MenuRadioItem key={value} value={value} closeOnClick>
                    {RECAPS_LABEL[value]}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>Orca and super.engineering</MenuGroupLabel>
              <MenuRadioGroup
                value={placement}
                onValueChange={(value) =>
                  writeHomeReaderSettings({ placement: value as ReaderPlacement })
                }
              >
                {(Object.keys(PLACEMENT_LABEL) as ReaderPlacement[]).map((value) => (
                  <MenuRadioItem key={value} value={value} closeOnClick>
                    {PLACEMENT_LABEL[value]}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
              {hiddenCount > 0 ? (
                <MenuItem onClick={showHiddenSessions}>
                  Show {hiddenCount} hidden {hiddenCount === 1 ? "session" : "sessions"}
                </MenuItem>
              ) : null}
            </MenuGroup>
            <MenuSeparator />
          </>
        ) : null}
        <MenuCheckboxItem
          checked={openOnStart}
          onCheckedChange={(checked) => {
            writeOpenHomeOnStart(checked);
            setOpenOnStart(checked);
          }}
        >
          Open on start
        </MenuCheckboxItem>
        <MenuItem onClick={() => void navigate({ to: "/settings/home" })}>Home settings…</MenuItem>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>
            Open Home{" "}
            {shortcut ? <MenuShortcut>{formatShortcutLabel(shortcut)}</MenuShortcut> : null}
          </MenuGroupLabel>
          <MenuGroupLabel>
            Switch pages <MenuShortcut>[ ]</MenuShortcut>
          </MenuGroupLabel>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
