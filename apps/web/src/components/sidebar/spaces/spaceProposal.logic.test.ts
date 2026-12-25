import { describe, expect, it } from "vite-plus/test";

import type { SidebarSpace } from "./sidebarSpaces.logic";
import { parseSpaceProposal, planSpaceProposal, type ProposalSources } from "./spaceProposal.logic";

const sources: ProposalSources = {
  projects: new Map([
    ["mac:p1", { key: "github.com/me/app", name: "app" }],
    ["mini:p2", { key: "github.com/me/app", name: "app" }],
  ]),
  groups: new Map([
    ["g-voice", { name: "Voice", projectRefs: ["mac:p1"] }],
    ["g-docs", { name: "Docs", projectRefs: [] }],
  ]),
  threads: new Map([["t1", "Fix the login"]]),
};
const personal: SidebarSpace = {
  id: "personal",
  name: "Personal",
  projectKeys: ["github.com/me/app"],
  groupIds: ["g-voice"],
  threadKeys: ["old-mac:t1"],
};
const plan = (changes: unknown[], spaces: SidebarSpace[] = [personal]) =>
  planSpaceProposal(
    parseSpaceProposal(JSON.stringify({ version: 1, changes }))!,
    spaces,
    sources,
    "seed",
  );

describe("Space proposals", () => {
  it("makes a temporary Space that leaves the groups where they are", () => {
    const { spaces, problem, cards } = plan([
      {
        do: "create",
        name: "This week",
        temporary: true,
        groups: ["g-voice"],
        threads: ["mac:t1"],
      },
    ]);
    expect(problem).toBeNull();
    expect(spaces[0]).toEqual(expect.objectContaining({ id: "personal", groupIds: ["g-voice"] }));
    expect(spaces[1]).toMatchObject({
      id: "temporary:seed-0",
      temporary: true,
      groupIds: ["g-voice"],
      threadKeys: ["mac:t1"],
    });
    expect(cards[0]!.rows.map((row) => row.name)).toEqual(["Voice", "Fix the login"]);
  });

  it("moves the groups of a new permanent Space out of the others", () => {
    const { spaces } = plan([{ do: "create", name: "Voice", groups: ["g-voice"] }]);
    expect(spaces.map((space) => [space.name, space.groupIds])).toEqual([
      ["Personal", []],
      ["Voice", ["g-voice"]],
    ]);
  });

  it("rejects taking a group also added by an edit in either order, but allows copies", () => {
    const edit = { do: "edit", space: "Personal", add: { groups: ["g-docs"] } };
    const create = { do: "create", name: "New", groups: ["g-docs"] };
    const original = [personal];
    for (const changes of [
      [edit, create],
      [create, edit],
    ]) {
      const result = plan(changes, original);
      expect(result.problem).not.toBeNull();
      expect(result.spaces).toBe(original);
    }
    expect(plan([edit, { ...create, temporary: true }]).problem).toBeNull();
    expect(plan([edit, create], [{ ...personal, temporary: true }]).problem).toBeNull();
  });

  it("lists a repeated member once, or publishing to the phone would stop", () => {
    const { spaces, cards } = plan([
      {
        do: "create",
        name: "Voice",
        projects: ["mac:p1", "mini:p2"],
        groups: ["g-voice", "g-voice"],
        threads: ["mac:t1", "mini:t1"],
      },
    ]);
    expect(spaces[1]).toMatchObject({
      projectKeys: ["github.com/me/app"],
      groupIds: ["g-voice"],
      threadKeys: ["mac:t1"],
      takes: [expect.objectContaining({ groupId: "g-voice" })],
    });
    expect(cards[0]!.rows).toHaveLength(3);
  });

  it("edits only what it names, and finds a listed thread that changed machine", () => {
    const { spaces } = plan([
      {
        do: "edit",
        space: "Personal",
        name: "Home",
        add: { groups: ["g-docs"] },
        remove: { threads: ["mac:t1"] },
      },
    ]);
    expect(spaces[0]).toMatchObject({
      id: "personal",
      name: "Home",
      projectKeys: ["github.com/me/app"],
      groupIds: ["g-voice", "g-docs"],
    });
    expect(spaces[0]!.threadKeys).toBeUndefined();
  });

  it.each([
    ["a group that isn't loaded", [{ do: "create", name: "New", groups: ["gone"] }]],
    ["a name already used", [{ do: "create", name: "Personal" }]],
    ["a Space's id, which can be another Space's name", [{ do: "delete", space: "personal" }]],
    [
      "one project added and taken out through two machines",
      [
        {
          do: "edit",
          space: "Personal",
          add: { projects: ["mac:p1"] },
          remove: { projects: ["mini:p2"] },
        },
      ],
    ],
    [
      "two changes to one Space",
      [
        { do: "delete", space: "Personal" },
        { do: "create", name: "Personal" },
      ],
    ],
    [
      "a group that two new Spaces would take from each other",
      [
        { do: "create", name: "A", groups: ["g-docs"] },
        { do: "create", name: "B", groups: ["g-docs"] },
      ],
    ],
    [
      "taking out something the Space doesn't list",
      [{ do: "edit", space: "Personal", remove: { groups: ["g-docs"] } }],
    ],
    ["a Space that doesn't exist", [{ do: "delete", space: "Work" }]],
    [
      "one bad change among good ones",
      [
        { do: "create", name: "Fine" },
        { do: "delete", space: "Work" },
      ],
    ],
  ])("changes nothing for %s", (_name, changes) => {
    const spaces = [personal];
    const result = plan(changes, spaces);
    expect(result.problem).not.toBeNull();
    expect(result.spaces).toBe(spaces);
  });

  it("rejects a block with fields it doesn't know", () => {
    expect(
      parseSpaceProposal('{"version":1,"changes":[{"do":"delete","space":"a","all":true}]}'),
    ).toBeNull();
    expect(parseSpaceProposal("not json")).toBeNull();
  });
});
