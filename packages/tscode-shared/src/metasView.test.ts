import { expect, it } from "vite-plus/test";

import {
  arrangeMetas,
  attachedThreads,
  groupMetas,
  decodeMetasView,
  metaRows,
  KIND_PLACES,
  KIND_SEPARATORS,
  KIND_WRAPPERS,
  kindWords,
  leadKinds,
  type MetaEntry,
  placeMetaThreads,
  titleWithoutKind,
} from "./metasView.ts";

const link = (id: string) => `t3-thread://v2/env/${id}`;
const key = (id: string) => `env:${id}`;
const meta = (
  id: string,
  kind: MetaEntry["kind"],
  options: { lead?: string; helper?: string; parents?: string[]; closed?: boolean } = {},
): MetaEntry => ({
  id,
  name: id,
  kind,
  closed: options.closed ? { at: "2026-01-01T00:00:00Z", outcome: null } : null,
  lastActivityAt: "2026-01-01T00:00:00Z",
  parents: options.parents ?? [],
  sessions: [
    ...(options.lead
      ? [{ role: "lead" as const, since: "2026-01-01T00:00:00Z", threadLink: link(options.lead) }]
      : []),
    ...(options.helper
      ? [
          {
            role: "contributor" as const,
            since: "2026-01-02T00:00:00Z",
            threadLink: link(options.helper),
          },
        ]
      : []),
  ],
});

interface Options {
  readonly startedBy?: Record<string, string>;
  readonly waiting?: readonly string[];
  readonly space?: readonly string[];
  readonly showStarted?: boolean;
}

function sections(entries: MetaEntry[], ids: readonly string[], options: Options = {}) {
  const metas = new Map(entries.map((entry) => [entry.id, entry]));
  const keys = ids.map(key);
  const { places } = placeMetaThreads(attachedThreads(metas.values()), keys, (from) => {
    const starter = options.startedBy?.[from.slice("env:".length)];
    return starter === undefined ? null : key(starter);
  });
  return arrangeMetas<string>({
    metas,
    places,
    threads: new Map(ids.map((id) => [key(id), id])),
    openKeys: new Set(keys),
    waitingKeys: new Set((options.waiting ?? []).map(key)),
    includes: (id) => options.space?.includes(id) ?? true,
    everySpace: options.space === undefined,
    showStarted: options.showStarted ?? true,
    activityOf: (id) => ids.length - ids.indexOf(id),
  });
}

function arranged(entries: MetaEntry[], ids: readonly string[], options: Options = {}) {
  type Node = ReturnType<typeof arrangeMetas<string>>[number]["nodes"][number];
  const show = (node: Node): string =>
    node.meta.name +
    (node.leadMissing === null ? "" : ` ${node.leadMissing}`) +
    (node.children.length > 0 ? `[${node.children.map(show).join(", ")}]` : "") +
    (node.contributors.length + node.started.length > 0
      ? `(${[...node.contributors, ...node.started].join(", ")})`
      : "");
  return sections(entries, ids, options).map(
    ({ kind, nodes }) => `${kind}: ${nodes.map(show).join(", ")}`,
  );
}

it("lists children under their open parent and the rest by kind, those that wait first", () => {
  const metas = [
    meta("Garden", "area", { lead: "g" }),
    meta("Bakery", "area", { lead: "b" }),
    meta("Oven", "project", { lead: "o", parents: ["Bakery"] }),
    meta("Shed", "project", { lead: "s", parents: ["Old"] }),
    meta("Old", "area", { closed: true }),
    meta("Fair", "mission"),
  ];
  expect(arranged(metas, ["g", "b", "o", "s"])).toEqual([
    "area: Garden, Bakery[Oven]",
    "project: Shed",
    "mission: Fair none",
  ]);
  expect(arranged(metas, ["g", "b", "o", "s"], { waiting: ["o"] })[0]).toBe(
    "area: Bakery[Oven], Garden",
  );
});

it("puts started threads under the nearest Meta, however far down, unless they have their own", () => {
  const metas = [
    meta("Bakery", "area", { lead: "b", helper: "h" }),
    meta("Oven", "project", { lead: "o", parents: ["Bakery"] }),
  ];
  const ids = ["b", "h", "o", "one", "two", "three", "loop", "other"];
  const startedBy = { o: "b", one: "b", two: "one", three: "o", loop: "other", other: "loop" };
  expect(arranged(metas, ids, { startedBy })).toEqual(["area: Bakery[Oven(three)](h, one, two)"]);
  expect(arranged(metas, ids, { startedBy, showStarted: false })).toEqual([
    "area: Bakery[Oven](h)",
  ]);
});

it("keeps a parent for a child in the held Space, and drops Metas without a thread there", () => {
  const metas = [
    meta("Bakery", "area", { lead: "b" }),
    meta("Oven", "project", { lead: "o", parents: ["Bakery"] }),
    meta("Garden", "area", { lead: "g" }),
    meta("Idea", "area"),
  ];
  expect(arranged(metas, ["b", "o", "g"], { space: ["o"] })).toEqual(["area: Bakery hidden[Oven]"]);
});

it("lists every Meta once when parents form a loop or there are several", () => {
  const metas = [
    meta("A", "project", { parents: ["B"] }),
    meta("B", "project", { parents: ["A"] }),
    meta("Area", "area"),
    meta("Main", "project", { parents: ["Area"] }),
    meta("Part", "project", { parents: ["Area", "Main"] }),
  ];
  expect(arranged(metas, [])).toEqual([
    "area: Area none[Main none[Part none]]",
    "project: A none, B none",
  ]);
});

it("asks for the starters it lacks along a chain, and places the thread once they are known", () => {
  const attached = attachedThreads([meta("Bakery", "area", { lead: "b" })]);
  const links: Record<string, string> = { [key("last")]: key("middle") };
  const place = () => placeMetaThreads(attached, [key("last")], (from) => links[from]);
  expect([...place().unknown]).toEqual([key("middle")]);
  expect(place().places.has(key("last"))).toBe(false);
  links[key("middle")] = key("b");
  expect(place().unknown.size).toBe(0);
  expect(place().places.get(key("last"))).toEqual({ metaId: "Bakery", role: "started" });
});

it("groups a Meta's threads with those below it, and leaves one that works alone a row", () => {
  const metas = new Map(
    [
      meta("Bakery", "area", { lead: "b" }),
      meta("Oven", "project", { lead: "o", helper: "h", parents: ["Bakery"] }),
      meta("Timer", "mission", { lead: "t", parents: ["Oven"] }),
      meta("Garden", "area", { lead: "g" }),
      // Nobody leads it, but what is below it still belongs together.
      meta("Runs", "area"),
      meta("Run", "mission", { lead: "r", parents: ["Runs"] }),
      // Its project has no thread to bring in.
      meta("Desk", "area", { lead: "d" }),
      meta("Idea", "project", { parents: ["Desk"] }),
    ].map((entry) => [entry.id, entry]),
  );
  const keys = ["b", "o", "h", "t", "g", "r", "d", "new"].map(key);
  const { places } = placeMetaThreads(attachedThreads(metas.values()), keys, (from) =>
    from === key("new") ? key("g") : null,
  );
  const { groups, links, outers } = groupMetas({ metas, places, threadKeys: new Set(keys) });
  expect(Object.fromEntries([...groups].map(([id, group]) => [id, group?.name ?? null]))).toEqual({
    Bakery: "Bakery",
    Oven: "Oven",
    Timer: "Bakery",
    Garden: null,
    Runs: "Runs",
    Run: "Runs",
    Desk: null,
    Idea: null,
  });
  expect(links).toEqual({ "meta:Oven": "meta:Bakery" });
  expect([...outers.values()]).toEqual([{ id: "meta:Bakery", name: "Bakery" }]);
});

it("keeps a waiting branch reachable when only started threads fold, including after restoring choices", () => {
  const tree = sections(
    [
      meta("Area", "area", { helper: "h" }),
      meta("Shop", "project", { lead: "s", parents: ["Area"] }),
    ],
    ["h", "s", "run"],
    { startedBy: { run: "s" }, waiting: ["run"] },
  );
  const rows = (saved: unknown) => metaRows(tree, decodeMetasView(saved).unfolded, key);
  const first = rows(null);
  expect(first.map((row) => row.key)).toEqual([
    "meta-kind:area",
    "meta:Area",
    "meta:Shop",
    "meta:Area:env:h",
  ]);
  expect(first[2]).toMatchObject({ below: 1, unfolded: false, node: { waitsBelow: true } });
  const expanded = rows({ unfolded: { Area: "false", Shop: true } });
  expect(expanded[3]).toMatchObject({ thread: "run", rails: ["solid", "dashed"] });
  expect(expanded[4]).toMatchObject({ thread: "h", rails: ["solid"] });
  expect(rows({ unfolded: { Area: false, Shop: true } }).map((row) => row.key)).toEqual([
    "meta-kind:area",
    "meta:Area",
  ]);
});

it("keeps valid choices when the saved arrangement or folds are damaged", () => {
  expect(
    decodeMetasView({
      arrangement: "other",
      showStarted: false,
      unfolded: [true],
      kindIconSize: "huge",
    }),
  ).toEqual({
    arrangement: "metas",
    showStarted: false,
    unfolded: {},
    kindLabel: "icon",
    kindPlace: "after",
    kindStyle: "()",
    kindIconSize: "medium",
    kindIconColor: "normal",
  });
  expect(
    decodeMetasView({
      arrangement: "by-meta",
      unfolded: { one: false, two: "true" },
      kindStyle: ":",
    }),
  ).toMatchObject({
    kindStyle: ":",
    arrangement: "by-meta",
    showStarted: true,
    unfolded: { one: false },
  });
});

it("knows the kind each leading thread leads, and leaves it out of a title that says it", () => {
  const metas = [
    meta("Bakery", "area", { lead: "b", helper: "h" }),
    meta("Oven", "project", { lead: "o" }),
    meta("Old", "mission", { lead: "x", closed: true }),
  ];
  expect([...leadKinds(new Map(metas.map((entry) => [entry.id, entry])))]).toEqual([
    [key("b"), "area"],
    [key("o"), "project"],
  ]);
  for (const title of ["Bakery (Area)", "Bakery [area]", "Bakery \u2013 Area ", "Area: Bakery"])
    expect(titleWithoutKind(title, "area")).toBe("Bakery");
  const kept = ["Bakery (Project)", "Bakery Area", "Area Bakery", "Play-area", "(Area)"];
  for (const title of [...kept, "calculate(area)", "cache[area]", "[area].value"])
    expect(titleWithoutKind(title, "area")).toBe(title);
});

it("leaves out every way it can write the kind itself", () => {
  const written = KIND_PLACES.map((place) =>
    [...KIND_WRAPPERS, ...KIND_SEPARATORS].map((style) => {
      const words = kindWords("project", style, place);
      return place === "before" ? `${words}Oven` : `Oven${words}`;
    }),
  );
  expect(written).toEqual([
    [
      "Oven (Project)",
      "Oven [Project]",
      "Oven {Project}",
      "Oven - Project",
      "Oven \u2014 Project",
      "Oven \u00b7 Project",
      "Oven | Project",
      "Oven / Project",
      "Oven: Project",
    ],
    [
      "(Project) Oven",
      "[Project] Oven",
      "{Project} Oven",
      "Project - Oven",
      "Project \u2014 Oven",
      "Project \u00b7 Oven",
      "Project | Oven",
      "Project / Oven",
      "Project: Oven",
    ],
  ]);
  for (const title of written.flat()) expect(titleWithoutKind(title, "project")).toBe("Oven");
});
