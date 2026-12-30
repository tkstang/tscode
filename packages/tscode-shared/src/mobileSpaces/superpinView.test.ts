import { expect, it } from "vite-plus/test";

import { superpinThreads } from "./superpinView.ts";

it("follows starters across machines, honoring placement and detachment even in a cycle", () => {
  const links: Record<string, string | null> = {
    grandchild: "child",
    child: "root",
    placed: "unrelated",
    detached: "root",
    moved: "root",
    unrelated: null,
    first: "second",
    second: "first",
    below: "detached",
    historical: "root",
    viaHistory: "historical",
    unresolved: "old",
  };
  const open = { archivedAt: null, settledOverride: null };
  const settled = { ...open, settledOverride: "settled" };
  const delegated = { ...open, delegatedFrom: { environmentId: "remote", threadId: "pin" } };
  const { members, unknown } = superpinThreads({
    superpins: ["root", "remote:pin"],
    threadByKey: new Map<string, typeof open | typeof settled | typeof delegated>([
      ...Object.keys(links).map((key) => [key, open] as const),
      ["root", open],
      ["remote:pin", settled],
      ["delegated", delegated],
      ["historical", settled],
      ["old", settled],
      ["pending", open],
    ]),
    placed: { placed: "grandchild", moved: "unrelated" },
    detached: new Set(["detached", "placed"]),
    launchLink: (key) => links[key],
  });
  expect(members).toEqual(
    new Set(["root", "remote:pin", "child", "grandchild", "placed", "delegated", "viaHistory"]),
  );
  expect(unknown).toEqual(new Set(["pending"]));
});

it("lists only what the thread list nests: the same group, and never a pinned thread or below one", () => {
  const thread = (group: string | null, pinnedAt: string | null = null) => ({
    archivedAt: null as string | null,
    settledOverride: null,
    group: group === null ? null : { id: group },
    pinnedAt,
  });
  const links: Record<string, string | null> = {
    same: "root",
    otherGroup: "root",
    ungrouped: "root",
    backInGroup: "otherGroup",
    pinned: "root",
    belowPinned: "pinned",
    root: null,
    ofArchived: "archived",
  };
  const { members } = superpinThreads({
    superpins: ["root", "archived"],
    threadByKey: new Map([
      ["root", thread("garden")],
      ["same", thread("garden")],
      ["otherGroup", thread("kitchen")],
      ["ungrouped", thread(null)],
      ["backInGroup", thread("garden")],
      ["pinned", thread("garden", "2026-01-01T00:00:00.000Z")],
      ["belowPinned", thread("garden")],
      ["archived", { ...thread("garden"), archivedAt: "2026-01-01T00:00:00.000Z" }],
      ["ofArchived", thread("garden")],
    ]),
    launchLink: (key) => links[key] ?? null,
  });
  expect(members).toEqual(new Set(["root", "archived", "same", "backInGroup"]));
});

it("walks through delegates without listing them and asks only for missing links on those paths", () => {
  const open = { archivedAt: null, settledOverride: null };
  const delegate = { ...open, delegatedFrom: { environmentId: "host", threadId: "pin" } };
  const links: Record<string, string> = { child: "delegate", waiting: "ancestor" };
  const { members, unknown } = superpinThreads({
    superpins: ["host:pin"],
    candidates: ["child", "waiting"],
    threadByKey: new Map([
      ["host:pin", open],
      ["delegate", delegate],
      ["child", open],
      ["waiting", open],
      ["ancestor", open],
      ["unrelated", open],
    ]),
    launchLink: (key) => links[key],
  });
  expect(members).toEqual(new Set(["host:pin", "child"]));
  expect(unknown).toEqual(new Set(["ancestor"]));
});
