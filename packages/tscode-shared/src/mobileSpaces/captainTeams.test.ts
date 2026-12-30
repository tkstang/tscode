import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { expect, it } from "vite-plus/test";

import {
  captainAutomations,
  countOnCaptains,
  groupCaptainAutomations,
  hiddenMates,
  parseCaptainTeams,
  restThreadList,
  teamChangeBody,
  teamPlaces,
  teamSections,
  teamSnapshot,
  withTeamChange,
} from "./captainTeams.logic.ts";
import { countInboxRequests, inboxSections } from "./inboxSections.ts";

const AT = "2026-01-01T12:00:00.000Z";
const NOW = "2026-01-01T13:00:00.000Z";
const mate = (id: string) => ({ key: `t3code/env/${id}`, addedAt: AT, by: "operator" });
const teamsOf = (...teams: object[]) => parseCaptainTeams({ v: 1, teams })!;

it("reads teams field by field, with encoded keys, and drops only what it can't use", () => {
  const teams = parseCaptainTeams({
    v: 1,
    generatedAt: AT,
    teams: [
      {
        captain: "t3code/env/capt",
        revision: 3,
        firstMate: "t3code/env/first",
        mates: [mate("first"), mate("job%3Aone"), { key: "codex/env/x" }, mate("%"), mate("capt")],
        report: { at: AT, items: [] },
      },
      // On a team already, and its own first mate isn't on it.
      {
        captain: "t3code/env/two",
        firstMate: "t3code/env/gone",
        mates: [mate("first"), mate("b")],
      },
      { captain: "nonsense", mates: [mate("c")] },
    ],
  })!;
  expect(teams).toEqual([
    {
      captain: "env:capt",
      firstMate: "env:first",
      mates: ["env:first", "env:job:one"],
      report: { at: AT, items: [] },
    },
    { captain: "env:two", firstMate: null, mates: ["env:b"] },
  ]);
  expect(teamChangeBody({ thread: "env:job:one", captain: null })).toEqual({
    v: 1,
    thread: "t3code/env/job%3Aone",
    captain: null,
  });
  expect(parseCaptainTeams({ v: 2, teams: [] })).toBeNull();
  expect(parseCaptainTeams({ v: 1 })).toBeNull();
});

it("a change moves a thread, and a first mate that leaves is none any more", () => {
  const teams = teamsOf(
    { captain: "t3code/env/one", firstMate: "t3code/env/a", mates: [mate("a"), mate("b")] },
    { captain: "t3code/env/two", mates: [mate("c")] },
  );
  const moved = withTeamChange(teams, { thread: "env:a", captain: "env:two" });
  expect(moved).toMatchObject([
    { captain: "env:one", firstMate: null, mates: ["env:b"] },
    { captain: "env:two", firstMate: null, mates: ["env:c", "env:a"] },
  ]);
  expect(withTeamChange(teams, { thread: "env:c", captain: null })[1]?.mates).toEqual([]);
  expect(withTeamChange(teams, { captain: "env:a", isCaptain: true })).toMatchObject([
    { captain: "env:one", firstMate: null, mates: ["env:b"] },
    { captain: "env:two" },
    { captain: "env:a", mates: [] },
  ]);
  expect(withTeamChange([], { captain: "env:new", firstMate: "env:x" })).toMatchObject([
    { captain: "env:new", firstMate: "env:x", mates: ["env:x"] },
  ]);
});

const teams = teamsOf(
  {
    captain: "t3code/env/capt",
    firstMate: "t3code/env/first",
    mates: [mate("first"), mate("a"), mate("b"), mate("busy"), mate("quiet")],
  },
  { captain: "t3code/env/other", mates: [mate("theirs")] },
);
const parents: Record<string, string> = {
  "env:under-a": "env:a",
  "env:deep": "env:under-a",
  "env:under-b": "env:b",
  "env:theirs": "env:a",
  "env:other": "env:a",
  "env:under-other": "env:other",
  "env:nested-by-hand": "env:capt",
  "env:round": "env:about",
  "env:about": "env:round",
};
const shell = (id: string, more: object = {}) =>
  ({
    environmentId: "env",
    id,
    title: id,
    archivedAt: null,
    settledOverride: null,
    snoozedUntil: null,
    updatedAt: AT,
    ...more,
  }) as unknown as EnvironmentThreadShell;
const shells = [
  shell("capt", { title: "[Capt] Chief" }),
  shell("other", { title: "[Captain] Other" }),
  ...["first", "a", "b", "busy", "quiet", "stranger"].map((id) => shell(id)),
  ...Object.keys(parents)
    .map((key) => key.slice(4))
    .filter((id) => id !== "other")
    .map((id) => shell(id)),
];
const key = ({ id }: EnvironmentThreadShell) => `env:${id}`;
const { places } = teamPlaces(
  teams,
  shells.map(key),
  (child) => parents[child] ?? null,
  () => undefined,
);

it("counts threads with the nearest mate above them, never past a captain or round a circle", () => {
  expect(Object.fromEntries([...places].map(([thread, place]) => [thread, place.mate]))).toEqual({
    "env:first": "env:first",
    "env:a": "env:a",
    "env:b": "env:b",
    "env:busy": "env:busy",
    "env:quiet": "env:quiet",
    "env:under-a": "env:a",
    "env:deep": "env:a",
    "env:under-b": "env:b",
    "env:theirs": "env:theirs",
  });
  expect(places.get("env:theirs")!.captain).toBe("env:other");
});

it("attributes tasks only to their captain or first mate across machines, even for the main captain", () => {
  const here = EnvironmentId.make("env");
  const away = EnvironmentId.make("away");
  const task = (id: string, creator?: string, environmentId?: EnvironmentId, more = {}) =>
    ({
      id,
      enabled: true,
      nextRunAt: NOW,
      ...more,
      threadId: ThreadId.make("capt"),
      createdFrom: creator && { threadId: ThreadId.make(creator), environmentId },
    }) as ScheduledTask;
  const rows = captainAutomations(
    ["env:capt", "away:capt"],
    [{ ...teams[0]!, rest: true }],
    [
      {
        environmentId: here,
        timeZone: undefined,
        canOperate: true,
        tasks: [
          task("paused", "capt", undefined, { enabled: false }),
          task("own", "capt"),
          task("sooner", "capt", undefined, { nextRunAt: AT }),
          task("loop", "a"),
          task("legacy"),
          task("unassigned", "stranger"),
        ],
      },
      {
        environmentId: away,
        timeZone: undefined,
        canOperate: false,
        tasks: [
          task("other", "capt"),
          task("remote", "first", here, { lastRunStatus: "failed" }),
          task("unrelated", "first"),
        ],
      },
    ],
  );
  expect(rows.get("env:capt")?.map(({ task, environmentId }) => [task.id, environmentId])).toEqual([
    ["remote", "away"],
    ["sooner", "env"],
    ["own", "env"],
    ["paused", "env"],
  ]);
  expect(rows.get("away:capt")?.map(({ task }) => task.id)).toEqual(["other"]);
});

it("groups only reusable destinations on the task host and counts every missing destination", () => {
  const row = (
    id: string,
    threadId: string | null,
    host = "env",
    mode?: ScheduledTask["threadMode"],
  ) => ({
    environmentId: EnvironmentId.make(host),
    task: { id, threadId, threadMode: mode } as ScheduledTask,
    canOperate: false,
    timeZone: undefined,
  });
  const groups = groupCaptainAutomations(
    [
      row("morning", "dock"),
      row("evening", "dock", "env", "fresh_session"),
      row("other", "dock", "away"),
      row("each", "dock", "env", "new_thread"),
      row("new", null),
      row("missing", "unknown"),
      row("archived", "old"),
      row("offline", "dock", "offline"),
    ],
    new Map([
      ["env:dock", shell("dock")],
      ["away:dock", shell("dock", { environmentId: "away" })],
      ["offline:dock", shell("dock", { environmentId: "offline" })],
      ["env:old", shell("old", { archivedAt: AT })],
    ]),
    new Set([EnvironmentId.make("offline")]),
  );
  expect([...groups.byThread].map(([key, tasks]) => [key, tasks.map((t) => t.id)])).toEqual([
    ["env:dock", ["morning", "evening"]],
    ["away:dock", ["other"]],
  ]);
  expect(groups.withoutThread.map((t) => t.id)).toEqual([
    "each",
    "new",
    "missing",
    "archived",
    "offline",
  ]);
});

it("keeps archived and moved copies out of the rest but lets delegated tasks follow their parent", () => {
  const listed = (id: string, more: object = {}) =>
    shell(id, {
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
      ...more,
    });
  const task = listed("task");
  const { threads, excluded } = restThreadList(
    [
      listed("old", { archivedAt: AT }),
      listed("copy", { handoff: { state: "departed", environmentId: "away", threadId: "new" } }),
      listed("new", { environmentId: "away" }),
      task,
    ],
    new Set([threadKey({ environmentId: task.environmentId, threadId: task.id })]),
  );
  expect(excluded).toEqual(["env:old", "env:copy"]);
  expect(threads.map((thread) => thread.id)).toEqual(["new"]);
});

it("a helper cannot join the rest through an excluded parent", () => {
  const { places } = teamPlaces(
    [{ ...teams[0]!, rest: true }],
    ["helper", "excluded", "open"],
    (key) => (key === "helper" ? "excluded" : key === "excluded" ? "open" : null),
    () => undefined,
    new Map([
      ["excluded", false],
      ["open", true],
    ]),
  );
  expect(places.has("helper")).toBe(false);
});

it("threads without a crew join the rest under the highest open one, also when a settled one started them", () => {
  const main = { ...teams[0]!, rest: true };
  const all = [main, teams[1]!];
  const keys = [
    ...shells.map(key),
    "env:below",
    "env:marked",
    "env:unknown",
    "env:settled",
    "env:orphan",
    "env:robot",
    "env:helper",
    "env:retired",
    "env:from-retired",
    "env:snoozed",
    "env:from-snoozed",
  ];
  const starters: Record<string, string> = {
    "env:from-retired": "env:retired",
    // A settled captain below another crew's mate: that crew ends at it.
    "env:retired": "env:theirs",
    "env:from-snoozed": "env:snoozed",
  };
  const { places: assigned, unknown } = teamPlaces(
    all,
    keys,
    (key) =>
      ["env:below", "env:robot", "env:helper"].includes(key)
        ? "env:stranger"
        : key === "env:orphan"
          ? "env:settled"
          : key === "env:unknown"
            ? undefined
            : (starters[key] ?? parents[key] ?? null),
    (key) =>
      ["env:marked", "env:retired", "env:snoozed"].includes(key) ? "[Capt] Title" : undefined,
    new Map(
      keys
        .filter((key) => key !== "env:helper")
        .map((key) => [
          key,
          !["env:settled", "env:robot", "env:retired", "env:snoozed"].includes(key),
        ]),
    ),
    (key) => key === "env:retired" || key === "env:settled",
  );
  const rest = [...assigned].filter(([, place]) => place.rest);
  expect(Object.fromEntries(rest.map(([key, place]) => [key, place.mate]))).toEqual({
    "env:stranger": "env:stranger",
    "env:below": "env:stranger",
    "env:round": "env:round",
    "env:about": "env:about",
    // Its starter isn't known yet. Leaving it out could hide what it needs for good.
    "env:unknown": "env:unknown",
    "env:orphan": "env:orphan",
    "env:from-retired": "env:from-retired",
    // A helper comes along with the thread it helps, an automation doesn't.
    "env:helper": "env:stranger",
  });
  expect(unknown.has("env:unknown")).toBe(true);
  expect(assigned.get("env:theirs")?.captain).toBe("env:other");
  assigned.set("env:theirs", { captain: "env:other", mate: "env:theirs", rest: true });
  const sections = teamSections({
    threadByKey: new Map(shells.map((thread) => [key(thread), thread])),
    team: main,
    places: assigned,
    waiting: [shell("below")],
    working: [],
  });
  // Only those the view has loaded: "unknown" and "orphan" are on a machine it leaves out.
  expect(sections.others).toBe(3);
  expect(sections.needs.map((row) => row.key)).toEqual(["env:stranger"]);
});

it("lists each mate once, including the needs of nested threads and the first mate", () => {
  const asks = (id: string) => shell(id, { hasPendingUserInput: true });
  const sections = teamSections({
    threadByKey: new Map(shells.map((thread) => [key(thread), thread])),
    team: teams[0]!,
    places,
    waiting: [
      asks("deep"),
      asks("a"),
      asks("stranger"),
      asks("theirs"),
      asks("capt"),
      asks("first"),
    ],
    working: [shell("under-b"), shell("a"), shell("theirs")],
  });
  expect(sections.needs.map((row) => row.key)).toEqual(["env:a"]);
  expect(sections.needs[0]!.entries.map((entry) => key(entry.waiting!))).toEqual([
    "env:a",
    "env:deep",
  ]);
  expect(sections.working.map((row) => row.key)).toEqual(["env:b"]);
  expect(sections.quiet.map((row) => row.key)).toEqual(["env:busy", "env:quiet"]);
  expect(sections.firstMate?.entries.map((entry) => key(entry.waiting!))).toEqual(["env:first"]);
  expect(sections.waitingCount).toBe(3);
});

const hide = (
  captain: object | null,
  more: { openKey?: string; filtered?: string[]; machines?: string[] } = {},
) =>
  hiddenMates({
    teams,
    threads: shells.flatMap((thread) =>
      thread.id !== "capt" ? [thread] : captain ? [{ ...thread, ...captain }] : [],
    ),
    places,
    filteredKeys: new Set(more.filtered),
    excludedEnvironmentIds: new Set(more.machines),
    openKey: more.openKey ?? null,
    now: NOW,
  });

it("hides mates only while their captain is listed, and never the open thread", () => {
  const all = ["env:first", "env:a", "env:b", "env:busy", "env:quiet"];
  const under = ["env:under-a", "env:deep", "env:under-b"];
  expect([...hide({})].sort()).toEqual([...all, ...under, "env:theirs"].sort());
  // The other captain's mate stays hidden: it has a captain that lists.
  const theirs = new Set(["env:theirs"]);
  expect(hide(null)).toEqual(theirs);
  expect(hide({ settledOverride: "settled" })).toEqual(theirs);
  expect(hide({ archivedAt: AT })).toEqual(theirs);
  expect(hide({ snoozedAt: AT, snoozedUntil: "2099-01-01T00:00:00.000Z" })).toEqual(theirs);
  expect(hide({ title: "Chief" })).toEqual(hide({}));
  expect(hide({}, { filtered: ["env:capt"] })).toEqual(theirs);
  expect(hide({}, { machines: ["env"] }).size).toBe(0);
  // Nor does a mate on a machine left out count on a captain that lists.
  const far = (machines: string[]) =>
    hiddenMates({
      teams,
      threads: [shells[0]!, shell("away", { environmentId: "far" })],
      places: new Map([["far:away", { captain: "env:capt", mate: "far:away" }]]),
      filteredKeys: new Set(),
      excludedEnvironmentIds: new Set(machines),
      openKey: null,
      now: NOW,
    }).size;
  expect([far([]), far(["far"])]).toEqual([1, 0]);
  const open = hide({}, { openKey: "env:a" });
  expect(open.has("env:a")).toBe(false);
  expect(open.has("env:deep")).toBe(true);
});

it("puts what hidden mates need on the captain, most urgent first, and leaves a snoozed one's out", () => {
  const need = (kind: string) => ({
    replyAsks: true,
    replyNeeds: [{ kinds: [kind], time: null, noRush: false, what: "" }],
  });
  const threads = [
    shell("capt", { title: "[Capt] Chief", ...need("decide") }),
    shell("a", need("review")),
    shell("under-b", { hasPendingApprovals: true }),
    shell("b", { ...need("approve"), snoozedAt: AT, snoozedUntil: "2099-01-01T00:00:00.000Z" }),
    shell("stranger", need("approve")),
  ];
  const [captain, ...rest] = countOnCaptains(
    threads,
    new Set(["env:a", "env:b", "env:under-b"]),
    places,
    NOW,
  );
  expect(captain!.replyNeeds!.map(({ kinds }) => kinds[0])).toEqual([
    "approve",
    "decide",
    "review",
  ]);
  expect(captain!.mateNeeds!.count).toBe(3);
  // An approval is a request, not a guess, so the captain lists with those too.
  expect(captain!.openQuestions).toBeDefined();
  expect(rest).toEqual(threads.slice(1));
});

it("a captain's own approval stays a request beside a mate that is only Blocked", () => {
  const [captain] = countOnCaptains(
    [
      shell("capt", { title: "[Capt] Chief", hasPendingApprovals: true }),
      shell("a", { replyAsks: true }),
    ],
    new Set(["env:a"]),
    places,
    NOW,
  );
  expect(countInboxRequests([captain!], NOW)).toBe(1);
  expect(inboxSections([{ key: "env:capt" }], () => captain!)[0]).toMatchObject({ blocked: false });
});

it("keeps valid findings beside live needs, dropping broken items and excluding closed threads from news", () => {
  const item = (id: string, change = "new") => ({
    thread: mate(id).key,
    at: AT,
    kind: "risk",
    change,
    headline: id,
    evidence: "Waiting on delivery",
  });
  const parsed = teamsOf({
    captain: "t3code/env/capt",
    mates: [mate("a"), mate("b"), mate("quiet"), mate("closed"), mate("archived")],
    report: {
      at: NOW,
      items: [
        item("quiet", "same"),
        { ...item("a"), evidence: "" },
        { ...item("a"), at: "bad" },
        item("a", "unknown"),
        { ...item("a"), kind: "changed" },
        { ...item("deep"), done: "Called", next: "Try again" },
        item("under-b", "changed"),
        item("theirs"),
        item("closed"),
        item("archived"),
      ],
    },
  });
  expect(parseCaptainTeams(teamSnapshot(parsed))).toEqual(parsed);
  const team = parsed[0]!;
  expect(team.report?.items.map((item) => item.headline)).toEqual([
    "quiet",
    "deep",
    "under-b",
    "theirs",
    "closed",
    "archived",
  ]);
  const threads = [
    ...shells,
    shell("closed", { settledOverride: "settled" }),
    shell("archived", { archivedAt: AT }),
  ];
  const sections = teamSections({
    team,
    places,
    threadByKey: new Map(threads.map((thread) => [key(thread), thread])),
    waiting: [shell("deep")],
    working: [shell("b")],
  });
  expect(sections.needs).toMatchObject([
    {
      key: "env:a",
      entries: [{ key: "env:deep", items: [{ at: AT, done: "Called", next: "Try again" }] }],
    },
  ]);
  expect(sections.reported.map((row) => row.key)).toEqual(["env:b", "env:quiet"]);
  expect(sections.newCount).toBe(1);
  expect(sections.working).toEqual([]);
  expect(sections.quiet.map((row) => row.key)).toEqual(["env:closed", "env:archived"]);
});
