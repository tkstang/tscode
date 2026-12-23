// Custom (tkstang/space-dots): how a Space looks when it is open, pointed at or listed.
import { CalendarClockIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { ProjectIconGlyph } from "../../ProjectFavicon";
import { AUTOMATIONS_SPACE_ID, type SidebarSpace } from "./sidebarSpaces.logic";
import { NEUTRAL_SPACE_COLOR } from "./spaceDots.logic";

/** Apple's emoji font leaves a quarter of its width empty after the glyph; this centers it. */
export const SpaceEmoji = (props: { readonly icon: string; readonly small?: boolean }) => (
  <span className={cn("leading-none", props.small ? "-me-[3px] text-xs" : "-me-1 text-base")}>
    {props.icon}
  </span>
);

/** Its icon, or its color as a dot. All has no Space record and reads neutral. */
export function SpaceFace(props: {
  readonly id: string;
  readonly space: SidebarSpace | undefined;
  /** Among the dots, where it is only a little larger than they are. */
  readonly small?: boolean;
  readonly className?: string;
}) {
  const { id, space, small = false } = props;
  const size = small ? "size-3" : "size-4";
  return (
    <span aria-hidden className={cn("grid place-items-center", props.className)}>
      {id === AUTOMATIONS_SPACE_ID ? (
        <CalendarClockIcon className={cn(size, "text-sidebar-muted-foreground")} />
      ) : space?.icon?.kind === "emoji" ? (
        <SpaceEmoji icon={space.icon.emoji} small={small} />
      ) : space?.icon ? (
        <ProjectIconGlyph icon={space.icon} className={size} />
      ) : (
        <span
          className={cn("rounded-full", small ? "size-2" : "size-[11px]")}
          style={{ backgroundColor: space?.color ?? NEUTRAL_SPACE_COLOR }}
        />
      )}
    </span>
  );
}
