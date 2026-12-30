// custom: one measured block above Pinned (tkstang/captains-section)
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { type ComponentPropsWithRef, type ReactNode, useState } from "react";
import { cn } from "~/lib/utils";
import { NEEDS_INPUT_INDIGO } from "../../Sidebar.logic";
import { ThreadHoverCardTrigger } from "../../ThreadHoverCard";
import { HiddenRowMarker } from "../spaces/HiddenRowMarker";
import { SortableSidebarMarker } from "../SidebarListMarkers";
// custom: thread icon overrides (tkstang/thread-icons)
import { ThreadGlyph } from "../../threadIcons/ThreadIcon";
import { useThreadIcon } from "../../threadIcons/store";
import { HatIcon } from "./CaptainsHat";
import { captainName, type CaptainTileState } from "./captains.logic";
import { useCaptainNames } from "./useSidebarTeams";

export function CaptainsSection(props: {
  readonly captains: readonly EnvironmentThreadShell[];
  readonly row: (thread: EnvironmentThreadShell) => ReactNode;
}) {
  const [names] = useCaptainNames();
  const columns = props.captains.length > 5 ? 4 : 5;
  const gap = names ? "0.25rem" : "0.125rem";
  return (
    <SortableSidebarMarker
      marker="captains"
      data-testid="sidebar-captains-section"
      className="mx-1 mb-1.5 border-b border-sidebar-border pb-3"
    >
      <ul
        className={cn("grid", names ? "-mx-1 gap-1" : "gap-0.5 [&_[data-captain-name]]:hidden")}
        style={{
          maxWidth: names ? undefined : `${columns * 3.5}rem`,
          gridTemplateColumns: `repeat(auto-fill, minmax(max(3.25rem, calc((100% + ${gap}) / ${columns} - ${gap})), 1fr))`,
        }}
      >
        {props.captains.map(props.row)}
      </ul>
    </SortableSidebarMarker>
  );
}

export function CaptainPicture({
  captain,
  color,
  threadKey,
  small = false,
}: {
  captain: EnvironmentThreadShell | undefined;
  color: string;
  threadKey: string;
  small?: boolean;
}) {
  const icon = useThreadIcon(threadKey);
  return (
    <span
      className={cn(
        "grid size-full place-items-center rounded-xl text-white",
        small && "rounded-lg",
        !icon && color,
        captain && isThreadWorking(captain) && "ring-2 ring-info ring-offset-2 ring-offset-sidebar",
      )}
    >
      {icon ? (
        <ThreadGlyph icon={icon} className="size-full" tile={small ? "small" : true} />
      ) : (
        <HatIcon className="size-7" />
      )}
    </span>
  );
}

export function CaptainTile(
  props: CaptainTileState & {
    readonly thread: EnvironmentThreadShell;
    readonly rowKey: string;
    readonly trigger: ComponentPropsWithRef<"div">;
    readonly filteredHidden: boolean | undefined;
    readonly fileDragOver: boolean;
    readonly selected: boolean;
    readonly unread: boolean;
    readonly tooltip: ReactNode;
    readonly rename: ReactNode;
    readonly hint: ReactNode;
  },
) {
  const { thread, tileWaiting: count, tileMates: mates } = props;
  const name = captainName(thread.title);
  // Like an ordinary row's card, open beside the sidebar. A card immediately
  // beside a tile would steal clicks and crew drops from its neighbors.
  const [offset, setOffset] = useState(4);
  const placeCard = (node: HTMLElement) => {
    const sidebar = node.closest("[data-app-sidebar]");
    if (sidebar)
      setOffset(
        Math.max(4, sidebar.getBoundingClientRect().right - node.getBoundingClientRect().right + 4),
      );
  };
  const summary = `${count} ${count === 1 ? "needs" : "need"} you · ${mates} ${mates === 1 ? "mate" : "mates"}`;
  return (
    <li
      data-thread-item={props.rowKey}
      data-sidebar-section="captains"
      data-hidden={props.filteredHidden ? "true" : undefined}
      className={cn("flex min-w-0", props.filteredHidden && "opacity-45")}
    >
      <ThreadHoverCardTrigger
        disabled={!!props.rename}
        sideOffset={offset}
        selectable
        card={
          <>
            {props.tooltip}
            <div className="px-1 pb-1 text-xs text-muted-foreground">{summary}</div>
          </>
        }
        render={
          <div
            {...props.trigger}
            onPointerEnter={(event) => {
              placeCard(event.currentTarget);
              props.trigger.onPointerEnter?.(event);
            }}
            onFocus={(event) => placeCard(event.currentTarget)}
            role="button"
            tabIndex={0}
            data-sidebar-row={props.rowKey}
            data-captain-tile=""
            data-captain-waiting={count > 0 ? "" : undefined}
            aria-label={`${props.trigger["aria-label"]}, ${summary}${props.filteredHidden ? ", hidden" : ""}`}
            className={cn(
              "relative flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1.75 rounded-xl px-0.5 pt-2 pb-1.5 text-sidebar-foreground hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
              props.trigger["aria-current"] === "page" &&
                "bg-sidebar-row-active ring-1 ring-inset ring-sidebar-border/70",
              props.selected && "bg-sidebar-row-selected ring-1 ring-inset ring-primary/60",
              props.fileDragOver && "ring-1 ring-inset ring-primary/70",
              props.fileDragOver &&
                !props.selected &&
                !props.trigger["aria-current"] &&
                "bg-sidebar-row-hover",
              props.tileUnavailable && !props.filteredHidden && "opacity-50",
            )}
          />
        }
      >
        <span className="relative block size-11 shrink-0">
          <CaptainPicture captain={thread} color={props.tileColor} threadKey={props.rowKey} />
          {count > 0 ? (
            <span
              className={cn(
                "absolute -end-1.5 -top-1.5 z-10 h-4.75 min-w-4.75 rounded-full px-1 text-center text-xs leading-4.75 font-semibold text-white tabular-nums ring-2 ring-sidebar",
                props.tileOnlyApprovals
                  ? "bg-warning text-black"
                  : [NEEDS_INPUT_INDIGO.dot, "dark:text-black"],
              )}
            >
              {count}
            </span>
          ) : props.unread ? (
            <span className="absolute -end-0.75 -top-0.75 size-2.75 rounded-full bg-success ring-2 ring-sidebar" />
          ) : null}
          {props.hint && (
            <span className="absolute inset-x-0 bottom-0 flex justify-center">{props.hint}</span>
          )}
        </span>
        {props.rename ?? (
          <span
            data-captain-name=""
            dir="auto"
            className={cn(
              "line-clamp-2 max-w-[calc(100%+0.25rem)] text-center leading-tight font-medium text-ellipsis wrap-normal",
              /^\S{9,}$/u.test(name) ? "text-3xs tracking-tighter" : "text-2xs tracking-tight",
            )}
          >
            {name}
          </span>
        )}
        {props.filteredHidden && <HiddenRowMarker />}
      </ThreadHoverCardTrigger>
    </li>
  );
}
