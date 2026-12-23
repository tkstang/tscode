/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  nextSidebarCalmMode,
  SIDEBAR_CALM_MODES,
  type SidebarCalmMode,
} from "@t3tools/client-runtime/thread-row-calm";
import { useRef, useState } from "react";

import { openContextMenuFromKeyboard } from "~/contextMenuSource";
import {
  Menu,
  MenuCheckboxItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
} from "../../ui/menu";
import { SidebarHeaderIconButton } from "../SidebarThreadHeader";
import { setSidebarCalm, useSidebarCalmStore } from "./sidebarCalmStore";

export const SIDEBAR_CALM_LABELS: Readonly<Record<SidebarCalmMode, string>> = {
  normal: "Normal",
  calm: "Calm",
  zen: "Zen",
};

function CalmIcon({ mode }: { mode: SidebarCalmMode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4"
    >
      {mode === "zen" ? (
        <>
          <circle cx="12" cy="12" r="9.5" />
          <path
            fill="currentColor"
            fillRule="evenodd"
            stroke="none"
            d="M12 2.5a9.5 9.5 0 0 0 0 19a4.75 4.75 0 0 0 0-9.5a4.75 4.75 0 0 1 0-9.5ZM10.5 16.75a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0Z"
          />
          <circle cx="12" cy="7.25" r="1.5" fill="currentColor" stroke="none" />
        </>
      ) : (
        <path
          fill={mode === "calm" ? "currentColor" : "none"}
          d="M19.5 17A9.5 9.5 0 1 1 9 2.9a9 9 0 0 0 10.5 14.1Z"
        />
      )}
    </svg>
  );
}

/** Custom (tkstang/sidebar-calm): steps Normal, Calm, Zen; right-click picks one. */
export function SidebarCalmButton() {
  const mode = useSidebarCalmStore((state) => state.mode);
  const machineNames = useSidebarCalmStore((state) => state.machineNames);
  const [menuOpen, setMenuOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const label = SIDEBAR_CALM_LABELS[mode];
  const next = nextSidebarCalmMode(mode);
  return (
    <span ref={anchorRef} className="inline-flex">
      <SidebarHeaderIconButton
        data-custom="sidebar-calm-button"
        label={`Calm mode: ${label}`}
        tooltip={`${label}. Click for ${SIDEBAR_CALM_LABELS[next]}, right-click to pick.`}
        onClick={() => setSidebarCalm({ mode: next })}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuOpen(true);
        }}
        onKeyDown={openContextMenuFromKeyboard}
      >
        <CalmIcon mode={mode} />
      </SidebarHeaderIconButton>
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup align="end" anchor={anchorRef}>
          <MenuRadioGroup
            value={mode}
            onValueChange={(value: SidebarCalmMode) => setSidebarCalm({ mode: value })}
          >
            {SIDEBAR_CALM_MODES.map((option) => (
              <MenuRadioItem key={option} value={option} closeOnClick>
                <span className="flex items-center gap-2">
                  <CalmIcon mode={option} />
                  {SIDEBAR_CALM_LABELS[option]}
                  <MenuRadioItemIndicator className="ml-auto" />
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuCheckboxItem
            variant="switch"
            checked={machineNames}
            onCheckedChange={(checked) => setSidebarCalm({ machineNames: checked === true })}
          >
            Show machine names
          </MenuCheckboxItem>
        </MenuPopup>
      </Menu>
    </span>
  );
}
