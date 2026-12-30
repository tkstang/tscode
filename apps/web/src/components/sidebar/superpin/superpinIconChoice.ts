// Custom (tkstang/superpin): which icon marks a superpin, saved on this device.
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export const SUPERPIN_ICONS = ["cape", "crown", "emblem", "solid"] as const;
export type SuperpinIconName = (typeof SUPERPIN_ICONS)[number];

const Saved = Schema.Literals(SUPERPIN_ICONS);

export const useSuperpinIcon = () => useLocalStorage("tscode:superpin-icon:v1", "cape", Saved);
