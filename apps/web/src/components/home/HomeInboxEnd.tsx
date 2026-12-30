/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-cards): the page after the last card. It says what came of them and offers
// what is left.
import { CircleCheckIcon } from "lucide-react";

import { Button } from "../ui/button";
import { MenuShortcut } from "../ui/menu";
import { admitInboxArrivals, restartInboxCards, showInboxCards } from "./homeInboxPass";
import type { tallyPass } from "./homeInboxPass.logic";

export function HomeInboxEnd(props: {
  readonly tally: ReturnType<typeof tallyPass>;
  readonly arrivals: number;
}) {
  const { answered, snoozed, settled, kept, open, unread } = props.tally;
  const counts = [
    [answered, "answered"],
    [snoozed, "snoozed"],
    [settled, "settled"],
    [kept, "kept"],
    [open, "still open"],
  ] as const;
  const choices = [
    {
      count: open,
      text: open === 1 ? "Go to the open one" : `Go through the ${open} open ones`,
      act: () => restartInboxCards(false),
    },
    {
      count: unread,
      text: unread === 1 ? "Read the finished thread" : `Go through ${unread} finished threads`,
      act: () => restartInboxCards(true),
    },
    { count: props.arrivals, text: `Show ${props.arrivals} new`, act: () => admitInboxArrivals() },
  ].filter(({ count }) => count > 0);
  return (
    <div
      tabIndex={-1}
      data-card-focus=""
      data-custom="home-cards-end"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center outline-none"
    >
      {open === 0 ? (
        <CircleCheckIcon aria-hidden className="size-6 text-success-foreground" />
      ) : null}
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">That was the last one.</h2>
        <p className="text-sm text-muted-foreground tabular-nums empty:hidden">
          {counts.flatMap(([count, label]) => (count > 0 ? [`${count} ${label}`] : [])).join(" · ")}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {choices.map(({ text, act }, index) => (
          <Button
            key={text}
            size="compact"
            variant={index === 0 ? "default" : "outline"}
            onClick={act}
          >
            {text}
          </Button>
        ))}
        <Button
          size="compact"
          variant={choices.length === 0 ? "default" : "outline"}
          onClick={() => showInboxCards(false)}
        >
          Back to the list
          <MenuShortcut>Esc</MenuShortcut>
        </Button>
      </div>
    </div>
  );
}
