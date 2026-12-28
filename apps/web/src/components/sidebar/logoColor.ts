// Custom (tkstang/header-logo): the color of the TS logo in the sidebar's header, saved on this device.
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export const LOGO_COLORS = ["green", "text"] as const;

const Saved = Schema.Literals(LOGO_COLORS);

export const useLogoColor = () => useLocalStorage("tscode:logo-color:v1", "green", Saved);
