/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import {
  filterVisibleThreadListThreads,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { teamSections, type ReportItem } from "@tscode/shared/mobile-spaces/captainTeams.logic";
import { ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import { useCaptainTeams } from "~/needsYou/captainTeams";
import { useHeldNeeds } from "../sidebar/spaces/heldNeeds";
import { useSidebarThreadsWithReplyAsks } from "~/replyAsks/replyAsksStore";
import { useDelegatedUnderParent, useQuietThreadShells } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";
// custom: the same picture as the sidebar, with room for the ring (tkstang/thread-icons)
import { CaptainPicture } from "../sidebar/captains/CaptainsSection";
import {
  captainAttention,
  captainName,
  captainSection,
  captainTiles,
  resolveCaptains,
} from "../sidebar/captains/captains.logic";
import { useSidebarTeams } from "../sidebar/captains/useSidebarTeams";
import { openSidebarView } from "../sidebar/useSidebarView";
import { keyOf, useThreadOrigins } from "../sidebar/viewThreads";
import { useSidebar } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useHome } from "./HomePage";
import { formatAgo } from "./homePage.logic";
import { OverviewChangeMenu } from "./HomeOverviewMenu";
import { useOverviewThread } from "./homePreferences";
import { HomeReplyBox } from "./HomeReplyBox";
import { ReportButton } from "./ReportButton";

function useCaptains() {
  const { filteredKeys, now } = useHome();
  const shells = useSidebarThreadsWithReplyAsks(useQuietThreadShells(), useHeldNeeds());
  const origins = useThreadOrigins(shells);
  // The sidebar already requests launch links. Here we only read what it has learned.
  const crews = useSidebarTeams({ origins, connectedEnvironmentIds: [] });
  const excluded = useUiStateStore((state) => state.sidebarExcludedEnvironmentIds);
  const delegatedUnderParent = useDelegatedUnderParent();
  const threads = shells.filter((thread) => !excluded.includes(thread.environmentId));
  const hidden = crews.hidden(filterVisibleThreadListThreads(threads, { delegatedUnderParent }), {
    filteredKeys,
    excludedEnvironmentIds: new Set(excluded),
    openKey: null,
  });
  const partition = partitionThreadList({
    threads: crews.onCaptains(threads, hidden),
    delegatedUnderParent,
    now,
    needsInputEnabled: true,
    sortSettled: (rows) => rows,
  });
  const waiting = partition.needsInputThreads;
  const section = captainSection(crews.teams, crews.places);
  const listed = partition.visibleThreads.filter((thread) => thread.settledOverride !== "settled");
  const candidates = listed.filter((thread) => !filteredKeys.has(keyOf(thread)));
  const attention = captainAttention({
    waiting,
    places: crews.places,
    original: origins.threadByKey,
    firstMates: section.hiddenFirstMates(candidates, partition.visibleThreads, null) ?? new Set(),
    now,
  });
  const captains = resolveCaptains({
    attention,
    teams: crews.teams,
    listed,
    waiting,
    filteredKeys,
    keyOf,
  });
  const tiles = captainTiles(
    captains.threads,
    captains.threads,
    attention,
    crews.teams,
    origins.threadByKey,
  );
  const threadByKey = new Map(
    threads
      .filter((thread) => !filteredKeys.has(keyOf(thread)))
      .map((thread) => [keyOf(thread), thread]),
  );
  return captains.threads.toSorted(section.compare).map((thread) => {
    const key = keyOf(thread);
    const team = crews.teams.find((t) => t.captain === key);
    const crew =
      team && (team.mates.length || team.rest)
        ? teamSections({
            now: new Date().toISOString(),
            team,
            places: crews.places,
            threadByKey,
            waiting,
            working: [],
          })
        : null;
    const findings = crew
      ? [crew.firstMate, ...crew.needs, ...crew.reported].flatMap(
          (row) => row?.entries.flatMap((entry) => entry.items) ?? [],
        )
      : [];
    return { thread, findings, reported: team?.report?.at, tile: tiles.get(key)! };
  });
}

export function StartCaptains() {
  const home = useHome();
  const sidebar = useSidebar();
  const captains = useCaptains();
  const stale = useCaptainTeams((state) => state.staleSince);
  const picked = useOverviewThread((state) => state.thread);
  const selected =
    picked &&
    home.threads.find(
      (thread) => thread.environmentId === picked.environmentId && thread.id === picked.threadId,
    );
  function showCaptains() {
    openSidebarView("captains");
    if (sidebar.isMobile) sidebar.setOpenMobile(true);
    else sidebar.setOpen(true);
  }
  return (
    <section aria-label="Captains" className="@container min-w-0">
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-sm font-semibold">
          <button
            type="button"
            className="flex cursor-pointer items-center gap-2 hover:underline"
            onClick={showCaptains}
          >
            Captains <span className="font-normal text-muted-foreground">{captains.length}</span>{" "}
            <ArrowRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
          </button>
        </h2>
        {picked && selected && (
          <ReportButton key={keyOf(selected)} picked thread={picked} title={selected.title} />
        )}
        <OverviewChangeMenu environmentLabel={home.environmentLabel} />
      </header>
      {stale !== null && (
        <p role="status" className="mb-2 text-xs text-warning-foreground">
          Showing saved crews from {new Date(stale).toLocaleString()}.
        </p>
      )}
      {captains.length === 0 ? (
        <p className="rounded-xl border bg-card px-3 py-3 text-muted-foreground">
          {home.threadCoverage.kind === "complete"
            ? "No captains."
            : home.threadCoverage.kind === "loading"
              ? "Loading captains…"
              : "No captains available."}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 @min-[30rem]:grid-cols-2">
          {captains.map((card) => (
            <CaptainCard key={keyOf(card.thread)} {...card} />
          ))}
        </div>
      )}
    </section>
  );
}

type Card = ReturnType<typeof useCaptains>[number];
function WaitingCount({ count }: { count: number }) {
  return (
    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
      {count} {count === 1 ? "needs" : "need"} you
    </span>
  );
}

function CaptainCard({ thread, tile, findings, reported }: Card) {
  const home = useHome();
  const { environmentId, id: threadId } = thread;
  const canSend = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const name = captainName(thread.title);
  const label = home.environmentLabel(environmentId);
  const items = findings.filter((item) => item.kind !== "asks-in-text");
  return (
    <article
      aria-label={name}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3"
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 hover:underline"
          aria-label={`Open thread ${name}`}
          onClick={() => home.openThread(environmentId, threadId)}
        >
          <span className="size-7 shrink-0 [&_svg]:size-4">
            <CaptainPicture
              captain={thread}
              color={tile.tileColor}
              threadKey={keyOf(thread)}
              small
            />
          </span>
          <span className="truncate" dir={textDirection(name)}>
            {name}
          </span>
          <ArrowUpRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
        </button>
        <WaitingCount count={tile.tileWaiting} />
      </h3>
      {label && <p className="truncate text-xs text-muted-foreground">{label}</p>}
      {items.length > 0 && (
        <ul className="max-h-32 space-y-1 overflow-y-auto">
          {items.map((item) => (
            <Finding key={`${item.thread}:${item.kind}:${item.at}:${item.headline}`} item={item} />
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-1 text-xs text-muted-foreground">
        {reported && (
          <span>
            First mate · <time dateTime={reported}>{formatAgo(reported, home.nowMs)}</time>
          </span>
        )}
        <ReportButton thread={{ environmentId, threadId }} title={name} />
      </div>
      {canSend && (
        <HomeReplyBox
          row={{ environmentId, threadId, id: `captain:${keyOf(thread)}` }}
          placeholder={`Tell ${name}`}
          canReply={canSend}
          asDrawn={() => true}
          superseded={false}
          steps={[]}
          onSendEnd={(outcome, shown) => {
            if (outcome === "sent")
              toastManager.add(stackedThreadToast({ type: "success", title: `Sent to ${name}` }));
            else if (!shown)
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: `Message to ${name}`,
                  description:
                    outcome === "failed"
                      ? "The message wasn’t sent. Your draft is saved."
                      : "T3 didn’t confirm it. Check the thread before sending again.",
                }),
              );
          }}
        />
      )}
    </article>
  );
}

function Finding({ item }: { item: ReportItem }) {
  const home = useHome();
  return (
    <li className="text-xs leading-relaxed wrap-anywhere">
      <strong
        className={item.kind === "finished" ? "text-success-foreground" : "text-warning-foreground"}
      >
        {item.kind === "finished" ? "Finished" : item.kind === "risk" ? "At risk" : "Stuck"}
      </strong>{" "}
      <bdi>{item.headline}</bdi>{" "}
      <time className="text-muted-foreground" dateTime={item.at}>
        {formatAgo(item.at, home.nowMs)}
      </time>
    </li>
  );
}
