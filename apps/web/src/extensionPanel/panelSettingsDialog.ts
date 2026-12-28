import { create } from "zustand";

/** Opened from the panel's buttons and from the notices that need a setting changed. */
export const usePanelSettingsDialog = create<{ readonly open: boolean }>(() => ({ open: false }));
