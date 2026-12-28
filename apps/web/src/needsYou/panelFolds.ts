// Custom (tkstang/needs-you-panel): which threads' panels the user folded or opened, on this device.
import { create } from "zustand";

const FOLDS_KEY = "tkstang:needs-you:folds:v1";
const MAX_FOLDS = 300;

type Folds = Readonly<Record<string, boolean>>;

function read(): Folds {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(FOLDS_KEY) ?? "{}");
    if (typeof value !== "object" || value === null) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
      ),
    );
  } catch {
    return {};
  }
}

/** A thread without a choice starts as its device does: open on a computer, folded on a phone. */
export const usePanelFolds = create<{ readonly folds: Folds }>(() => ({ folds: read() }));

export function setPanelFolded(key: string, folded: boolean): void {
  const rest = Object.entries({ ...usePanelFolds.getState().folds, ...read() }).filter(
    ([other]) => other !== key,
  );
  const folds = Object.fromEntries([...rest, [key, folded] as const].slice(-MAX_FOLDS));
  usePanelFolds.setState({ folds });
  try {
    window.localStorage.setItem(FOLDS_KEY, JSON.stringify(folds));
  } catch {
    // The choice still holds until reload.
  }
}
