// custom: subscribe to one choice, including in a split or a hover card (tkstang/thread-icons)
import type { ThreadIcon as Choice } from "@tscode/shared/mobile-spaces/threadIcons";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { ProjectFavicon, ProjectIconGlyph } from "../ProjectFavicon";
import { hideBrokenPicture, useThreadIcon } from "./store";

export function ThreadGlyph({
  icon,
  className,
  tile = false,
}: {
  icon: Choice;
  className?: string | undefined;
  tile?: boolean | "small";
}) {
  if (icon.kind === "picture")
    return (
      <img
        src={icon.data}
        onError={() => hideBrokenPicture(icon.id)}
        alt=""
        draggable={false}
        className={cn(
          "shrink-0 object-cover",
          tile === "small" ? "rounded-lg" : tile ? "rounded-xl" : "rounded-sm",
          className,
        )}
      />
    );
  if (!tile) return <ProjectIconGlyph icon={icon} className={className ?? "size-4"} />;
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-xl text-white",
        tile === "small" && "rounded-lg",
        PROJECT_ICON_COLORS.find((c) => c.value === icon.color)?.swatchClassName,
        className,
      )}
    >
      {icon.kind === "emoji" ? (
        <span className={cn("leading-none", tile === "small" ? "text-base" : "text-2xl")}>
          {icon.emoji}
        </span>
      ) : (
        <ProjectIconGlyph
          icon={icon}
          className={cn("**:text-white!", tile === "small" ? "size-4" : "size-7")}
        />
      )}
    </span>
  );
}

export function ThreadIcon({
  threadKey,
  className,
  children,
}: {
  threadKey: string;
  className?: string | undefined;
  children?: ReactNode;
}) {
  const icon = useThreadIcon(threadKey);
  return icon ? <ThreadGlyph icon={icon} className={className} /> : (children ?? null);
}

export function ThreadFavicon({
  threadKey,
  ...props
}: ComponentProps<typeof ProjectFavicon> & { threadKey: string }) {
  return (
    <ThreadIcon threadKey={threadKey} className={props.className}>
      <ProjectFavicon {...props} />
    </ThreadIcon>
  );
}
