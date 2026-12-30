/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// custom: manage captains across all Spaces and machines (tkstang/captains-settings)
import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { quietThreadShellList } from "@t3tools/client-runtime/state/threads";
import { Link, useNavigate } from "@tanstack/react-router";
import { isClosedThread, type CaptainTeam } from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { EllipsisIcon } from "lucide-react";
import { useId } from "react";

import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { cn } from "~/lib/utils";
import { useCaptainTeams } from "~/needsYou/captainTeams";
import { useEnvironmentConnected, useEnvironmentLabel } from "~/state/environments";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentShellStatus } from "~/state/shell";
import { environmentThreadShells, threadFamilies } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { useHomeReaderSettings } from "../home/homeReader";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import { CaptainPicture } from "../sidebar/captains/CaptainsSection";
import { captainName, captainSection, captainTiles } from "../sidebar/captains/captains.logic";
import { teamActions } from "../sidebar/captains/teamActions";
import {
  useCaptainNames,
  useCaptainsEverywhere,
  useHideMates,
} from "../sidebar/captains/useSidebarTeams";
import { threadSpaceActions } from "../sidebar/spaces/SpaceMembershipMenu";
import { resolveSpaceRowMembership, spaceListsThread } from "../sidebar/spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import { BulkSnoozeItems } from "../sidebar/bulk/BulkSnoozeItems";
import { keyOf } from "../sidebar/viewThreads";
import { openThreadIcon } from "../threadIcons/dialog";
import { useNeedSnoozes } from "../sidebar/spaces/needSnoozeStore";
import { useThreadIcons } from "../threadIcons/store";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { Radio, RadioGroup } from "../ui/radio-group";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

// The sidebar's quiet list omits threads hidden by tag.
const allThreads = quietThreadShellList(environmentThreadShells.threadShellsAtom);

function useCaptainSpaces() {
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  const groups = pickableProjectGroups(useSidebarProjectGroups());
  const projects = new Map(
    groups.map((group) => [
      group.projectKey,
      group.memberProjectRefs.map((ref) => ref.environmentId + ":" + ref.projectId),
    ]),
  );
  const pickableKeys = [...projects.keys()];
  return spaces.map((space) => ({
    space,
    includes: resolveSpaceRowMembership({
      space,
      spaces,
      pickableKeys,
      memberProjectKeys: (key) => projects.get(key) ?? [],
    }),
  }));
}

export function CaptainsSettingsPanel() {
  const spaces = useCaptainSpaces();
  const threads = useAtomValue(allThreads);
  const teams = useCaptainTeams((state) => state.teams);
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const byCaptain = new Map(teams.map((team) => [team.captain, team]));
  const section = captainSection(teams, new Map());
  const captains = threads
    .filter((thread) => {
      const key = keyOf(thread);
      return isClosedThread(thread) || thread.handoff?.state === "departed"
        ? byCaptain.has(key)
        : section.includes(thread, key);
    })
    .sort(section.compare);
  const tiles = captainTiles(captains, captains, new Map(), teams, byKey);
  const now = new Date(useSnoozeWakeClock(captains)).toISOString();
  const keys = captains.map(keyOf);
  for (const team of teams) {
    if (byKey.has(team.captain)) continue;
    if (team.rest) keys.unshift(team.captain);
    else keys.push(team.captain);
  }

  return (
    <SettingsPageContainer>
      <SettingsSection
        id="sidebar-captains"
        title="Your captains"
        variant={keys.length ? "grouped" : "plain"}
      >
        {keys.length ? (
          <ul className="divide-y divide-border/50">
            {keys.map((key) => {
              const team = byCaptain.get(key);
              const thread = byKey.get(key);
              return (
                <CaptainRow
                  key={key}
                  spaces={spaces}
                  threadKey={key}
                  thread={thread}
                  team={team}
                  color={tiles.get(key)?.tileColor ?? "bg-muted-foreground"}
                  firstMate={team?.firstMate ? byKey.get(team.firstMate) : undefined}
                  snoozed={!!thread && effectiveSnoozed(thread, { now })}
                />
              );
            })}
          </ul>
        ) : (
          <p className="px-3 text-sm text-muted-foreground sm:px-4">
            With Switchboard set up, right-click a thread and choose{" "}
            <strong>Organize → Promote to captain</strong>.
          </p>
        )}
      </SettingsSection>
      <CaptainsSection />
      <SourceSection />
    </SettingsPageContainer>
  );
}

type Thread = EnvironmentThreadShell;

// Check the family before the archive. The live shell can omit older settled
// threads, and the Archive page filters out tagged threads that Settings needs.
function useCrewThread(key: string | null, loaded: Thread | undefined) {
  const ref = key && !loaded ? parseScopedThreadKey(key) : null;
  const live = useEnvironmentShellStatus(ref?.environmentId ?? null) === "live";
  const family = useEnvironmentQuery(
    ref && live ? threadFamilies.familyAtom(ref.environmentId, ref.threadId) : null,
  );
  const member = family.data?.threads.find((row) => row.id === ref?.threadId);
  const archive = useEnvironmentQuery(
    ref && live && !member && (family.isSuccess || family.error !== null)
      ? orchestrationEnvironment.archivedShellSnapshot({
          environmentId: ref.environmentId,
          input: {},
        })
      : null,
  );
  const row = member ?? archive.data?.threads.find((entry) => entry.id === ref?.threadId);
  return ref && row ? presentThreadShell(ref.environmentId, row) : loaded;
}

function CaptainRow({
  spaces,
  threadKey,
  thread: loaded,
  team,
  firstMate: loadedMate,
  color,
  snoozed,
}: {
  spaces: ReturnType<typeof useCaptainSpaces>;
  threadKey: string;
  thread: Thread | undefined;
  team: CaptainTeam | undefined;
  firstMate: Thread | undefined;
  color: string;
  snoozed: boolean;
}) {
  const machineId = useId();
  const thread = useCrewThread(threadKey, loaded);
  const firstMate = useCrewThread(team?.firstMate ?? null, loadedMate);
  const environmentId = parseScopedThreadKey(threadKey)?.environmentId ?? null;
  const machine = useEnvironmentLabel(environmentId);
  const connected = useEnvironmentConnected(environmentId);
  const unavailable =
    thread?.handoff?.state === "departed"
      ? "Moved to another machine"
      : thread?.archivedAt
        ? "Archived"
        : thread?.settledOverride === "settled"
          ? "Settled"
          : machine && !connected
            ? "Offline"
            : !thread
              ? "Thread unavailable"
              : null;
  const name = thread ? captainName(thread.title) : "Unknown captain";
  const count = team?.mates.length ?? 0;
  const picture = <CaptainPicture captain={thread} color={color} threadKey={threadKey} />;
  const members = spaces.filter(({ space, includes }) =>
    thread ? includes(thread) : spaceListsThread(space, threadKey),
  );
  const active = unavailable ? undefined : thread;
  const changeIcon = () => openThreadIcon(threadKey, thread?.title ?? name);
  return (
    <li className={cn("flex items-center gap-3 p-3 sm:px-4", unavailable && "opacity-65")}>
      {active ? (
        <SharedTooltipTrigger
          label="Change icon…"
          render={
            <button
              type="button"
              aria-describedby={machineId}
              aria-label={`Change icon for ${name}`}
              className="size-11 shrink-0 cursor-pointer rounded-xl hover:brightness-110 focus-visible:outline-2 focus-visible:outline-ring"
              onClick={changeIcon}
            />
          }
        >
          {picture}
        </SharedTooltipTrigger>
      ) : (
        <span className="size-11 shrink-0">{picture}</span>
      )}
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-2 font-medium">
          {active ? (
            <Link
              aria-describedby={machineId}
              to="/$environmentId/$threadId"
              params={{ environmentId: active.environmentId, threadId: active.id }}
              className="min-w-0 wrap-anywhere rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              dir={textDirection(name)}
            >
              {name}
            </Link>
          ) : (
            <span className="min-w-0 wrap-anywhere" dir={textDirection(name)}>
              {name}
            </span>
          )}
          {(unavailable || snoozed) && (
            <span className="text-xs text-muted-foreground">{unavailable ?? "Snoozed"}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-3 text-xs leading-5 text-muted-foreground">
          <span className="min-w-0 wrap-anywhere">
            <bdi id={machineId}>{machine ?? "Unknown machine"}</bdi> · {count}{" "}
            {count === 1 ? "mate" : "mates"}
          </span>
          {team?.firstMate && (
            <span className="min-w-0 wrap-anywhere">
              First mate <bdi>{firstMate?.title ?? "Unavailable"}</bdi>
            </span>
          )}
        </div>
        {team?.rest ? (
          <p className="text-xs text-info-foreground">
            In every Space · Looks after threads without a captain
          </p>
        ) : (
          <p className="text-xs leading-5 wrap-anywhere text-muted-foreground" dir="auto">
            {members.map(({ space }) => space.name).join(", ") || "No Space"}
          </p>
        )}
      </div>
      {active && (
        <CaptainMenu
          spaceMenu={
            team?.rest ? null : (
              <CaptainSpaceMenu threadKey={threadKey} spaces={spaces} members={members} />
            )
          }
          machineId={machineId}
          thread={active}
          firstMate={firstMate}
          changeIcon={changeIcon}
        />
      )}
    </li>
  );
}

function CaptainSpaceMenu({
  threadKey,
  spaces,
  members,
}: {
  threadKey: string;
  spaces: ReturnType<typeof useCaptainSpaces>;
  members: ReturnType<typeof useCaptainSpaces>;
}) {
  const actions = threadSpaceActions(
    threadKey,
    true,
    spaces.map(({ space }) => space),
  );
  return (
    <MenuSub>
      <MenuSubTrigger>{actions.item.label}</MenuSubTrigger>
      <MenuSubPopup>
        {actions.item.children?.map((item) => {
          if (item.id === "new-thread-space")
            return (
              <MenuItem key={item.id} onClick={() => actions.handle(item.id)}>
                {item.label}
              </MenuItem>
            );
          const inherited =
            !item.checked && members.some(({ space }) => item.id === `thread-space:${space.id}`);
          return (
            <MenuCheckboxItem
              key={item.id}
              checked={item.checked || inherited}
              disabled={inherited}
              onCheckedChange={() => actions.handle(item.id)}
            >
              {item.label}
            </MenuCheckboxItem>
          );
        })}
      </MenuSubPopup>
    </MenuSub>
  );
}

function CaptainMenu({
  spaceMenu,
  machineId,
  thread,
  firstMate,
  changeIcon,
}: {
  spaceMenu: React.ReactNode;
  machineId: string;
  thread: Thread;
  firstMate: Thread | undefined;
  changeIcon: () => void;
}) {
  const navigate = useNavigate();
  const crews = useCaptainTeams();
  const mateConnected = useEnvironmentConnected(firstMate?.environmentId ?? null);
  const captain = teamActions([thread], [], crews);
  const rest = captain.items.find((item) => item.id === "team-rest");
  const demote = captain.items.find((item) => item.id === "team-end-captain");
  const demoteMate = captain.demoteFirstMate;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost-muted"
            size="icon"
            aria-describedby={machineId}
            aria-label={`Actions for ${captainName(thread.title)}`}
          />
        }
      >
        <EllipsisIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="end">
        <BulkSnoozeItems scope={{ kind: "captain", id: keyOf(thread) }} />
        <MenuSeparator />
        <MenuItem onClick={changeIcon}>Change icon…</MenuItem>
        {spaceMenu}
        {rest && (
          <MenuCheckboxItem
            checked={rest.checked}
            indicatorPlacement="end"
            closeOnClick
            onCheckedChange={() => captain.handle(rest.id)}
          >
            {rest.label}
          </MenuCheckboxItem>
        )}
        {demote && <MenuItem onClick={() => captain.handle(demote.id)}>{demote.label}</MenuItem>}
        {demoteMate && (
          <>
            <MenuSeparator />
            {firstMate &&
              !firstMate.archivedAt &&
              firstMate.handoff?.state !== "departed" &&
              mateConnected && (
                <MenuItem
                  onClick={() =>
                    void navigate({
                      to: "/$environmentId/$threadId",
                      params: { environmentId: firstMate.environmentId, threadId: firstMate.id },
                    })
                  }
                >
                  Open first mate
                </MenuItem>
              )}
            <MenuItem onClick={() => void demoteMate.run()}>{demoteMate.label}</MenuItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
}

function SourceSection() {
  const { configured, hasToken } = useHomeReaderSettings();
  const { available, staleSince } = useCaptainTeams();
  const status =
    !configured || !hasToken
      ? "Switchboard isn’t set up on this device."
      : staleSince !== null
        ? `No answer from Switchboard since ${new Date(staleSince).toLocaleString()}.`
        : available
          ? "This device reads captains from Switchboard."
          : "No answer from Switchboard yet.";
  return (
    <SettingsSection title="Where this comes from" variant="plain">
      <p className="px-3 text-sm text-muted-foreground sm:px-4">
        <span role="status">{status}</span>{" "}
        <Link
          to="/settings/home"
          hash="home-reader-endpoint"
          className="text-foreground underline underline-offset-2"
        >
          Switchboard settings in Home
        </Link>
      </p>
    </SettingsSection>
  );
}

/** Custom (tkstang/captain-team): the Filters menu shares the switch for hiding mates. */
function CaptainsSection() {
  const hideMates = useHideMates();
  // custom: title-marked captains also have tiles without Switchboard (tkstang/captains-section)
  const iconsLocal = useThreadIcons((state) => state.localOnly);
  const [everywhere, setEverywhere] = useCaptainsEverywhere();
  const snoozesLocal = useNeedSnoozes((state) => state.localOnly);
  const [names, setNames] = useCaptainNames();
  return (
    <SettingsSection
      title="How they show"
      description="A captain’s tile shows how many threads in the crew need you. Hover over it to see the name and details."
    >
      <div className="grid gap-2 p-3 text-sm sm:px-4">
        <span>Show captains</span>
        <RadioGroup
          aria-label="Show captains"
          value={everywhere ? "every" : "own"}
          onValueChange={(choice) => setEverywhere(choice === "every")}
        >
          <label className="flex items-center gap-2">
            <Radio value="own" />
            Only in their Space
          </label>
          <label className="flex items-center gap-2">
            <Radio value="every" />
            In every Space
          </label>
        </RadioGroup>
        <p className="text-xs text-muted-foreground">
          The captain who looks after threads without a captain always shows in every Space.
        </p>
      </div>
      <label className="flex items-center justify-between gap-3 p-3 text-sm sm:px-4">
        Names under captains
        <Switch checked={names} onCheckedChange={setNames} />
      </label>
      {(iconsLocal || snoozesLocal) && (
        <p className="p-3 text-xs text-muted-foreground">
          {iconsLocal && snoozesLocal
            ? "Thread icons and Space snoozes"
            : iconsLocal
              ? "Thread icons"
              : "Space snoozes"}{" "}
          stay on this device until the sync service supports them.
        </p>
      )}
      {hideMates && (
        <label className="flex items-center justify-between gap-3 p-3 text-sm sm:px-4">
          <span>
            Hide captains’ mates
            <span className="block text-xs text-muted-foreground">
              Search still finds them, and the open thread stays visible.
            </span>
          </span>
          <Switch
            checked={hideMates.hidden}
            onCheckedChange={(checked) => hideMates.setHidden(checked === true)}
          />
        </label>
      )}
    </SettingsSection>
  );
}
