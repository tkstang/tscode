// Custom (tkstang/sidebar-fold): section visibility on this device, independent of the filters.
import * as Schema from "effect/Schema";
import { useLocalStorage } from "~/hooks/useLocalStorage";

const Folded = Schema.Array(Schema.String);
const NONE: readonly string[] = [];

export function useSectionFolds(view: "threads" | "inbox" | "metas") {
  const [folded, setFolded] = useLocalStorage(`tkstang:sidebar:folded:${view}`, NONE, Folded);
  return {
    any: folded.length > 0,
    isOpen: (key: string) => !folded.includes(key),
    setOpen: (key: string, open: boolean) =>
      setFolded((keys) => (open ? keys.filter((id) => id !== key) : [...new Set([...keys, key])])),
  };
}
