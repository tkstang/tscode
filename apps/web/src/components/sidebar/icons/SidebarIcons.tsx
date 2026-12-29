/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/sidebar-icons): the footer's icons in the user's order, with the rest in More.
import { EllipsisIcon } from "lucide-react";
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useState,
} from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Menu, MenuCheckboxItem, MenuItem, MenuPopup, MenuTrigger } from "../../ui/menu";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../../ui/sidebar";
import { useSidebarHost } from "../sidebarHost";
import { useSidebarViewStore } from "../sidebarViewStore";
import { placeIcons, type SidebarIconId } from "./sidebarIcons.logic";
import { useAvailableSidebarIcons, useSidebarIconArrangement } from "./sidebarIconsStore";

/** A count, or a dot in the color of this class. */
type SidebarIconMark = { readonly count: number } | { readonly dot: string };

export interface SidebarIconProps {
  readonly id: SidebarIconId;
  readonly icon: ReactNode;
  /** Its name in More. */
  readonly name: string;
  /** The accessible name, where it says more than the name. */
  readonly label?: string;
  readonly tooltip?: string;
  readonly mark?: SidebarIconMark | null | undefined;
  /** Only for an icon that turns something on and off. The sidebar views know their own. */
  readonly pressed?: boolean;
  /** Draws it selected, where that differs from pressed. */
  readonly active?: boolean;
  readonly onClick: () => void;
}

const VIEWS: ReadonlySet<SidebarIconId> = new Set(["inbox", "captains", "metas", "superpins"]);
/** The footer container's width up to which it drops icons. The same as `@max-[14.5rem]`. */
const NARROW_REM = 14.5;

/** One icon as data: SidebarIconRow reads these props to draw it in the bar or in More. */
export function SidebarIcon(props: SidebarIconProps & { readonly className?: string | undefined }) {
  const { id, name, label = name, mark } = props;
  const view = useSidebarViewStore((state) => state.view);
  const pressed = VIEWS.has(id) ? view === id : props.pressed;
  return (
    // Shrinks only when the footer row runs out of room.
    <SidebarMenuItem className={cn("min-w-0 *:max-w-full", props.className)}>
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={label}
            aria-pressed={pressed}
            data-custom={`sidebar-${id}-button`}
            isActive={props.active ?? pressed ?? false}
            onClick={props.onClick}
            size="icon"
          >
            {props.icon}
            {!mark ? null : "count" in mark ? (
              <CountMark count={mark.count} className="absolute -top-0.5 right-0" />
            ) : (
              <DotMark
                className={cn("absolute", VIEWS.has(id) ? "right-0.5 top-0.5" : "right-1 top-1")}
                color={mark.dot}
              />
            )}
          </SidebarMenuButton>
        }
        label={props.tooltip ?? label}
      />
    </SidebarMenuItem>
  );
}

function CountMark({ count, className }: { readonly count: number; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-3.5 min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-3xs font-medium leading-none tabular-nums text-primary-foreground ring-1 ring-sidebar",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function DotMark({ color, className }: { readonly color: string; readonly className?: string }) {
  return (
    <span aria-hidden className={cn("size-2 rounded-full ring-2 ring-sidebar", color, className)} />
  );
}

/** Draws its SidebarIcon children in the saved order. Any other child, such as one T3 adds, comes last. */
export function SidebarIconRow({ children }: { readonly children: ReactNode }) {
  const { arrangement } = useSidebarIconArrangement();
  const [narrow, setNarrow] = useState(false);
  const icons = new Map<SidebarIconId, SidebarIconProps>();
  const others: ReactNode[] = [];
  for (const child of Children.toArray(children)) {
    if (isValidElement(child) && child.type === SidebarIcon) {
      const { props } = child as ReactElement<SidebarIconProps>;
      icons.set(props.id, props);
    } else others.push(child);
  }
  const usesMore = arrangement.more.length > 0;
  const { bar, more } = placeIcons(arrangement, new Set(icons.keys()), usesMore && narrow);
  useReportAvailable([...icons.keys()]);

  const watchWidth = (item: HTMLLIElement) => {
    const footer = item.closest<HTMLElement>("[data-sidebar=footer]");
    if (!footer) return;
    return observeResize(footer, ([entry]) => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (entry) setNarrow(entry.contentRect.width <= NARROW_REM * rem);
    });
  };

  return (
    <>
      {bar.map((id) => (
        <SidebarIcon
          key={id}
          {...icons.get(id)!}
          // Makes room for the fork's buttons while More isn't used; the command palette opens both.
          className={
            !usesMore && (id === "wrapped" || (id === "usage" && icons.has("metas")))
              ? "@max-[14.5rem]:hidden"
              : undefined
          }
        />
      ))}
      {others}
      {more.length > 0 ? <MoreButton icons={more.map((id) => icons.get(id)!)} /> : null}
      {usesMore ? <li hidden ref={watchWidth} /> : null}
    </>
  );
}

function useReportAvailable(ids: readonly SidebarIconId[]) {
  // A Space window has fewer icons than the sidebar that Settings is about.
  const key = useSidebarHost()?.fixedSpace ? null : ids.join();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Settings lists icons this mounted footer resolved from live data
  useEffect(() => {
    if (key === null) return;
    useAvailableSidebarIcons.setState({
      available: new Set(key.split(",") as SidebarIconId[]),
    });
  }, [key]);
}

function MoreButton({ icons }: { readonly icons: readonly SidebarIconProps[] }) {
  const view = useSidebarViewStore((state) => state.view);
  const isPressed = (icon: SidebarIconProps) =>
    VIEWS.has(icon.id) ? view === icon.id : icon.pressed;
  const marked = icons.filter((icon) => icon.mark);
  const mark = marked[0]?.mark;
  const label = ["More", ...marked.map((icon) => icon.label ?? icon.name)].join(", ");
  return (
    <SidebarMenuItem className="min-w-0 *:max-w-full">
      <Menu>
        <SharedTooltipTrigger
          render={
            <MenuTrigger
              render={
                <SidebarMenuButton
                  aria-label={label}
                  data-custom="sidebar-more-button"
                  isActive={icons.some(isPressed)}
                  size="icon"
                />
              }
            />
          }
          label="More"
        >
          <EllipsisIcon />
          {mark ? (
            <DotMark
              className="absolute right-1 top-1"
              color={"dot" in mark ? mark.dot : "bg-primary"}
            />
          ) : null}
        </SharedTooltipTrigger>
        <MenuPopup side="top" align="start">
          {icons.map((icon) => {
            const pressed = isPressed(icon);
            const content = (
              <span className="flex min-w-0 items-center gap-2">
                <span className="grid shrink-0 text-muted-foreground [&>svg]:size-4">
                  {icon.icon}
                </span>
                <span className="truncate">{icon.name}</span>
                {!icon.mark ? null : "count" in icon.mark ? (
                  <CountMark count={icon.mark.count} />
                ) : (
                  <DotMark color={icon.mark.dot} />
                )}
              </span>
            );
            return pressed === undefined ? (
              <MenuItem key={icon.id} aria-label={icon.label} onClick={icon.onClick}>
                {content}
              </MenuItem>
            ) : (
              <MenuCheckboxItem
                key={icon.id}
                aria-label={icon.label}
                checked={pressed}
                closeOnClick
                indicatorPlacement="end"
                onClick={icon.onClick}
              >
                {content}
              </MenuCheckboxItem>
            );
          })}
        </MenuPopup>
      </Menu>
    </SidebarMenuItem>
  );
}
