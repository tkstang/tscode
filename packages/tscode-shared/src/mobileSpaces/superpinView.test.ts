import { expect, it } from "vite-plus/test";

import { superpinThreads } from "./superpinView.ts";

it("follows starters across groups and machines, honoring placement and detachment even in a cycle", () => {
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
