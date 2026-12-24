import { NEEDS_INPUT_INDIGO } from "../Sidebar.logic";
import type { WaitingReason } from "./homePage.logic";

interface StatusColor {
  readonly dot: string;
  readonly badge: string;
}

const QUESTION: StatusColor = NEEDS_INPUT_INDIGO;
const WARNING: StatusColor = {
  dot: "bg-warning",
  badge: "bg-warning/8 text-warning-foreground dark:bg-warning/16",
};
const DONE: StatusColor = {
  dot: "bg-success",
  badge: "bg-success/8 text-success-foreground dark:bg-success/16",
};

/** Custom (tkstang/home-inbox): the colors `resolveThreadStatusPresentation` gives a sidebar row. */
export const WAITING_COLOR: Record<WaitingReason, StatusColor> = {
  approval: WARNING,
  input: QUESTION,
  blocked: QUESTION,
  request: {
    dot: "bg-guest",
    badge: "bg-guest/8 text-guest-foreground dark:bg-guest/16",
  },
  failed: {
    dot: "bg-destructive",
    badge: "bg-destructive/8 text-destructive-foreground dark:bg-destructive/16",
  },
  limited: WARNING,
  finished: DONE,
};

export const QUESTION_CARD = {
  border: "border-indigo-500/40 dark:border-indigo-300/40",
  label: "text-indigo-600 dark:text-indigo-300",
} as const;

export const WORKING_DOT = "bg-info";

/** The same for a session of another app, by what it waits for. */
export const readerColor = (kind: string): StatusColor =>
  kind === "finished" ? DONE : kind === "approval" ? WARNING : QUESTION;

/** Indigo once anything asks a question, as on the Captains hat. */
export const needsYouBadge = (asksQuestion: boolean): string =>
  asksQuestion ? QUESTION.badge : WARNING.badge;
