import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { previewThreads } from "@t3tools/client-runtime/thread-row-preview-threads";
import type { SpaceSnapshot } from "./snapshot.ts";
import { voiceListedKeys } from "./voiceList.ts";

const environmentId = EnvironmentId.make("host");
const sample = {
  ...previewThreads({
    environmentId,
    providerInstanceId: ProviderInstanceId.make("codex"),
    now: Date.parse("2026-06-02T00:00:00.000Z"),
    random: null,
  })[2]!.thread,
  hasPendingUserInput: false,
  hasPendingApprovals: false,
  pinnedAt: null,
};
const thread = (id: string, patch: Partial<typeof sample> = {}) => ({
  ...sample,
  id: ThreadId.make(id),
  title: id,
  ...patch,
});
const snapshot: SpaceSnapshot = {
  version: 1,
  spaces: [],
  hiddenRules: [
    {
      id: "r1",
      target: "thread",
      pattern: "^private",
      caseSensitive: false,
      enabled: true,
      action: "hide",
    },
  ],
  hiddenProjectKeys: [],
  hiddenThreadKeys: ["host:by-hand"],
  automationsSpaceEnabled: false,
  projectGrouping: "repository",
  projectGroupingOverrides: {},
};
const input = {
  snapshot,
  current: true,
  filters: { showHiddenProjects: false, showHiddenThreads: false, showAutomations: false },
  projects: [],
  automationKeys: new Set(["host:nightly"]),
  threads: [
    thread("open"),
    thread("private-notes"),
    thread("by-hand"),
    thread("by-hand", { environmentId: EnvironmentId.make("other") }),
    thread("nightly"),
    thread("private-question", { hasPendingUserInput: true }),
  ],
};

it("leaves out what the Mac hides, on the right machine, and keeps a question", () => {
  expect([...(voiceListedKeys(input) ?? [])].sort()).toEqual([
    "host:open",
    "host:private-question",
    "other:by-hand",
  ]);
  // Superpinned on the Mac, an automation shows in Chats, so voice can find it.
  expect(voiceListedKeys({ ...input, superpinned: ["host:nightly"] })).toContain("host:nightly");
});

it("lists nothing while what is hidden isn't known", () => {
  expect(voiceListedKeys({ ...input, snapshot: null })).toBeUndefined();
  expect(voiceListedKeys({ ...input, current: false })).toBeUndefined();
  expect(voiceListedKeys({ ...input, filters: undefined })).toBeUndefined();
});
