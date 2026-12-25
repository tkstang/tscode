import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveInboxSections,
  matchesInboxFilter,
  moveInboxSelection,
  visibleInboxRows,
} from "./homeInbox.logic";
import { deriveWaitingForYou, type HomeThread } from "./homePage.logic";

const NOW = "2026-12-10T12:00:00.000Z";

function thread(id: string, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    environmentId: "env-a" as EnvironmentId,
    id: id as ThreadId,
    projectId: "project-1" as ProjectId,
    title: `Thread ${id}`,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    interactionMode: "default",
    runtime: null,
    blockedOnThreadWait: false,
    remoteWorking: false,
    pendingBackgroundTasks: [],
    latestRun: null,
    lastVisitedAt: null,
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    snoozedUntil: null,
    snoozedAt: null,
    updatedAt: "2026-12-10T09:00:00.000Z",
    pullRequests: [],
    ...overrides,
  } as HomeThread & Parameters<typeof deriveInboxSections>[0][number];
}

const done = (at: string) => ({
  runId: "run-1",
  status: "completed",
  requestedAt: at,
  startedAt: at,
  completedAt: at,
  assistantMessageId: null,
});

describe("deriveInboxSections", () => {
  it("splits waiting threads from finished ones and lists each thread once", () => {
    const threads = [
      thread("ask", { hasPendingUserInput: true, pendingUserInputAt: "2026-12-10T11:00:00.000Z" }),
      thread("done", {
        latestRun: done("2026-12-10T10:00:00.000Z"),
        lastVisitedAt: "2026-12-10T09:30:00.000Z",
      }),
      thread("busy-old", { remoteWorking: true, updatedAt: "2026-12-10T08:00:00.000Z" }),
      thread("busy-new", { remoteWorking: true, updatedAt: "2026-12-10T11:30:00.000Z" }),
      thread("late", {
        snoozedAt: "2026-12-10T09:00:00.000Z",
        snoozedUntil: "2026-12-11T09:00:00.000Z",
      }),
      thread("soon", {
        snoozedAt: "2026-12-10T09:00:00.000Z",
        snoozedUntil: "2026-12-10T13:00:00.000Z",
      }),
      thread("quiet"),
    ];
    const sections = deriveInboxSections(threads, deriveWaitingForYou(threads, { now: NOW }), {
      now: NOW,
    });
    const ids = Object.fromEntries(
      sections.map((section) => [section.id, section.rows.map((row) => row.threadId)]),
    );
    expect(ids).toEqual({
      needs: ["ask"],
      ready: ["done"],
      working: ["busy-new", "busy-old"],
      snoozed: ["soon", "late"],
    });
  });
});

describe("the Inbox list", () => {
  const rows = ["a", "b", "c"].map((key) => ({ key, title: `Fix ${key} parser` }));

  it("matches every word of the filter against the title or project", () => {
    expect(matchesInboxFilter(rows[0]!, "Switchboard", "parser switch")).toBe(true);
    expect(matchesInboxFilter(rows[0]!, null, "parser switch")).toBe(false);
  });

  it("opens folded sections while filtering", () => {
    const sections = [
      { id: "needs" as const, rows: [] },
      { id: "working" as const, rows: [{ key: "w" }] },
    ] as unknown as Parameters<typeof visibleInboxRows>[0];
    expect(visibleInboxRows(sections, new Set(["working"]), false)).toHaveLength(0);
    expect(visibleInboxRows(sections, new Set(["working"]), true)).toHaveLength(1);
  });

  it("keeps the selection's place when its row leaves the list", () => {
    expect(moveInboxSelection(rows, "b", 1)).toBe("c");
    expect(moveInboxSelection(rows, "c", 1)).toBe("c");
    expect(moveInboxSelection(rows, "gone", 0, 1)).toBe("b");
    expect(moveInboxSelection(rows, "gone", 0, 9)).toBe("c");
    expect(moveInboxSelection([], "a", 1)).toBeNull();
  });
});
