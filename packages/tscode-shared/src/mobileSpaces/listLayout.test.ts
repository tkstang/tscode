import { buildInbox, defaultFilters, scopeInbox, spaceIndex } from "./inbox.ts";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";

import { previewThreads } from "@t3tools/client-runtime/thread-row-preview-threads";
import {
  buildThreadListItems,
  buildThreadListRowItems,
  threadListRowsAreEqual,
} from "@t3tools/client-runtime/state/thread-list";
import { createPendingThreadOrder } from "@t3tools/client-runtime/state/thread-order";
import type { MobileSpaceList } from "@t3tools/client-runtime/state/mobile-space-rows";
import {
  chatsPageList,
  countInboxRequests,
  inboxPageList,
  inboxSections,
  makeInboxCountAtom,
} from "./phonePages.ts";

const now = "2026-06-02T00:00:00.000Z";
const environmentId = EnvironmentId.make("host");
const sample = previewThreads({
  environmentId,
  providerInstanceId: ProviderInstanceId.make("codex"),
  now: Date.parse(now),
  random: null,
})[2]!.thread;
const base = { now, environmentId: null, searchQuery: "" };
const spaces: MobileSpaceList = {
  visibleKeys: new Set(),
  waiting: [],
  elsewhereKeys: new Set(),
  scoped: true,
  includePending: () => false,
};

it("lifts each request once, outside collapsed groups, preserving the pin and supplied Space order", () => {
  const group = { id: "group", name: "Work" };
  const held = {
    ...sample,
    group,
    id: ThreadId.make("held"),
    pinnedAt: now,
    replyAsks: true as const,
  };
  const other = { ...sample, group, id: ThreadId.make("other"), hasPendingApprovals: true };
  const last = { ...other, id: ThreadId.make("last") };
  const pin = { ...sample, id: ThreadId.make("pin"), pinnedAt: now };
  const threads = [pin, last, other, held];
  const mobileSpaces = {
    ...spaces,
    visibleKeys: new Set(["host:held", "host:pin"]),
    waiting: [held, other, held, last],
    elsewhereKeys: new Set(["host:other", "host:last"]),
  };
  const rows = (list: MobileSpaceList) =>
    buildThreadListRowItems({
      ...buildThreadListItems({
        ...base,
        threads,
        mobileSpaces: list,
        toggledGroupKeys: new Set([group.id]),
      }),
      pendingTasks: [],
      pinReorderEnvironmentIds: new Set([environmentId]),
      activeReorderEnvironmentIds: new Set([environmentId]),
      moveAvailability: new Map([["host:held", { canMoveUp: true, canMoveDown: true }]]),
    });
  const [header, ...visible] = rows(mobileSpaces);
  expect(header).toMatchObject({ type: "list-needs-you", count: 3 });
  expect(visible.map((row) => row.key)).toEqual([
    "list-thread:host:held",
    "list-thread:host:other",
    "list-thread:host:last",
    "list-needs-you-end",
    "list-thread:host:pin",
  ]);
  expect(visible[0]).toMatchObject({
    item: { pinned: true, mobileWait: { startsElsewhere: false } },
    reorderSupported: false,
    canMoveUp: false,
    canMoveDown: false,
  });
  expect(visible[1]).toMatchObject({
    item: { mobileWait: { startsElsewhere: true } },
    reorderSupported: false,
  });
  expect(visible[2]).toMatchObject({
    item: { mobileWait: { startsElsewhere: false, elsewhere: true } },
  });
  expect(visible[4]).toMatchObject({ reorderSupported: true });
  const [, ...otherOnly] = rows({ ...mobileSpaces, waiting: [other, last] });
  expect(otherOnly[0]).toMatchObject({
    item: { mobileWait: { startsElsewhere: true } },
  });
  const [, ...otherHere] = rows({ ...mobileSpaces, elsewhereKeys: new Set(["host:last"]) });
  expect(threadListRowsAreEqual(visible[1]!, otherHere[1]!)).toBe(false);
});

it("keeps searches, folder rows and loaded history inside the held Space even after visiting another Space", () => {
  const local = {
    ...sample,
    id: ThreadId.make("local"),
    title: "Issue local",
    hasPendingUserInput: true,
  };
  const other = { ...local, id: ThreadId.make("other"), title: "Issue elsewhere" };
  const settled = {
    ...sample,
    id: ThreadId.make("settled"),
    title: "History",
    settledOverride: "settled" as const,
  };
  const input = {
    ...base,
    threads: [local, other, settled],
    selectedThreadKey: "host:other",
    mobileSpaces: {
      ...spaces,
      visibleKeys: new Set(["host:local", "host:settled"]),
      waiting: [local, other],
      elsewhereKeys: new Set(["host:other"]),
    },
    unloadedSettledCount: 100,
    isListedSettled: () => false,
  };
  const search = buildThreadListItems({ ...input, searchQuery: "Issue" });
  expect(search.items.map((row) => [row.thread.id, row.mobileWait])).toEqual([
    ["local", undefined],
  ]);
  const folders = buildThreadListItems({
    ...input,
    projectFolders: {
      groups: [
        { key: "project", memberProjectRefs: [{ environmentId, projectId: sample.projectId }] },
      ],
      collapsedKeys: new Set(),
      showAllKeys: new Set(),
    },
  });
  expect(folders.items.map((row) => [row.thread.id, row.variant])).toEqual([
    ["local", "folder"],
    ["settled", "slim"],
  ]);
  expect(folders.settledCount).toBe(1);
  expect(folders.hiddenSettledCount).toBe(0);
  expect(buildThreadListItems({ ...input, mobileSpaces: spaces }).items).toEqual([]);
});

it("reconciles an in-flight pin move against all rows before narrowing the Space", () => {
  const threads = ["a", "b", "c"].map((key) => ({
    ...sample,
    id: ThreadId.make(key),
    pinnedAt: now,
    pinOrderKey: key,
  }));
  const pendingOrder = createPendingThreadOrder({
    section: "pinned",
    ordered: threads,
    movedId: "host:b",
    direction: "up",
    assignments: [{ id: "host:b", orderKey: "0" }],
  });
  const layout = buildThreadListItems({
    ...base,
    threads,
    pendingOrder,
    mobileSpaces: { ...spaces, visibleKeys: new Set(["host:a", "host:b"]) },
  });
  expect(layout.items.map((row) => row.thread.id)).toEqual(["b", "a"]);
});

it("keeps cross-Space waits, captains and hidden automations consistent with the selected machine", () => {
  const captain = {
    ...sample,
    title: "[CAPT] Release",
    id: ThreadId.make("captain"),
    hasPendingApprovals: true,
  };
  const local = { ...sample, id: ThreadId.make("local"), hasPendingUserInput: true };
  const later = {
    ...captain,
    title: "[Captain] Later",
    hasPendingApprovals: false,
    replyAsks: true as const,
    id: ThreadId.make("later"),
    snoozedUntil: "2099-01-01T00:00:00Z",
  };
  const other = { ...local, environmentId: EnvironmentId.make("other") };
  const threads = [captain, later, local, other, sample];
  const index = spaceIndex(
    {
      version: 1,
      spaces: [
        { id: "one", name: "One", projectKeys: [], threadKeys: ["host:local"] },
        { id: "two", name: "Two", projectKeys: [], threadKeys: ["host:captain", "host:local"] },
      ],
      projectGrouping: "repository",
      projectGroupingOverrides: {},
      hiddenRules: [],
      hiddenProjectKeys: ["host:" + sample.projectId],
      hiddenThreadKeys: ["host:captain"],
      automationsSpaceEnabled: true,
    },
    [],
  );
  const scope = scopeInbox({
    index,
    threads,
    environmentId,
    projectRefs: null,
    automationKeys: new Set(["host:captain", "host:" + sample.id]),
    filters: { ...defaultFilters, selected: "one" },
  });
  expect([...scope.eligible].sort()).toEqual(["host:captain", "host:later", "host:local"]);
  const result = buildInbox(scope, threads, now);
  expect(result.list.waiting).toEqual([local, captain]);
  expect(result.list.elsewhereKeys).toEqual(new Set(["host:captain"]));
  expect(result.captains).toEqual({ threads: [captain, later], needApproval: 1, needInput: 0 });
  expect(result.counts.get("two")).toBe(2);
  const all = scopeInbox({
    index,
    threads,
    environmentId,
    projectRefs: null,
    automationKeys: new Set(),
    filters: defaultFilters,
  });
  expect(
    buildInbox(all, threads, now).list.includePending({
      environmentId,
      projectId: sample.projectId,
      kind: "draft",
      key: "draft",
      title: "Unsent",
    }),
  ).toBe(true);
  const off = scopeInbox({
    ...scope,
    threads,
    automationKeys: new Set(),
    projectRefs: null,
    filters: { ...scope.filters, blocked: "off", everySpace: false },
  });
  expect(off.eligible.size).toBe(0);
  expect(buildInbox(off, threads, now).list.waiting).toEqual([local]);
});

it("keeps an unresolved selection empty until a successful refresh confirms removal", () => {
  const threads = [sample];
  const input = {
    index: spaceIndex(null, []),
    threads,
    environmentId,
    projectRefs: null,
    automationKeys: new Set<string>(),
    filters: { ...defaultFilters, selected: "missing" },
  };
  const missing = scopeInbox({ ...input, awaitingSnapshot: true });
  expect(missing.searchRefs).toEqual([]);
  const held = buildInbox(missing, threads, now);
  expect(held.list.visibleKeys.size).toBe(0);
  expect(
    held.list.includePending({
      environmentId,
      projectId: sample.projectId,
      kind: "draft",
      key: "draft",
      title: "Draft",
    }),
  ).toBe(false);
  expect(scopeInbox(input).searchRefs).toBeNull();
});

it("closes Needs you to its count and the open thread, without returning requests to the list", () => {
  const threads = ["a", "b"].map((id) => ({
    ...sample,
    id: ThreadId.make(id),
    hasPendingApprovals: true,
  }));
  const closed = (selectedThreadKey: string | null) => {
    const layout = buildThreadListItems({
      ...base,
      threads,
      selectedThreadKey,
      mobileSpaces: {
        ...spaces,
        visibleKeys: new Set(["host:a", "host:b"]),
        waiting: threads,
        expanded: false,
      },
    });
    return buildThreadListRowItems({ ...layout, needsYouExpanded: false, pendingTasks: [] });
  };
  expect(closed(null)).toEqual([
    { type: "list-needs-you", key: "list-needs-you", count: 2, expanded: false, disabled: false },
  ]);
  expect(closed("host:b").map((row) => row.key)).toEqual(["list-needs-you", "list-thread:host:b"]);
});

it("lists pinned and grouped working threads flat in Working, unless they need the user", () => {
  const group = { id: "group", name: "Work" };
  const grouped = { ...sample, group, id: ThreadId.make("grouped") };
  const pinned = { ...sample, id: ThreadId.make("pinned"), pinnedAt: now };
  const asking = { ...sample, group, id: ThreadId.make("asking"), hasPendingApprovals: true };
  const idle = { ...sample, group, id: ThreadId.make("idle") };
  const layout = buildThreadListItems({
    ...base,
    threads: [grouped, pinned, asking, idle],
    toggledGroupKeys: new Set(),
    isWorking: (thread) => thread.id !== idle.id,
    workingShelfEnabled: true,
    workingShelfExpanded: true,
    workingIncludesPinnedAndGrouped: true,
    mobileSpaces: {
      ...spaces,
      visibleKeys: new Set(["host:grouped", "host:pinned", "host:asking", "host:idle"]),
      waiting: [asking],
    },
  });
  const rows = buildThreadListRowItems({
    ...layout,
    pendingTasks: [],
    workingShelfEnabled: true,
    workingShelfExpanded: true,
    pinReorderEnvironmentIds: new Set([environmentId]),
  });
  const working = rows.findIndex((row) => row.type === "list-working-shelf");
  expect(rows[working]).toMatchObject({ count: 2 });
  expect(rows.slice(working + 1).map((row) => row.key)).toEqual([
    "list-thread:host:grouped",
    "list-thread:host:pinned",
  ]);
  expect(rows.at(-1)).toMatchObject({ item: { pinned: true }, reorderSupported: false });
  expect(rows.slice(0, 2).map((row) => row.key)).toEqual([
    "list-needs-you",
    "list-thread:host:asking",
  ]);
});

it("lists questions and approvals before Blocked, first in this Space and then in the others", () => {
  const at = (day: number) => `2026-06-0${day}T00:00:00.000Z`;
  const row = (id: string, day: number, blocked: boolean) => ({
    ...sample,
    id: ThreadId.make(id),
    createdAt: at(1),
    latestUserAuthoredMessageAt: at(day),
    ...(blocked ? { replyAsks: true as const } : { hasPendingUserInput: true }),
  });
  const threads = [
    row("here-blocked", 5, true),
    row("here-input", 2, false),
    row("two-blocked", 6, true),
    row("three-input", 3, false),
  ];
  const space = (id: string, threadKeys: string[]) => ({
    id,
    name: id,
    projectKeys: [],
    threadKeys,
  });
  const scope = scopeInbox({
    index: spaceIndex(
      {
        version: 1,
        spaces: [
          space("one", ["host:here-blocked", "host:here-input"]),
          space("two", ["host:two-blocked"]),
          space("three", ["host:three-input"]),
        ],
        projectGrouping: "repository",
        projectGroupingOverrides: {},
        hiddenRules: [],
        hiddenProjectKeys: [],
        hiddenThreadKeys: [],
        automationsSpaceEnabled: false,
      },
      [],
    ),
    threads,
    environmentId,
    projectRefs: null,
    automationKeys: new Set(),
    filters: { ...defaultFilters, selected: "one", blocked: "all" },
  });
  expect(buildInbox(scope, threads, now).list.waiting.map((thread) => thread.id)).toEqual([
    "here-input",
    "here-blocked",
    "three-input",
    "two-blocked",
  ]);
});

it("keeps a waiting thread in its group on Chats, and lists it only on Inbox, requests before Blocked", () => {
  const group = { id: "group", name: "Work" };
  const blocked = { ...sample, id: ThreadId.make("blocked"), replyAsks: true as const };
  const asking = { ...sample, group, id: ThreadId.make("asking"), hasPendingUserInput: true };
  const quiet = { ...sample, group, id: ThreadId.make("quiet") };
  const threads = [blocked, asking, quiet];
  const scope = scopeInbox({
    index: spaceIndex(null, []),
    threads,
    filters: { ...defaultFilters, blocked: "all" },
    environmentId: null,
    projectRefs: null,
    automationKeys: new Set(),
  });
  const { list } = buildInbox(scope, threads, now);
  const rows = (mobileSpaces: MobileSpaceList) =>
    buildThreadListRowItems({
      ...buildThreadListItems({
        ...base,
        threads,
        mobileSpaces,
        workingShelfEnabled: true,
        workingIncludesPinnedAndGrouped: true,
        toggledGroupKeys: new Set([group.id]),
      }),
      pendingTasks: [],
      pinReorderEnvironmentIds: new Set(),
      activeReorderEnvironmentIds: new Set(),
      moveAvailability: new Map(),
    });
  const chats = rows(chatsPageList(list, []));
  expect(chats.map((row) => row.type)).not.toContain("list-needs-you");
  expect(chats.find((row) => row.type === "list-group")).toMatchObject({
    heading: { count: 2, threadKeys: expect.arrayContaining(["host:asking", "host:quiet"]) },
  });
  const inbox = inboxSections(rows(inboxPageList(list)), (row) =>
    row.type === "list-thread" ? row.item.thread : null,
  );
  expect(inbox.map((row) => row.key)).toEqual([
    "inbox-requests",
    "list-thread:host:asking",
    "inbox-blocked",
    "list-thread:host:blocked",
  ]);
  expect(countInboxRequests([...threads, { ...asking, settledOverride: "settled" }], now)).toBe(2);
});

it("counts a question on the Inbox tab the moment its snooze ends", () => {
  vi.useFakeTimers({ now: Date.parse(now) });
  try {
    const at = (minutes: number) =>
      DateTime.formatIso(DateTime.makeUnsafe(Date.parse(now) + minutes * 60_000));
    const snoozed = {
      ...sample,
      hasPendingUserInput: true,
      pendingUserInputAt: at(-10),
      snoozedAt: at(-5),
      snoozedUntil: at(5),
    };
    const registry = AtomRegistry.make();
    const count = makeInboxCountAtom(Atom.make([snoozed]));
    const counts: number[] = [];
    registry.subscribe(count, (next) => counts.push(next), { immediate: true });
    vi.advanceTimersByTime(4 * 60_000);
    expect(counts).toEqual([0]);
    vi.advanceTimersByTime(60_000);
    expect(counts).toEqual([0, 1]);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps superpinned threads at the top of Pinned in the Mac's order, repeating only what has a place of its own", () => {
  const group = { id: "group", name: "Work" };
  const make = (id: string, extra: object = {}) => ({ ...sample, id: ThreadId.make(id), ...extra });
  const threads = [
    make("pin", { pinnedAt: now }),
    make("idle"),
    make("grouped", { group }),
    make("settled", { settledOverride: "settled" }),
    make("elsewhere"),
    make("both", { pinnedAt: now }),
  ];
  const keys = (visible: readonly string[]) =>
    buildThreadListRowItems({
      ...buildThreadListItems({
        ...base,
        threads,
        mobileSpaces: chatsPageList({ ...spaces, visibleKeys: new Set(visible) }, [
          "host:settled",
          "host:grouped",
          "host:elsewhere",
          "host:idle",
          "host:gone",
          "host:both",
        ]),
        toggledGroupKeys: new Set(),
      }),
      pendingTasks: [],
      pinReorderEnvironmentIds: new Set([environmentId]),
      activeReorderEnvironmentIds: new Set([environmentId]),
      moveAvailability: new Map([["host:grouped", { canMoveUp: true, canMoveDown: true }]]),
    });
  const rows = keys(["host:pin", "host:idle", "host:grouped", "host:settled", "host:both"]);
  const listed = rows.map((row) => row.key);
  expect(listed.slice(0, 5)).toEqual([
    "list-superpin:host:settled",
    "list-superpin:host:grouped",
    "list-superpin:host:idle",
    "list-superpin:host:both",
    "list-thread:host:pin",
  ]);
  // Its group and the Settled shelf keep their rows; an ungrouped thread would only repeat.
  expect(listed).toEqual(
    expect.arrayContaining(["list-thread:host:grouped", "list-thread:host:settled"]),
  );
  expect(listed).not.toContain("list-thread:host:idle");
  expect(listed).not.toContain("list-thread:host:both");
  expect(new Set(listed).size).toBe(listed.length);
  expect(rows[1]).toMatchObject({ reorderSupported: false, canMoveUp: false });
  // It must offer to un-settle: settling it again would hide the row for good.
  expect(rows[0]).toMatchObject({ item: { variant: "slim", snoozed: false } });

  // Superpinning an automation on the Mac lists it here too, though automations are hidden.
  const visible = (superpinned: readonly string[]) => {
    const scope = scopeInbox({
      index: spaceIndex(null, []),
      threads,
      filters: defaultFilters,
      environmentId: null,
      projectRefs: null,
      automationKeys: new Set(["host:idle"]),
      superpinned,
    });
    return buildInbox(scope, threads, now).list.visibleKeys.has("host:idle");
  };
  expect([visible([]), visible(["host:idle"])]).toEqual([false, true]);
});
