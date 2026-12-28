import { describe, expect, it } from "vite-plus/test";

import {
  ALL_SPACE_ID,
  AUTOMATIONS_SPACE_ID,
  resolveSpaceMemberships,
  sanitizeSidebarSpacesState,
  spaceMembership,
  type SidebarSpace,
} from "./sidebarSpaces.logic";
import {
  decodeSpaceDots,
  joinStoredSpaces,
  moveSpaceBy,
  resolveShownDots,
  settleTakes,
  splitStoredSpaces,
  takeGroups,
  withoutSpace,
} from "./spaceDots.logic";

const work: SidebarSpace = { id: "work", name: "Work", projectKeys: ["app"], groupIds: ["other"] };
const reading: SidebarSpace = {
  id: "reading",
  name: "Reading",
  projectKeys: [],
  groupIds: ["launch"],
};
const rest: SidebarSpace = { id: "rest", name: "Unspaced", projectKeys: [], rest: true };
const launch: SidebarSpace = { id: "launch", name: "Launch", projectKeys: [] };
const temporary: SidebarSpace = {
  id: "temporary:1",
  name: "Look",
  projectKeys: [],
  groupIds: ["launch"],
  temporary: true,
};
const app = new Set(["env:app"]);
const taken = [{ groupId: "launch", projectRefs: ["env:app"] }];
const inGroup = { environmentId: "env", projectId: "app", id: "t1", group: { id: "launch" } };

const find = (spaces: readonly SidebarSpace[], id: string) =>
  spaces.find((space) => space.id === id)!;
const lists = (spaces: readonly SidebarSpace[], id: string, row = inGroup) =>
  spaceMembership(find(spaces, id), spaces, id === "work" || id === "rest" ? app : null).includes(
    row,
  );

describe("a permanent Space made from a group", () => {
  const before = [rest, work, reading, launch, temporary];
  const after = takeGroups(before, "launch", taken);

  it("takes it from the Spaces that list it or its project, not from a temporary one", () => {
    expect(lists(before, "work")).toBe(true);
    expect(lists(before, "reading")).toBe(true);
    expect(lists(after, "launch")).toBe(true);
    expect(lists(after, "work")).toBe(false);
    expect(lists(after, "reading")).toBe(false);
    expect(lists(after, "rest")).toBe(false);
    expect(lists(after, "temporary:1")).toBe(true);
    // The rest of the project stays.
    expect(lists(after, "work", { ...inGroup, group: { id: "loose" } })).toBe(true);
  });

  it("filters Settled row by row only in a Space whose project loses threads", () => {
    const site: SidebarSpace = { id: "site", name: "Site", projectKeys: ["site"] };
    const onlyProject = { ...work, groupIds: [] };
    const spaces = takeGroups([onlyProject, site, launch], "launch", taken);
    const filters = (space: SidebarSpace, project: string) =>
      spaceMembership(space, spaces, new Set([project])).filtersGroups;
    expect(filters(onlyProject, "env:app")).toBe(true);
    expect(filters(site, "env:site")).toBe(false);
  });

  it("lists it elsewhere again when it is added there, as a group or a single thread", () => {
    const add = (patch: Partial<SidebarSpace>) =>
      after.map((space) => (space.id === "work" ? { ...space, ...patch } : space));
    expect(lists(add({ groupIds: ["other", "launch"] }), "work")).toBe(true);
    expect(lists(add({ threadKeys: ["env:t1"] }), "work")).toBe(true);
    expect(lists(add({ groupIds: ["launch"] }), "launch")).toBe(true);
  });

  it("gives it back when the Space is removed, lets it go or turns temporary", () => {
    expect(withoutSpace(after, "launch")).toEqual([rest, work, reading, temporary]);
    const letGo = after.map((space) =>
      space.id === "launch" ? { ...space, groupIds: [] } : space,
    );
    const undone = after.map((space) =>
      space.id === "launch" ? { ...space, temporary: true } : space,
    );
    for (const spaces of [settleTakes(letGo), settleTakes(undone)]) {
      expect(find(spaces, "reading").groupIds).toEqual(["launch"]);
      expect(find(spaces, "launch").takes).toBeUndefined();
      expect(lists(spaces, "work")).toBe(true);
    }
  });

  it("goes back through a chain of owners, whichever is removed first", () => {
    const second: SidebarSpace = { id: "second", name: "Second", projectKeys: [] };
    const chain = takeGroups([...after, second], "second", taken);
    expect(lists(chain, "launch")).toBe(false);
    const backToFirst = withoutSpace(chain, "second");
    expect(lists(backToFirst, "launch")).toBe(true);
    expect(lists(backToFirst, "work")).toBe(false);
    const both = withoutSpace(withoutSpace(chain, "launch"), "second");
    expect(find(both, "reading").groupIds).toEqual(["launch"]);
    expect(lists(both, "work")).toBe(true);
  });
});

describe("temporary Spaces", () => {
  it("claim nothing: Unspaced keeps the thread and Every Space never ranks by them", () => {
    const spaces = [rest, temporary];
    expect(lists(spaces, "rest")).toBe(true);
    expect(spaceMembership(rest, spaces, app).filtersGroups).toBe(false);
    expect(resolveSpaceMemberships(spaces, [])).toHaveLength(1);
  });

  it("show a dot while open, waiting, kept or always, after the permanent ones", () => {
    const kept: SidebarSpace = { ...temporary, id: "temporary:2", keepDot: true };
    const shown = (input: Partial<Parameters<typeof resolveShownDots>[0]>) =>
      resolveShownDots({
        spaces: [work, temporary, kept],
        automations: true,
        activeId: "work",
        needsInput: new Map(),
        temporaryDots: "needed",
        ...input,
      });
    expect(shown({})).toEqual({
      permanent: [ALL_SPACE_ID, "work", AUTOMATIONS_SPACE_ID],
      temporary: ["temporary:2"],
    });
    const both = ["temporary:1", "temporary:2"];
    expect(shown({ activeId: "temporary:1" }).temporary).toEqual(both);
    expect(shown({ needsInput: new Map([["temporary:1", 1]]) }).temporary).toEqual(both);
    expect(shown({ temporaryDots: "always" }).temporary).toEqual(both);
  });

  it("never move among the permanent ones", () => {
    expect(moveSpaceBy([work, launch, temporary], "launch", 1)).toBeNull();
    expect(moveSpaceBy([work, launch, temporary], "launch", -1)).toEqual([launch, work, temporary]);
  });
});

describe("the two stored keys", () => {
  const spaces = takeGroups(
    [
      { ...work, icon: { kind: "lucide", name: "rocket", color: "teal" }, color: "#4c8dff" },
      reading,
      launch,
      { ...temporary, keepDot: true, icon: { kind: "emoji", emoji: "⚡" } },
    ],
    "launch",
    taken,
  );
  const { permanent, dots } = splitStoredSpaces(spaces);
  const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
  /** An older build reads and rewrites the first key alone, maybe after an edit. */
  const reopen = (edit: (spaces: readonly SidebarSpace[]) => readonly SidebarSpace[]) =>
    joinStoredSpaces(
      sanitizeSidebarSpacesState(json({ spaces: edit(permanent) })).spaces,
      decodeSpaceDots(json(dots)),
    );

  it("read back the same after a group is moved to and fro, and once more", () => {
    const [one, other] = [
      { ...reading, color: "#111111" },
      { ...launch, color: "#222222" },
    ];
    const moved = ["launch", "reading", "reading"].reduce((now, id) => takeGroups(now, id, taken), [
      one,
      other,
    ] as readonly SidebarSpace[]);
    const { permanent, dots } = splitStoredSpaces(moved);
    expect(joinStoredSpaces(permanent, dots)).toEqual(moved);

    // With a second Space it came from, that one doesn't get it back.
    const more = ["work", "launch", "launch"].reduce((now, id) => takeGroups(now, id, taken), [
      work,
      { ...reading },
      { ...launch, groupIds: ["launch"] },
    ] as readonly SidebarSpace[]);
    expect(more.filter((space) => space.groupIds?.includes("launch"))).toHaveLength(1);
  });

  it("come back whole after an older build, which never sees a temporary Space", () => {
    expect(permanent.map((space) => space.id)).toEqual(["work", "reading", "launch"]);
    // A Space without a color is given one that no other Space has.
    expect(reopen((stored) => stored)).toEqual([
      spaces[0],
      { ...spaces[1], groupIds: undefined, color: "#8b7cf6" },
      { ...spaces[2], color: "#34b3a0" },
      { ...spaces[3], color: "#5bb0d8" },
    ]);
    expect(
      lists(
        reopen((stored) => stored),
        "work",
      ),
    ).toBe(false);
  });

  it("give a group back when an older build removed its Space", () => {
    const reopened = reopen((stored) => stored.filter((space) => space.id !== "launch"));
    expect(find(reopened, "reading").groupIds).toEqual(["launch"]);
    expect(lists(reopened, "work")).toBe(true);
  });

  it("drop a bad entry alone", () => {
    expect(
      decodeSpaceDots({
        spaces: {
          a: { icon: 3, color: "url(x)", takes: [{ groupId: "" }, null] },
          b: null,
          c: { icon: "💼" },
        },
        temporary: [null, { id: "temporary:1", name: "Look", projectKeys: [], color: "#ffffff" }],
        openDot: "plain",
        temporaryDots: "sometimes",
      }),
    ).toEqual({
      spaces: { a: {}, b: {}, c: { icon: { kind: "emoji", emoji: "💼" } } },
      temporary: [
        { id: "temporary:1", name: "Look", projectKeys: [], color: "#ffffff", temporary: true },
      ],
      openDot: "plain",
      temporaryDots: "needed",
    });
    expect(decodeSpaceDots("nonsense")).toEqual(decodeSpaceDots(null));
  });
});
