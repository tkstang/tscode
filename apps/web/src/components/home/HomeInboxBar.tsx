/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/inbox-list): the bar above the Inbox: what is left by kind, what came in since,
// and the way to everything that isn't on the work list.
import { useNavigate } from "@tanstack/react-router";
import { ChevronDownIcon, GalleryHorizontalIcon, ListIcon } from "lucide-react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import { cn } from "../../lib/utils";
import { TopStatusIcon } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "../ui/menu";
import { HomeInboxKinds } from "./HomeInboxKinds";
import type { InboxPass, PassView } from "./homeInboxPass.logic";
import {
  admitInboxArrivals,
  jumpInInbox,
  openInboxSide,
  setDoneUnfolded,
  showInboxCards,
  useDoneUnfolded,
} from "./homeInboxPass";
import { QUESTION_CARD } from "./homeStatusColors";

export function HomeInboxBar(props: {
  readonly pass: InboxPass;
  readonly view: PassView;
  readonly appsGroup: boolean;
}) {
  const navigate = useNavigate();
  const { here, arrivals, sides } = props.view;
  const { unfolded } = useDoneUnfolded();
  const total = here.needs + here.stopped + here.results + here.apps;
  const count = (id: (typeof sides)[number]["id"]) =>
    sides.find((side) => side.id === id)?.count ?? 0;
  return (
    <div
      className="flex min-h-11 shrink-0 items-center gap-1 overflow-x-auto border-b px-3 py-1.5"
      data-custom="inbox-bar"
    >
      <span className="shrink-0 pe-2 text-sm font-semibold tabular-nums">{total} here</span>
      <Kind
        count={here.needs}
        label={here.needs === 1 ? "needs you" : "need you"}
        onClick={() => jumpInInbox("needs")}
      >
        <TopStatusIcon icon="input" className={QUESTION_CARD.label} />
      </Kind>
      <Kind count={here.stopped} label="stopped" onClick={() => jumpInInbox("stopped")}>
        <TopStatusIcon icon="failed" className="text-error-foreground" />
      </Kind>
      <Kind count={here.results} label="unread" onClick={() => jumpInInbox("results")}>
        <TopStatusIcon icon="done" className="text-success-foreground" />
      </Kind>
      <HomeInboxKinds pass={props.pass} view={props.view} />
      <span className="flex-1" />
      {/* Its place is always there, so nothing moves when work comes in. */}
      <span
        className={cn("shrink-0", arrivals.length === 0 && "invisible")}
        aria-live="polite"
        data-custom="inbox-arrivals"
      >
        <Button size="compact" onClick={() => admitInboxArrivals()}>
          {arrivals.length} new
        </Button>
      </span>
      <Kind count={count("working")} label="working" onClick={() => openInboxSide("working")}>
        <TopStatusIcon icon="working" className="text-info-foreground" />
      </Kind>
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="compact" />}>
          More
          <ChevronDownIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem disabled={count("snoozed") === 0} onClick={() => openInboxSide("snoozed")}>
            Snoozed
            <MenuItemDetail>{count("snoozed")}</MenuItemDetail>
          </MenuItem>
          <MenuItem onClick={() => void navigate({ to: "/home/snooze" })}>Manage snoozes</MenuItem>
          <MenuItem disabled={count("kept") === 0} onClick={() => openInboxSide("kept")}>
            Kept
            <MenuItemDetail>{count("kept")}</MenuItemDetail>
          </MenuItem>
          {props.appsGroup ? (
            <MenuItem disabled={here.apps === 0} onClick={() => jumpInInbox("apps")}>
              Other apps
              <MenuItemDetail>{here.apps}</MenuItemDetail>
            </MenuItem>
          ) : null}
          <MenuSeparator />
          <MenuCheckboxItem
            checked={!unfolded}
            onCheckedChange={(checked) => setDoneUnfolded(!checked)}
          >
            Fold finished rows when I come back
          </MenuCheckboxItem>
        </MenuPopup>
      </Menu>
      {/* custom: one card at a time, without the list (tkstang/home-cards) */}
      <Button
        variant="ghost"
        size="compact"
        onClick={() => {
          flushSync(() => showInboxCards(!props.pass.full));
          // Else ⏎ would press this button again instead of opening the thread.
          document
            .querySelector<HTMLElement>("[data-inbox-card]:not([inert]) [data-card-focus]")
            ?.focus({ preventScroll: true });
        }}
      >
        {props.pass.full ? <ListIcon /> : <GalleryHorizontalIcon />}
        {props.pass.full ? "List" : "Cards"}
        {props.pass.full ? <MenuShortcut>Esc</MenuShortcut> : null}
      </Button>
    </div>
  );
}

function Kind(props: {
  readonly count: number;
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button variant="ghost" size="compact" disabled={props.count === 0} onClick={props.onClick}>
      {props.children}
      <span className="tabular-nums">
        {props.count} {props.label}
      </span>
    </Button>
  );
}
