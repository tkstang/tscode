// Custom (tkstang/space-dots): how a Space looks when it is open, pointed at or listed.
import { CalendarClockIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { ProjectIconGlyph } from "../../ProjectFavicon";
import { AUTOMATIONS_SPACE_ID, type SidebarSpace } from "./sidebarSpaces.logic";
import { NEUTRAL_SPACE_COLOR } from "./spaceDots.logic";

/** Apple's emoji font leaves a quarter of its width empty after the glyph; this centers it. */
export const SpaceEmoji = (props: { readonly icon: string }) => (
  <span className="-me-1 text-base leading-none">{props.icon}</span>
);

/** Its icon, or its color as a dot. All has no Space record and reads neutral. */
export function SpaceFace(props: {
  readonly id: string;
  readonly space: SidebarSpace | undefined;
  readonly className?: string;
}) {
  const { id, space } = props;
  return (
    <span aria-hidden className={cn("grid place-items-center", props.className)}>
      {id === AUTOMATIONS_SPACE_ID ? (
        <CalendarClockIcon className="size-4 text-sidebar-muted-foreground" />
      ) : space?.icon?.kind === "emoji" ? (
        <SpaceEmoji icon={space.icon.emoji} />
      ) : space?.icon ? (
        <ProjectIconGlyph icon={space.icon} className="size-4" />
      ) : (
        <span
          className="size-[11px] rounded-full"
          style={{ backgroundColor: space?.color ?? NEUTRAL_SPACE_COLOR }}
        />
      )}
    </span>
  );
}
