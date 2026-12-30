import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { deriveOpenPullRequests } from "./homePage.logic";
import {
  derivePullRequestRows,
  groupPullRequestRows,
  type LaunchedThread,
  placesOf,
  readyToMerge,
  stillLaunched,
  toggleSelected,
} from "./homePullRequests.logic";

function link(number: number, snapshot: Record<string, unknown> | null) {
  return {
    host: "github.com",
    repository: "acme/relay",
    number,
    url: `https://github.com/acme/relay/pull/${number}`,
    source: "created",
    snapshot: snapshot && {
      state: "open",
      title: `PR ${number}`,
      isDraft: false,
      updatedAt: "2026-12-10T08:00:00.000Z",
      syncedAt: "2026-12-10T08:00:00.000Z",
      ...snapshot,
    },
  };
}

function thread(
  id: string,
  pullRequests: ReturnType<typeof link>[],
  state: "idle" | "working" | "asking" = "idle",
) {
  return {
    environmentId: "mac" as EnvironmentId,
    id: id as ThreadId,
    projectId: "project",
    title: `Thread ${id}`,
    hasPendingApprovals: false,
    hasPendingUserInput: state === "asking",
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    remoteWorking: false,
    interactionMode: "default",
    archivedAt: null,
    deletedAt: null,
    updatedAt: "2026-12-10T09:00:00.000Z",
    runtime: state === "idle" ? null : { status: "running", activeRunId: "run" },
    latestRun: { runId: "run", status: state === "idle" ? "completed" : "running" },
    pullRequests,
  } as unknown as EnvironmentThreadShell;
}

function rowsOf(
  threads: EnvironmentThreadShell[],
  options: {
    readonly unlisted?: ReadonlyArray<EnvironmentThreadShell>;
    readonly launched?: Record<string, LaunchedThread>;
  } = {},
) {
  return derivePullRequestRows({
    items: deriveOpenPullRequests(threads),
    threads,
    allThreads: [...threads, ...(options.unlisted ?? [])],
    launched: options.launched ?? {},
  });
}

const layout = (
  rows: ReturnType<typeof rowsOf>,
  held: Parameters<typeof groupPullRequestRows>[1] = null,
) =>
  Object.fromEntries(
    groupPullRequestRows(rows, held).map(({ id, rows }) => [
      id,
      rows.map((row) => row.item.number),
    ]),
  );

describe("groups", () => {
  it("puts each pull request with whoever has the next step, most urgent first", () => {
    const failing = { checksState: "failing" };
    expect(
      layout(
        rowsOf([
          thread("a", [
            link(1, { mergeability: "conflicting" }),
            link(2, failing),
            link(3, { reviewDecision: "changes-requested" }),
            link(4, { rebaseRequired: true }),
            link(5, { ...failing, isDraft: true }),
            link(6, { checksState: "passing" }),
            link(7, { reviewDecision: "approved" }),
            link(8, { reviewDecision: "approved", isDraft: true }),
            link(9, { checksState: "pending" }),
            link(10, { reviewDecision: "review-required" }),
            link(11, {}),
          ]),
          thread("b", [link(12, failing)], "working"),
          thread("c", [link(13, failing)], "asking"),
        ]),
      ),
    ).toEqual({
      needs: [2, 13, 3, 1, 4],
      merge: [7, 6],
      progress: [12, 5, 8, 9, 10],
      unknown: [11],
    });
  });

  it("shows only current merge candidates on Start even with held rows and hidden work", () => {
    const passing = { checksState: "passing" };
    const failing = { checksState: "failing" };
    const before = rowsOf([thread("a", [link(1, passing), link(2, failing)])]);
    const held = placesOf(groupPullRequestRows(before, null));
    const after = rowsOf([thread("a", [link(1, failing), link(2, passing), link(3, passing)])], {
      unlisted: [thread("hidden", [link(3, passing)], "working")],
    });
    expect(readyToMerge(groupPullRequestRows(after, held)).map((item) => item.number)).toEqual([2]);
  });

  it("counts a run that goes on beside a guest's message", () => {
    const busy = { ...thread("a", [link(1, { checksState: "failing" })], "working") };
    expect(layout(rowsOf([{ ...busy, pendingGuestMessageCount: 1 }]))).toEqual({ progress: [1] });
  });

  it("keeps every row in its place while pull requests are selected", () => {
    const before = [
      thread("a", [link(1, { checksState: "failing" })]),
      thread("b", [link(2, { checksState: "failing" })]),
    ];
    const held = placesOf(groupPullRequestRows(rowsOf(before), null));
    const after = [
      thread("a", [link(1, { checksState: "failing" })], "working"),
      thread("b", [link(2, { checksState: "failing" })]),
      thread("c", [link(3, { checksState: "failing" })]),
    ];
    expect(layout(rowsOf(after), held)).toEqual({ needs: [1, 2, 3] });
    expect(layout(rowsOf(after))).toEqual({ needs: [2, 3], progress: [1] });
  });
});

describe("a thread Home started", () => {
  const failing = [link(1, { checksState: "failing" })];
  const key = "github.com/acme/relay#1";
  const launched = {
    [key]: {
      environmentId: "mac" as EnvironmentId,
      threadId: "new" as ThreadId,
      title: "Fix relay#1",
      seen: false,
    },
  };
  const old = thread("old", failing);

  it("counts as working until the list shows it running and linked, however late", () => {
    const steps: Array<[EnvironmentThreadShell[], boolean, string]> = [
      [[], true, "new"],
      // The run shows before its link, which would leave only the old, idle thread.
      [[thread("new", [], "working")], true, "new"],
      [[thread("new", failing, "working")], true, "new"],
      // Unlinked by hand afterwards.
      [[thread("new", [], "working")], false, "old"],
    ];
    let current: Readonly<Record<string, LaunchedThread>> = launched;
    for (const [unlisted, working, threadId] of steps) {
      current = stillLaunched(current, [old, ...unlisted]);
      expect(rowsOf([old], { launched: current, unlisted })[0]).toMatchObject({
        working,
        thread: { threadId },
      });
    }
  });

  it("frees the pull request once it is done without a link, or deleted", () => {
    const done = [thread("new", [])];
    const seen = stillLaunched(launched, [old, ...done]);
    expect(rowsOf([old], { launched: seen, unlisted: done })[0]).toMatchObject({ working: false });
    expect(stillLaunched(seen, [old])).toEqual({});
  });
});

describe("selecting", () => {
  const order = ["a", "b", "c", "d"];
  it.each([
    ["one", { selected: [], key: "b", last: null, range: false }, ["b"]],
    ["one again", { selected: ["a", "b"], key: "b", last: "b", range: false }, ["a"]],
    ["a range down", { selected: ["a"], key: "c", last: "a", range: true }, ["a", "b", "c"]],
    ["a range up", { selected: ["d"], key: "b", last: "d", range: true }, ["b", "c", "d"]],
    ["a range that clears", { selected: order, key: "c", last: "b", range: true }, ["a", "d"]],
    [
      "a range from a row that left",
      { selected: ["x"], key: "b", last: "x", range: true },
      ["x", "b"],
    ],
    [
      "a row that can't be selected",
      { selected: ["a"], key: "busy", last: "a", range: true },
      ["a"],
    ],
  ])("%s", (_name, input, expected) => {
    expect(toggleSelected({ ...input, order })).toEqual(expected);
  });
});
