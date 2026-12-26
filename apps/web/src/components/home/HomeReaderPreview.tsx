/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-reader): the preview of an Orca or super.engineering session. Home can't
// show its text or open it: Orca offers no link to a chat, and Orc reports no text.
import { EyeOffIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { hideSessionUntilChanged } from "./homeReader";
import { APP_LABEL, type ReaderRow } from "./homeReader.logic";
import { formatAgo } from "./homePage.logic";

export function HomeReaderPreview(props: {
  readonly row: ReaderRow;
  readonly nowMs: number;
  readonly onHide: () => void;
}) {
  const { session, needsYou } = props.row;
  const app = APP_LABEL[session.app];
  const ago = formatAgo(session.since, props.nowMs);
  const facts: Array<readonly [string, string]> = [
    ...(session.machine === undefined ? [] : [["Find it on", session.machine] as const]),
    ...(session.project === undefined ? [] : [["Workspace", session.project] as const]),
    ["Chat", session.title],
    ...(ago === ""
      ? []
      : [[needsYou ? "Waiting" : "Finished", ago === "now" ? "just now" : `${ago} ago`] as const]),
  ];
  return (
    <div
      className={cn("flex flex-col gap-3 p-4", props.row.dimmed && "opacity-70")}
      data-custom="home-reader-preview"
    >
      <div className="min-w-0">
        <h2 className="truncate text-base font-semibold">{session.title}</h2>
        <p className="truncate text-xs text-muted-foreground">
          {[app, session.project, session.machine].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div>
        <Button
          variant="outline"
          size="compact"
          onClick={() => {
            hideSessionUntilChanged(session);
            props.onHide();
            // The button leaves with its row; keep focus in the list instead of the page body.
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>('[data-inbox-row][aria-current="true"]')
                ?.focus({ preventScroll: true }),
            );
          }}
        >
          <EyeOffIcon />
          Hide until it changes
        </Button>
      </div>
      <div className="rounded-lg bg-muted/50 p-3 text-sm">
        <p>
          {needsYou
            ? `This chat is waiting for you in ${app}.`
            : "This chat finished and you haven’t looked at it."}{" "}
          Home can’t show its text or open it from here.
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 truncate">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
