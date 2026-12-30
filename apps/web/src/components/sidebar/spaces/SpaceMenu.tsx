/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-dots): the pages of the Space drop-down.
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EllipsisIcon,
  LayersIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { availableSnoozes, runBulkSnooze } from "../bulk/bulkSnooze";
import { SnoozeMenuButton } from "../SidebarThreadRow";
import { SpaceSnoozeLine, changeSpaceSnooze } from "./SpaceSnooze";
import { useNeedSnoozes } from "./needSnoozeStore";

import { cn } from "~/lib/utils";
import { openSpaceInWindow } from "~/spaceWindowActions";
import { threadPopoutsSupported } from "~/threadPopoutStore";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { Button } from "../../ui/button";
import { DraftInput } from "../../ui/draft-input";
import { Separator } from "../../ui/separator";
import { Switch } from "../../ui/switch";
import type { SidebarSpace } from "./sidebarSpaces.logic";
import { useReplyAsksStore } from "~/replyAsks/replyAsksStore";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import { confirmRemoveSpace, makeSpacePermanent } from "./spaceActions";
import { moveSpaceBy, SPACE_COLORS, SPACE_ICONS } from "./spaceDots.logic";
import { SpaceDotChoices } from "./SpaceDotSettings";
import type { SpaceDotItem } from "./SpaceDots";
import { SpaceEmoji, SpaceFace } from "./SpaceFace";

export type SpaceMenuPage =
  | { readonly kind: "list" }
  | { readonly kind: "dots" }
  /** `naming` selects the name of a Space just made. */
  | { readonly kind: "space"; readonly id: string; readonly naming?: boolean };

/** Runs once per page, which is keyed: its first control, or a new Space's name, takes the focus. */
function focusPage(page: HTMLDivElement | null) {
  const target =
    page?.querySelector<HTMLElement>("[data-page-focus]") ??
    page?.querySelector<HTMLElement>("button");
  target?.focus({ preventScroll: true });
  if (target instanceof HTMLInputElement) target.select();
}

/** Up and Down move between rows, as in the menus this drop-down replaced. */
function moveBetweenRows(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[data-space-row]:not(:disabled)"),
  ];
  const index = rows.findIndex((row) => row === event.target);
  if (index < 0) return;
  event.preventDefault();
  rows[(index + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus();
}

export function SpaceMenuPageFrame(props: { readonly children: ReactNode }) {
  return (
    <div ref={focusPage} onKeyDown={moveBetweenRows} className="flex w-76 flex-col p-1">
      {props.children}
    </div>
  );
}

const ROW_CLASS_NAME =
  "flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm px-2 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent sm:min-h-7 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground";

function Row({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-space-row=""
      className={cn(ROW_CLASS_NAME, "disabled:pointer-events-none disabled:opacity-50", className)}
      {...props}
    />
  );
}

function SwitchRow(props: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <label className={ROW_CLASS_NAME}>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      <Switch
        checked={props.checked}
        onCheckedChange={(checked) => props.onChange(checked === true)}
      />
    </label>
  );
}

const Heading = (props: { readonly children: ReactNode }) => (
  <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{props.children}</div>
);

const Divider = () => <Separator className="my-1" />;

const BackRow = (props: { readonly label: string; readonly onClick: () => void }) => (
  <Row onClick={props.onClick} className="font-medium">
    <ChevronLeftIcon />
    {props.label}
  </Row>
);

export function SpaceListPage(props: {
  readonly items: readonly SpaceDotItem[];
  readonly activeId: string | null;
  readonly inbox?: boolean;
  readonly canSaveFilter: boolean;
  readonly onSelect: (id: string) => void;
  readonly onPage: (page: SpaceMenuPage) => void;
  readonly onNew: () => void;
  readonly onSaveFilter: () => void;
  readonly onAddUnspaced: () => void;
  readonly onManage: () => void;
}) {
  const needsInputEverySpace = useSidebarSpacesStore((state) => state.needsInputEverySpace);
  const blockedEverySpace = useSidebarSpacesStore((state) => state.blockedEverySpace);
  const blockedShown = useReplyAsksStore((state) => state.shown);
  const setFilter = useSidebarSpacesStore((state) => state.setFilter);
  const row = (item: SpaceDotItem) => {
    const open = item.id === props.activeId;
    return (
      <div key={item.id} className={cn("flex items-center rounded-sm", open && "bg-accent")}>
        <Row
          aria-pressed={open}
          onClick={() => props.onSelect(item.id)}
          {...(open ? { "data-page-focus": "" } : {})}
        >
          <SpaceFace id={item.id} space={item.space} className="w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate" dir="auto">
            {item.name}
          </span>
          {item.needsInput > 0 ? (
            <span
              className={cn(
                "inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-2xs font-semibold tabular-nums",
                NEEDS_INPUT_INDIGO.badge,
              )}
            >
              {item.needsInput}
              <span className="sr-only">{item.needsInput === 1 ? " needs you" : " need you"}</span>
            </span>
          ) : null}
        </Row>
        {item.space ? (
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={`${item.name} options`}
            onClick={() => props.onPage({ kind: "space", id: item.id })}
          >
            <EllipsisIcon />
          </Button>
        ) : (
          <span className="w-7 shrink-0 sm:w-6" />
        )}
      </div>
    );
  };
  const temporary = props.items.filter((item) => item.space?.temporary);
  return (
    <SpaceMenuPageFrame>
      {props.items.filter((item) => !item.space?.temporary).map(row)}
      {temporary.length > 0 ? (
        <>
          <Heading>Temporary</Heading>
          {temporary.map(row)}
        </>
      ) : null}
      <Divider />
      <Row onClick={props.onNew}>
        <PlusIcon />
        New Space…
      </Row>
      {props.canSaveFilter ? (
        <Row onClick={props.onSaveFilter}>
          <PlusIcon />
          Save project filter as Space…
        </Row>
      ) : null}
      {props.items.some((item) => item.space?.rest) ? null : (
        <Row onClick={props.onAddUnspaced}>
          <PlusIcon />
          Add Unspaced
        </Row>
      )}
      <Row onClick={props.onManage}>
        <LayersIcon />
        Manage Spaces…
      </Row>
      <Divider />
      {props.inbox ? null : (
        <>
          <SwitchRow
            label="Needs you from all Spaces"
            checked={needsInputEverySpace}
            onChange={(checked) => setFilter("needsInputEverySpace", checked)}
          />
          {blockedShown ? (
            <SwitchRow
              label="Blocked from all Spaces"
              checked={blockedEverySpace}
              onChange={(checked) => setFilter("blockedEverySpace", checked)}
            />
          ) : null}
        </>
      )}
      <Row onClick={() => props.onPage({ kind: "dots" })}>
        <span className="flex-1">Dots</span>
        <ChevronRightIcon />
      </Row>
    </SpaceMenuPageFrame>
  );
}

export function SpaceDotsPage(props: { readonly onBack: () => void }) {
  const swipeEnabled = useSidebarSpacesStore((state) => state.swipeEnabled);
  const setSwipeEnabled = useSidebarSpacesStore((state) => state.setSwipeEnabled);
  return (
    <SpaceMenuPageFrame>
      <BackRow label="Dots" onClick={props.onBack} />
      <div className="px-2 py-1">
        <SpaceDotChoices />
      </div>
      <Divider />
      <SwitchRow label="Swipe to switch Spaces" checked={swipeEnabled} onChange={setSwipeEnabled} />
    </SpaceMenuPageFrame>
  );
}

function LookCell(props: {
  readonly label: string;
  readonly picked: boolean;
  readonly onPick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.picked}
      onClick={props.onPick}
      className={cn(
        "grid size-8 cursor-pointer place-items-center rounded-md text-base outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.picked && "ring-2 ring-primary ring-inset",
      )}
    >
      {props.children}
    </button>
  );
}

export function SpaceOptionsPage(props: {
  readonly space: SidebarSpace;
  readonly naming: boolean;
  /** Saves the sidebar's Custom filter into this Space; null when there is none to save. */
  readonly onSaveFilter: (() => void) | null;
  readonly onMoreIcons: () => void;
  readonly onBack: () => void;
  readonly onClose: () => void;
}) {
  const { space, onClose } = props;
  const store = useSidebarSpacesStore();
  const emoji = space.icon?.kind === "emoji" ? space.icon.emoji : null;
  /** An icon from the picker, which the cells below don't have. */
  const ownIcon = space.icon !== undefined && !SPACE_ICONS.some((icon) => icon === emoji);
  const move = (direction: -1 | 1, label: string) => (
    <Row
      disabled={moveSpaceBy(store.spaces, space.id, direction) === null}
      onClick={() => store.moveSpace(space.id, direction)}
    >
      {label}
    </Row>
  );
  return (
    <SpaceMenuPageFrame>
      <BackRow label="All Spaces" onClick={props.onBack} />
      <div className="px-1 py-1">
        <DraftInput
          size="sm"
          aria-label="Space name"
          value={space.name}
          onCommit={(name) => store.renameSpace(space.id, name)}
          {...(props.naming ? { "data-page-focus": "" } : {})}
        />
      </div>
      <Heading>Icon</Heading>
      <div className="flex flex-wrap px-1">
        <LookCell
          label="No icon"
          picked={space.icon === undefined}
          onPick={() => store.setSpaceLook(space.id, { color: space.color })}
        >
          <XIcon className="size-3.5 text-muted-foreground" />
        </LookCell>
        {SPACE_ICONS.map((icon) => (
          <LookCell
            key={icon}
            label={icon}
            picked={emoji === icon}
            onPick={() =>
              store.setSpaceLook(space.id, { ...space, icon: { kind: "emoji", emoji: icon } })
            }
          >
            <SpaceEmoji icon={icon} />
          </LookCell>
        ))}
      </div>
      <Row onClick={props.onMoreIcons}>
        <span className="flex-1">More icons…</span>
        {ownIcon ? <SpaceFace id={space.id} space={space} /> : null}
      </Row>
      <Heading>Color, used when there's no icon</Heading>
      <div className="flex flex-wrap px-1">
        {SPACE_COLORS.map(({ name, value }) => (
          <LookCell
            key={value}
            label={name}
            picked={space.color === value}
            onPick={() => store.setSpaceLook(space.id, { color: value })}
          >
            <span className="size-3.5 rounded-full" style={{ backgroundColor: value }} />
          </LookCell>
        ))}
      </div>
      <Divider />
      {space.temporary ? (
        <>
          {store.temporaryDots === "always" ? null : (
            <SwitchRow
              label="Keep a dot"
              checked={space.keepDot === true}
              onChange={(checked) => store.setKeepDot(space.id, checked)}
            />
          )}
          <Row onClick={() => makeSpacePermanent(space.id)}>Make permanent</Row>
        </>
      ) : null}
      {space.temporary ? null : <SnoozeSpace space={space} onClose={onClose} />}
      <UnsnoozeNeeds id={space.id} onClose={onClose} />
      {/* custom: desktop only, like thread pop-outs (tkstang/space-window) */}
      {threadPopoutsSupported ? (
        <Row
          onClick={() => {
            onClose();
            openSpaceInWindow(space.id);
          }}
        >
          Open in new window
        </Row>
      ) : null}
      {move(-1, "Move left")}
      {move(1, "Move right")}
      {props.onSaveFilter ? (
        <Row onClick={props.onSaveFilter}>Save filter into this Space</Row>
      ) : null}
      <Row
        className="text-destructive-foreground"
        onClick={() => {
          onClose();
          void confirmRemoveSpace(space);
        }}
      >
        Remove Space…
      </Row>
    </SpaceMenuPageFrame>
  );
}

function UnsnoozeNeeds({ id, onClose }: { id: string; onClose: () => void }) {
  const [enabled] = useState(() => availableSnoozes({ kind: "space", id }).release);
  return (
    <Row
      disabled={!enabled}
      onClick={() => {
        onClose();
        void runBulkSnooze({ kind: "space", id }, "release");
      }}
    >
      Unsnooze all needs you
    </Row>
  );
}
function SnoozeSpace({ space, onClose }: { space: SidebarSpace; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const primary = usePrimaryEnvironmentId();
  const format = useClientSettings((s) => s.timestampFormat);
  const until = useNeedSnoozes((state) => state.active.get(space.id));
  const entry = useNeedSnoozes((state) => state.document.entries["space:" + space.id]);
  if (until) return <SpaceSnoozeLine id={space.id} onClose={onClose} />;
  return (
    <SnoozeMenuButton
      label="Snooze Space"
      failureTitle="Could not snooze Space"
      trigger={{ render: <Row /> }}
      triggerContent={
        <>
          <span className="flex-1">Snooze Space</span>
          <ChevronRightIcon />
        </>
      }
      open={open}
      onOpenChange={setOpen}
      onDismissWoke={null}
      environmentId={primary}
      timestampFormat={format}
      onSnooze={({ snoozedUntil }) => {
        onClose();
        changeSpaceSnooze(space.id, Date.parse(snoozedUntil), entry);
      }}
    />
  );
}
