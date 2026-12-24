import { expect, it } from "vite-plus/test";
import { parseSpaceSnapshot, type SpaceSnapshot } from "./snapshot.ts";

const owner = {
  id: "ship",
  name: "Ship",
  projectKeys: ["\0no-project"],
  groupIds: ["release"],
  threadKeys: ["offline:thread"],
  color: "#34b3a0",
  icon: { kind: "emoji", emoji: "🚀" },
  takes: [{ groupId: "release", from: ["work"], projectRefs: ["offline:app"] }],
} as const;
const rule = {
  id: "rule",
  action: "automation",
  target: "thread",
  pattern: "^Run",
  enabled: false,
  caseSensitive: true,
} as const;
const snapshot: SpaceSnapshot = {
  version: 1,
  spaces: [
    { id: "work", name: "Work", projectKeys: ["repo"] },
    owner,
    { id: "rest", name: "Unspaced", projectKeys: [], rest: true },
  ],
  hiddenRules: [rule],
  hiddenProjectKeys: ["offline:project"],
  hiddenThreadKeys: ["offline:other"],
  automationsSpaceEnabled: false,
  projectGrouping: "repository_path",
  projectGroupingOverrides: { "offline:/app": "separate" },
};

it("preserves ordered offline membership, group transfers, Scratch and disabled filters", () => {
  expect(parseSpaceSnapshot(snapshot)).toStrictEqual(snapshot);
  expect(parseSpaceSnapshot({ ...snapshot, spaces: [] })?.spaces).toEqual([]);
});

it("rejects the whole snapshot on unknown fields, ambiguous membership or malformed filters", () => {
  for (const patch of [
    { selection: null },
    { spaces: [owner, owner] },
    { spaces: [{ ...owner, id: "builtin:automations" }] },
    { spaces: [{ ...owner, temporary: true }] },
    { spaces: [{ ...owner, rest: true }] },
    { spaces: [{ ...owner, icon: { ...owner.icon, token: "private" } }] },
    { spaces: [{ ...owner, takes: [{ ...owner.takes[0], projectRefs: [""] }] }] },
    { spaces: [{ ...owner, groupIds: ["release", "release"] }] },
    { hiddenRules: [rule, rule] },
    { hiddenRules: [{ ...rule, action: "other" }] },
    { hiddenThreadKeys: ["unscoped"] },
    { projectGroupingOverrides: { "offline:/app": "other" } },
  ]) {
    expect(parseSpaceSnapshot({ ...snapshot, ...patch })).toBeNull();
  }
});
