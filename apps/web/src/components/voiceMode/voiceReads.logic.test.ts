import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { voiceListedShells } from "./voiceReads.logic";

const shell = (id: string, change: Partial<EnvironmentThreadShell> = {}) =>
  ({
    environmentId: "studio",
    id,
    title: id,
    projectId: "project-1",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    blockedOnThreadWait: false,
    remoteWorking: false,
    pendingBackgroundTasks: [],
    latestRun: null,
    lastVisitedAt: null,
    archivedAt: null,
    source: {},
    ...change,
  }) as EnvironmentThreadShell;

describe("the threads voice may bring up", () => {
  const shells = [
    shell("listed"),
    shell("hidden"),
    shell("hidden-asks", { hasPendingUserInput: true }),
    shell("hidden-approval", { hasPendingApprovals: true }),
  ];
  const ids = (listed: ReadonlySet<string> | undefined, launched: readonly string[] = []) =>
    voiceListedShells(shells, listed, new Set(launched)).map((each) => each.id);

  it("are the ones Home lists, and hidden ones that wait on Thomas", () => {
    expect(ids(new Set(["studio:listed"]))).toEqual(["listed", "hidden-asks", "hidden-approval"]);
  });

  it("are only the waiting ones until Home's rules have run", () => {
    expect(ids(undefined)).toEqual(["hidden-asks", "hidden-approval"]);
  });

  it("include one voice started, whatever hides it", () => {
    expect(ids(new Set(), ["studio:hidden"])).toEqual(["hidden", "hidden-asks", "hidden-approval"]);
  });
});
