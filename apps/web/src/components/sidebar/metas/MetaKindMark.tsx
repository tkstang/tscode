/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/meta-kind-icons): what kind of Meta a thread leads, as an icon or a word. The Metas
// plugin for Obsidian uses the same icons. See metas-view.md in the maintainer docs.
import {
  KIND_NAMES,
  type KindPlace,
  kindWords,
  leadKinds,
  type MetaKind,
  titleWithoutKind,
} from "@tscode/shared/metas-view";
import { InfinityIcon, LayersIcon, type LucideIcon, RocketIcon, TargetIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
// custom: thread icon overrides (tkstang/thread-icons)
import { ThreadGlyph } from "../../threadIcons/ThreadIcon";
import { useThreadIcon } from "../../threadIcons/store";
import { ProjectFavicon } from "../../ProjectFavicon";
import { useStore } from "zustand";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import type { Index } from "../../metas/contract";
import { useReader } from "../../metas/reader";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { type KindIconSize, useMetasViewStore } from "./metasViewStore";

// custom: a captain also wears a hat when its title has no mark (tkstang/captain-team)
import { useCaptainTeams } from "~/needsYou/captainTeams";
import { isCaptain } from "../captains/captains.logic";
import { HatIcon } from "../captains/CaptainsHat";

const ICONS: Readonly<Record<MetaKind, LucideIcon>> = {
  portfolio: LayersIcon,
  area: InfinityIcon,
  project: TargetIcon,
  mission: RocketIcon,
};
const SIZES: Readonly<Record<KindIconSize, string>> = {
  small: "size-3",
  medium: "size-3.5",
  large: "size-4.5",
};

// Every row asks, so each index is walked once.
const kindsByIndex = new WeakMap<Index, ReturnType<typeof leadKinds>>();
function kindsOf(index: Index) {
  const known = kindsByIndex.get(index);
  if (known) return known;
  const kinds = leadKinds(index);
  kindsByIndex.set(index, kinds);
  return kinds;
}

/** The kind of the open Meta this thread leads. */
function useLeadMetaKind(threadKey: string): MetaKind | undefined {
  const index = useReader((state) => state.index);
  return useStore(index.store, ({ data }) => (data ? kindsOf(data).get(threadKey) : undefined));
}

/** A row's title with the kind of Meta its thread leads. The thread's own title stays as it is. */
export function useKindTitle(
  threadKey: string,
  title: string,
  iconProject: EnvironmentProject | null,
) {
  const captain = useCaptainTeams(({ teams }) => isCaptain(threadKey, title, teams));
  // custom: the hat takes the No project slot, even with a custom project icon.
  // When the slot is hidden, keep it by the title (tkstang/captains-section).
  const icon = useThreadIcon(threadKey);
  const hatAsIcon = captain && !icon && iconProject?.isScratch === true;
  const hatByTitle = captain && !icon && !hatAsIcon;
  const iconByTitle = !iconProject ? icon : null;
  const leads = useLeadMetaKind(threadKey);
  const label = useMetasViewStore((state) => state.kindLabel);
  const kind = label === "none" ? undefined : leads;
  const text = kind ? titleWithoutKind(title, kind) : title;
  return {
    icon,
    iconByTitle,
    hatAsIcon,
    hatByTitle,
    kind,
    text,
    /** For a screen reader, which hears the row's label in place of what is in it. */
    spoken: [text, kind && KIND_NAMES[kind], captain && "Captain"].filter(Boolean).join(", "),
    hasIcon: !!iconByTitle || hatByTitle || (kind !== undefined && label === "icon"),
  };
}
type KindTitle = ReturnType<typeof useKindTitle>;

function CaptainMark({ className }: { readonly className: string | undefined }) {
  return (
    <HatIcon
      role="img"
      aria-hidden={false}
      aria-label="Captain"
      className={cn("shrink-0 text-icon-muted", className)}
    />
  );
}

export function ThreadRowIcon({
  hat,
  icon,
  ...props
}: ComponentProps<typeof ProjectFavicon> & { readonly hat: boolean; icon: KindTitle["icon"] }) {
  if (icon) return <ThreadGlyph icon={icon} className={props.className} />;
  return hat ? <CaptainMark className={props.className} /> : <ProjectFavicon {...props} />;
}

export const KindTitleText = ({ title: { kind, text } }: { readonly title: KindTitle }) =>
  kind === undefined ? (
    text
  ) : (
    <>
      <KindWords kind={kind} at="before" />
      {text}
      <KindWords kind={kind} at="after" />
    </>
  );

/** Puts the icon beside the title's element, which shortens while the icon doesn't. */
export function BesideKindIcon(props: {
  readonly title: KindTitle;
  /** The room the title takes in its line, which this takes in its place. */
  readonly className: string | undefined;
  readonly children: ReactNode;
}) {
  const { kind, hasIcon, text, hatByTitle } = props.title;
  if (!hasIcon) return props.children;
  return (
    <span
      dir={textDirection(text)}
      className={cn("flex min-w-0 items-center gap-1.5", props.className)}
    >
      {props.title.iconByTitle && (
        <ThreadGlyph icon={props.title.iconByTitle} className="size-3.5 shrink-0" />
      )}
      {hatByTitle ? <CaptainMark className="size-3.5" /> : null}
      {kind && <KindIcon kind={kind} at="before" />}
      {props.children}
      {kind && <KindIcon kind={kind} at="after" />}
    </span>
  );
}

interface MarkProps {
  readonly kind: MetaKind;
  /** The side of the name this one is on. It draws nothing when the user picked the other. */
  readonly at: KindPlace;
}

export function KindWords({ kind, at }: MarkProps) {
  const words = useMetasViewStore((state) =>
    state.kindLabel === "word" && state.kindPlace === at
      ? kindWords(kind, state.kindStyle, at)
      : null,
  );
  return words === null ? null : (
    <span data-custom="meta-kind" className="font-normal text-sidebar-muted-foreground">
      {words}
    </span>
  );
}

export function KindIcon({ kind, at }: MarkProps) {
  const size = useMetasViewStore((state) =>
    state.kindLabel === "icon" && state.kindPlace === at ? state.kindIconSize : null,
  );
  const isMuted = useMetasViewStore((state) => state.kindIconColor === "muted");
  if (size === null) return null;
  const Icon = ICONS[kind];
  return (
    <SharedTooltipTrigger
      label={KIND_NAMES[kind]}
      render={
        <span
          role="img"
          aria-label={KIND_NAMES[kind]}
          data-custom="meta-kind"
          className={cn(
            "flex shrink-0 items-center",
            isMuted ? "text-icon-muted/50" : "text-icon-muted",
          )}
        />
      }
    >
      <Icon aria-hidden className={cn("shrink-0", SIZES[size])} />
    </SharedTooltipTrigger>
  );
}

/** For a thread's hover card, whose icons all look alike: it shows there whatever the list does. */
export function CardKindIcon({ threadKey }: { readonly threadKey: string }) {
  const kind = useLeadMetaKind(threadKey);
  if (kind === undefined) return null;
  const Icon = ICONS[kind];
  return (
    <Icon
      role="img"
      aria-label={KIND_NAMES[kind]}
      className="ml-0.5 size-3 shrink-0 stroke-muted-foreground"
    />
  );
}
