import { NEEDS_INPUT_INDIGO } from "../Sidebar.logic";

export const QUESTION_CARD = {
  border: "border-indigo-500/40 dark:border-indigo-300/40",
  label: "text-indigo-600 dark:text-indigo-300",
} as const;

/** The empty circle of a read, open thread, as on a sidebar row. */
export const KEPT_MARK = "text-success-foreground/75";

export const STOPPED_CARD = {
  border: "border-destructive/40",
  label: "text-destructive-foreground",
} as const;

/** Indigo once anything asks a question, as on the Captains hat. */
export const needsYouBadge = (asksQuestion: boolean): string =>
  asksQuestion
    ? NEEDS_INPUT_INDIGO.badge
    : "bg-warning/8 text-warning-foreground dark:bg-warning/16";
