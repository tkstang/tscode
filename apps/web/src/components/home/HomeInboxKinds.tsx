/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-recaps): shows only blocked threads that need one kind of thing, as the
// buttons above the sidebar Inbox do (tkstang/needs-kinds). They are in the bar and all keep their
// place, so nothing moves when a thread says what it needs or the last of a kind is done.
import { NEED_KINDS, NEED_NAMES } from "@tscode/shared/mobile-spaces/replyNeeds.logic";

import { cn } from "../../lib/utils";
import { TopStatusIcon } from "../sidebar/SidebarThreadRow";
import { needsKind } from "./homeInbox.logic";
import { filterInbox } from "./homeInboxPass";
import type { InboxPass, PassView } from "./homeInboxPass.logic";
import { QUESTION_CARD } from "./homeStatusColors";

export function HomeInboxKinds(props: { readonly pass: InboxPass; readonly view: PassView }) {
  const chosen = props.pass.kind;
  const open = props.view.rows.filter(({ outcome }) => outcome === null);
  const kinds = NEED_KINDS.map((kind) => ({
    kind,
    count: open.filter(({ row }) => needsKind(row, kind)).length,
  }));
  const shown = chosen !== null || kinds.some(({ count }) => count > 0);
  return (
    <div
      role="group"
      aria-label="Show one kind"
      data-custom="home-inbox-kinds"
      className={cn("ms-1 flex min-w-0 gap-1 overflow-x-auto border-s ps-3", !shown && "invisible")}
    >
      {kinds.map(({ kind, count }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={chosen === kind}
          // The chosen one still works at none left, as the way back.
          disabled={count === 0 && chosen !== kind}
          onClick={() => filterInbox({ kind: chosen === kind ? null : kind })}
          className={cn(
            "flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-xs tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
            chosen === kind ? "border-foreground text-foreground" : "text-muted-foreground",
          )}
        >
          <span aria-hidden className={QUESTION_CARD.label}>
            <TopStatusIcon icon={kind} className="size-3" />
          </span>
          {NEED_NAMES[kind]} {count}
        </button>
      ))}
    </div>
  );
}
