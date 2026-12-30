import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  GiftIcon,
  HouseIcon,
  TimerIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { T, useGT } from "gt-react";
import { memo } from "react";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { isHomeDraftOpen } from "../../homeDraft";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useWrappedUnopened } from "../../state/wrappedNotice";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { TsMark } from "../TsMark";
import { useLogoColor } from "./logoColor";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
// custom: active schedules with a problem (tkstang/automations-page)
import { useAutomationProblemCount } from "../home/automations/useAutomations";
import { HomeShortcut } from "../home/HomeShortcut";
// custom: voice mode (tkstang/voice)
import { VoiceModeShortcut } from "../voiceMode/VoiceModeShortcut";
import { useVoiceModeIcon } from "../voiceMode/useVoiceModeIcon";
// custom: the icons in your order, with some in More (tkstang/sidebar-icons)
import { SidebarIcon, SidebarIconRow } from "./icons/SidebarIcons";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant={backdropVariant ? "media-navigation" : "ghost"}
          className="relative top-auto translate-y-0"
          aria-label={gt`Toggle main sidebar`}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
        <div className="flex shrink-0 items-center gap-1">
          <SidebarBrand onBackdrop={backdropVariant !== null} />
          {isElectron ? (
            <div className="hidden items-center md:flex">
              <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
              <HistoryNavigationButton direction="forward" onBackdrop={backdropVariant !== null} />
            </div>
          ) : null}
        </div>
        {pillLabel ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const router = useRouter();
  return (
    <Link
      // oxlint-disable-next-line t3code/no-untranslated-copy -- custom: English-only fork (tkstang/header-logo)
      aria-label="TS Code home"
      className={cn(
        "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset md:flex",
        onBackdrop ? "text-white" : "text-foreground",
      )}
      onClick={(event) => {
        // Modified clicks open another tab or window.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        // Home would replace itself with this same draft, leaving a duplicate Back stop.
        if (isHomeDraftOpen(router)) event.preventDefault();
      }}
      to="/"
    >
      <SidebarBrandMark onBackdrop={onBackdrop} />
    </Link>
  );
}

function SidebarBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  const [logoColor] = useLogoColor();
  return (
    // custom: the TS logo, centered on the text because it is taller than a line (tkstang/header-logo)
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium tracking-tight">
      <TsMark
        className={cn(
          "h-5 w-auto shrink-0",
          !onBackdrop && logoColor === "green" && "text-ts-logo",
        )}
      />
      <span
        className={cn(
          "truncate [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
          onBackdrop ? "text-white/70" : "text-muted-foreground",
        )}
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Code"}
      </span>
    </span>
  );
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu({
  captainsHat,
  metasButton,
  superpinsButton,
  inboxButton,
}: {
  captainsHat: ReactNode;
  metasButton: ReactNode;
  superpinsButton: ReactNode;
  inboxButton: ReactNode;
}) {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const isWrappedUnopened = useWrappedUnopened();
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const problems = useAutomationProblemCount();
  const inAutomations = useLocation({
    select: (location) => location.pathname.startsWith("/home/automations"),
  });
  const voiceIcon = useVoiceModeIcon();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleWrappedClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/wrapped" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    // custom: share the room beside Undo with warning and update buttons (tkstang/superpin)
    <SidebarMenu
      className={cn(
        "flex-row items-center @max-[19rem]:[&>li]:-mx-0.5",
        // custom: close the last gap between update buttons when all icons are present (tkstang/automations-page)
        "@max-[14.5rem]:[&>[data-sidebar-update]+[data-sidebar-update]]:-ms-0.5!",
        "[&>li]:shrink [&>li:has(>button)]:min-w-3.5 [&>li>button]:max-w-full",
        "[&>[data-sidebar-update]>button]:aspect-square [&>[data-sidebar-update]>button]:h-auto",
        "@max-[14.5rem]:has-[[data-host-pressure]]:[&_[data-size=icon]]:max-w-[min(100%,1.5rem)]",
      )}
    >
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <SidebarIconRow>
          <SidebarIcon
            id="home"
            icon={<HouseIcon />}
            name={gt({ context: "the home screen" })`Home`}
            onClick={() => {
              closeMobileSidebar();
              void navigate({ to: "/home" });
            }}
          />
          {/* custom: open Set up from the footer (tkstang/automations-page) */}
          <SidebarIcon
            id="automations"
            icon={<TimerIcon />}
            name={gt`Automations`}
            /* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
            label={
              problems
                ? `Automations, set up · ${problems} ${problems === 1 ? "problem" : "problems"}`
                : "Automations, set up"
            }
            /* oxlint-enable t3code/no-untranslated-copy */
            pressed={inAutomations}
            mark={problems ? { count: problems } : null}
            onClick={() => {
              closeMobileSidebar();
              void navigate({ to: "/home/automations" });
            }}
          />
          {inboxButton}
          {captainsHat}
          {metasButton}
          {/* custom: the filled pin opens the filtered list (tkstang/superpin) */}
          {superpinsButton}
          {/* custom: voice mode beside Home (tkstang/voice) */}
          <SidebarIcon {...voiceIcon} />
          <SidebarIcon
            id="settings"
            icon={<SettingsIcon />}
            mark={hasMcpFailures ? { dot: "bg-warning" } : null}
            name={gt`Settings`}
            onClick={handleSettingsClick}
          />
          {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
            <SidebarIcon
              id="pullRequests"
              icon={<PullRequestGlyph.pullRequest />}
              name={gt`Pull requests`}
              onClick={handlePullRequestsClick}
            />
          ) : null}
          {issuesSupported && !hiddenEntries.includes("issues") ? (
            <SidebarIcon
              id="issues"
              icon={<IssueGlyph.issue />}
              name={gt({ context: "sidebar link to the list of issues" })`Issues`}
              onClick={handleIssuesClick}
            />
          ) : null}
          {!hiddenEntries.includes("usage") ? (
            <SidebarIcon
              id="usage"
              icon={<ChartNoAxesColumnIcon />}
              name={gt`Usage`}
              onClick={handleUsageClick}
            />
          ) : null}
          <SidebarIcon
            id="wrapped"
            icon={<GiftIcon />}
            mark={isWrappedUnopened ? { dot: "bg-primary" } : null}
            name={gt`Wrapped 2026`}
            onClick={handleWrappedClick}
          />
        </SidebarIconRow>
      )}
      <SidebarThreadUndoNotice />
      <SidebarHostPressureWarning />
      <HomeShortcut />
      <VoiceModeShortcut />
      <SidebarUpdatePill />
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
  captainsHat = null,
  metasButton = null,
  superpinsButton = null,
  inboxButton = null,
}: {
  isElectron: boolean;
  /** custom: lists captains; null when no thread is one (tkstang/captains-list) */
  captainsHat?: ReactNode;
  /** custom: null until Metas is connected (tkstang/metas-view) */
  metasButton?: ReactNode;
  superpinsButton?: ReactNode;
  inboxButton?: ReactNode;
}) {
  return (
    <SidebarFooter className="@container">
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <div className={cn(isElectron && "drag-region", "@max-[14.5rem]:-mx-1.5")}>
        <SidebarUtilityMenu
          inboxButton={inboxButton}
          captainsHat={captainsHat}
          metasButton={metasButton}
          superpinsButton={superpinsButton}
        />
      </div>
    </SidebarFooter>
  );
});
