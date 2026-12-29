import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { readListedNeeds } from "./listedNeeds.ts";
import type { EnvironmentThreadShell, ThreadNeed } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { expect, it } from "vite-plus/test";

import { inboxOfKind, inboxSectionsByTime, listInbox } from "./inboxSections.ts";
import {
  aroundClosingNeeds,
  decodeNeeds,
  needName,
  needsOfRun,
  newestWithNeeds,
  parseNeeds,
} from "./replyNeeds.logic.ts";

const said = (...texts: string[]) =>
  ({
    messages: texts.map((text) => ({ role: "assistant", runId: "run", streaming: false, text })),
  }) as unknown as Pick<OrchestrationV2ThreadProjection, "messages">;

it("reads a need from its two lines, up to a blank line or the next need", () => {
  expect(
    parseNeeds(
      [
        "Needs you: Approve · under a minute",
        'D2, merge the docs fix (reply "D2 yes")',
        "",
        "**Needs you:** Review + Decide · 10+ minutes · no rush",
        'D1, pick a layout (reply "D1 A" or "D1 B")',
        "",
        "Needs you: Do · five minutes",
        "",
        "Needs you: Do · a few minutes",
        "Needs you: Approve · under a minute",
        "D3",
      ].join("\n"),
    ),
  ).toEqual([
    { kinds: ["approve"], time: "under a minute", noRush: false, what: "merge the docs fix" },
    { kinds: ["review", "decide"], time: "10+ minutes", noRush: true, what: "pick a layout" },
    { kinds: ["do"], time: null, noRush: false, what: "" },
    { kinds: ["do"], time: "a few minutes", noRush: false, what: "" },
    { kinds: ["approve"], time: "under a minute", noRush: false, what: "" },
  ]);
});

it("reads the one-line form that older sessions keep", () => {
  expect(
    parseNeeds(
      [
        "All checks pass.",
        "",
        'Needs you: Approve · under a minute · D2, merge the docs fix (reply "D2 yes")',
        '**Needs you:** Review + Decide · 10+ minutes · no rush · D1, pick a [layout](https://x.invalid/a) (reply "D1 A" or "D1 B")',
        "- Needs you: Do · a few minutes · sign in to the app",
        "Needs you: Do · five minutes · call the bank",
        "Needs you: Approve · under a minute · D1",
        "Needs you: answer on the page with Send: [Plan](https://x.invalid)",
      ].join("\n"),
    ),
  ).toEqual([
    { kinds: ["approve"], time: "under a minute", noRush: false, what: "merge the docs fix" },
    { kinds: ["review", "decide"], time: "10+ minutes", noRush: true, what: "pick a layout" },
    { kinds: ["do"], time: "a few minutes", noRush: false, what: "sign in to the app" },
    { kinds: ["do"], time: null, noRush: false, what: "call the bank" },
    { kinds: ["approve"], time: "under a minute", noRush: false, what: "" },
    { kinds: ["review", "decide"], time: null, noRush: false, what: "Answer on the page" },
  ]);
});

it.each([
  ["nothing", "Needs you: nothing"],
  ["words of its own", "Needs you: your approval to merge"],
  ["a kind it doesn't know", "Needs you: Approve + Pay · under a minute · the invoice"],
  ["an example in code", "```text\nNeeds you: Approve · under a minute · D1\n```"],
])("names no need for %s", (_, text) => {
  expect(parseNeeds(text)).toEqual([]);
});

it("reads the closing block alone, not a quote, an example or an earlier one", () => {
  const closing = "Needs you: Do · a few minutes\r\nSign in";
  const need = { kinds: ["do"], time: "a few minutes", noRush: false, what: "Sign in" };
  expect(
    parseNeeds(
      `Needs you: Approve · under a minute\r\nmerge it\r\n\r\nThat is done since.\r\n${closing}`,
    ),
  ).toEqual([need]);
  expect(parseNeeds(`${closing}\r\n\r\n> Needs you: Approve · under a minute`)).toEqual([need]);
  // Only spaces and tabs make a blank line.
  expect(parseNeeds("Needs you: Review\n\u00a0\nOn it.\nNeeds you: Do\nrun")).toHaveLength(2);
  expect(parseNeeds("Needs you: Do · a few minutes\rSign in")).toEqual([need]);
  expect(parseNeeds("Needs you: Do · a few minutes\n> Needs you: Approve")).toEqual([
    { ...need, what: "" },
  ]);
  // Words that run on belong to their need, so the ones before it still count.
  expect(
    parseNeeds(`Needs you: Approve · under a minute\nmerge it\nonce green\n\n${closing}`),
  ).toHaveLength(2);
});

it("takes away formatting and leaves names as they are", () => {
  const what = (text: string) => parseNeeds(`Needs you: Do · a few minutes\n${text}`)[0]?.what;
  expect(what("D1, run `npm run db_migrate` on **both** Macs")).toBe(
    "run npm run db_migrate on both Macs",
  );
  expect(what("open snake_case_name and *other_name")).toBe("open snake_case_name and *other_name");
  expect(what("`*.json` and `**/a/**`")).toBe("*.json and **/a/**");
  expect(what('**D1, run `x_y`** (reply "D1 done")')).toBe("run x_y");
  expect(parseNeeds("**Needs you: Do · a few minutes · sign in**")[0]?.what).toBe("sign in");
});

it("puts what work waits on first, then approve, decide, do and review by their first step", () => {
  const needs = needsOfRun(
    said(
      [
        "Needs you: Approve · under a minute · no rush · later",
        "Needs you: Review + Decide · 10+ minutes · the design",
        "Needs you: Do · a few minutes · sign in",
        "Needs you: Decide · a few minutes · the name",
      ].join("\n"),
    ),
    "run",
  );
  expect(needs.map(needName)).toEqual(["Decide", "Do", "Review + Decide", "Approve"]);
});

it("takes the needs from the last message and the words from the fuller lines before it", () => {
  const needs = needsOfRun(
    said(
      [
        "The whole answer.",
        "Needs you: Approve · under a minute · D1, merge the docs fix",
        "Needs you: Approve · under a minute · D2, merge the icons",
        "Needs you: Do · a few minutes · settled since",
      ].join("\n"),
      "Needs you: Approve · under a minute · D1\nNeeds you: Approve · under a minute · D2",
    ),
    "run",
  );
  expect(needs.map(({ what }) => what)).toEqual(["merge the docs fix", "merge the icons"]);

  // Only D2 is left, or nothing says which of the two is.
  const before = [
    "Needs you: Approve · under a minute · D1, merge the release",
    "Needs you: Approve · under a minute · D2, send the email",
  ].join("\n");
  const left = (last: string) => needsOfRun(said(before, last), "run").map(({ what }) => what);
  expect(left("Needs you: Approve · under a minute\nD2")).toEqual(["send the email"]);
  expect(left("Needs you: Approve · under a minute\nsend it")).toEqual(["send it"]);
  expect(left("Needs you: Approve · under a minute")).toEqual([""]);
  // An earlier request's words go to one need alone.
  expect(
    left("Needs you: Approve · under a minute\nD1\n\nNeeds you: Approve · under a minute"),
  ).toEqual(["merge the release", "send the email"]);
  const one = said(
    "Needs you: Approve · under a minute\nD1, merge it",
    "Needs you: Approve · under a minute\nD1\n\nNeeds you: Approve · under a minute",
  );
  expect(needsOfRun(one, "run").map(({ what }) => what)).toEqual(["merge it", ""]);
  expect(
    needsOfRun(said("Needs you: Do · a few minutes · x", "Needs you: nothing"), "run"),
  ).toEqual([]);
});

it("keeps saved needs only when it can read them all", () => {
  const need = { kinds: ["do"], time: null, noRush: false, what: "x" };
  expect(decodeNeeds([need])).toEqual([need]);
  expect(decodeNeeds([need, { ...need, kinds: ["pay"] }])).toBeUndefined();
  expect(decodeNeeds("x")).toBeUndefined();
});

it("reads a range written with either dash", () => {
  const time = (said: string) => parseNeeds(`Needs you: Do · ${said} · no rush\nsign in`)[0];
  for (const said of ["15-30 minutes", "15–30 minutes"])
    expect(time(said)).toEqual({
      kinds: ["do"],
      time: "15-30 minutes",
      noRush: true,
      what: "sign in",
    });
  expect(time("30+ minutes")?.time).toBe("30+ minutes");
  expect(time("20-40 minutes")?.time).toBeNull();
});

it("lists requests, then blocked threads by the time of their most urgent need", () => {
  const blocked = (key: string, time?: ThreadNeed["time"], noRush = false) => ({
    key,
    thread: {
      replyAsks: true,
      ...(time === undefined
        ? {}
        : { replyNeeds: [{ kinds: ["do"], time, noRush, what: "" }] satisfies ThreadNeed[] }),
    },
  });
  const rows = [
    blocked("plain"),
    blocked("later", "a few minutes", true),
    blocked("long", "10+ minutes"),
    { key: "asks", thread: {} },
    blocked("short", "a few minutes"),
    blocked("longest", "30+ minutes"),
    blocked("range", "5-15 minutes"),
    blocked("quick", "1-5 minutes"),
  ];
  const listed = inboxSectionsByTime(rows, (row) => row.thread as EnvironmentThreadShell);
  expect(
    listed.map((item) => ("count" in item ? `${item.title} ${item.count}` : item.key)),
  ).toEqual([
    "Questions and approvals 1",
    "asks",
    "1-5 minutes 1",
    "quick",
    "A few minutes 2",
    "short",
    "later",
    "5-15 minutes 1",
    "range",
    "10+ minutes 1",
    "long",
    "30+ minutes 1",
    "longest",
    "No time given 1",
    "plain",
  ]);
});

it("shows one kind of need, and everything again once no thread has it", () => {
  const row = (key: string, ...kinds: ThreadNeed["kinds"][]) => ({
    key,
    thread: { replyNeeds: kinds.map((each) => ({ kinds: each })) },
  });
  const rows = [row("both", ["review", "decide"]), row("two", ["do"], ["decide"]), row("plain")];
  const of = (chosen: "decide" | "approve") => {
    const {
      kinds,
      kind,
      rows: listed,
    } = inboxOfKind(rows, (each) => each.thread as unknown as EnvironmentThreadShell, chosen);
    return { kinds, kind, listed: listed.map(({ key }) => key) };
  };
  const kinds = [
    { kind: "decide", count: 2 },
    { kind: "do", count: 1 },
    { kind: "review", count: 1 },
  ];
  expect(of("decide")).toEqual({ kinds, kind: "decide", listed: ["both", "two"] });
  expect(of("approve")).toEqual({ kinds, kind: null, listed: ["both", "two", "plain"] });
});

it("orders each section by the chosen sort, with idle threads last", () => {
  const at = (minute: number) => `2026-01-01T00:${minute}:00.000Z`;
  const row = (key: string, mine: number, ended: number, replyAsks = false) => ({
    key,
    thread: {
      title: key,
      createdAt: at(10),
      latestUserAuthoredMessageAt: at(mine),
      latestRun: { completedAt: at(ended) },
      ...(replyAsks ? { replyAsks } : {}),
    } as unknown as EnvironmentThreadShell,
  });
  const rows = [row("c", 12, 40), row("b", 20, 21), row("z", 30, 31, true)];
  const idle = [row("e", 11, 50), row("d", 22, 23)];
  const keys = (sort: "mine" | "recent" | "name") =>
    listInbox({ rows, idle, sort, threadOf: ({ thread }) => thread }).map((item) => item.key);
  const listed = (requests: string[], resting: string[]) => [
    "inbox-requests",
    ...requests,
    "inbox-blocked",
    "z",
    "inbox-idle",
    ...resting,
  ];
  expect(keys("mine")).toEqual(listed(["b", "c"], ["d", "e"]));
  expect(keys("recent")).toEqual(listed(["c", "b"], ["e", "d"]));
  expect(keys("name")).toEqual(listed(["b", "c"], ["d", "e"]));
});

it("finds where the needs a message closes with start and end, whatever their form", () => {
  const said = "All checks pass.\n\n";
  for (const needs of [
    'Needs you: Decide · under a minute\nD1, pick one (reply "D1 A" or "D1 B")',
    "Needs you: nothing",
    "Needs you: your approval to merge",
    "**Needs you:** pick one\n- A: local\n- B: cheaper",
    "Needs you: Decide · under a minute\nD1, pick\n- A: local\n- B: cheaper",
    "Needs you: Do · a few minutes\nsign in\n\nNeeds you: your approval",
  ])
    expect(aroundClosingNeeds(`${said}${needs}\n`)).toEqual({
      before: said,
      after: expect.stringMatching(/^\s*$/),
    });
  expect(aroundClosingNeeds("- **Done:** all\n- **Needs you:** nothing")).toEqual({
    before: "- **Done:** all\n",
    after: "",
  });
  // What follows stays.
  expect(
    aroundClosingNeeds("Needs you: Do · a few minutes\nsign in\n\nThe branch is open."),
  ).toEqual({
    before: "",
    after: "\nThe branch is open.",
  });
});

it("leaves needs alone when anything else can be among them", () => {
  const code = "```sh\nrun\n```";
  for (const needs of [
    `Needs you: run this\n\n${code}`,
    `Needs you: nothing\n${code}`,
    `Needs you: Do · a few minutes\nrun this:\n${code}`,
    `Needs you: Do · a few minutes\nrun\n\n${code}\n\nNeeds you: Approve · under a minute\nmerge`,
    "- **Needs you:** your approval\n- **Next:** the merge",
    "- Needs you: Review · under a minute\n- Next: publish",
    "Needs you: nothing\n- **Next:** the merge",
    "Needs you: your approval\n- **Next:** the merge",
    "Needs you: nothing\nTomorrow I go on.",
    "Needs you: your approval\n## Next",
    "Needs you: Do · a few minutes\n## Results\nAll checks pass.",
    "Needs you: Approve · merge\n> The report",
    "Needs you: Do · a few minutes\n| a | b |",
  ])
    expect([needs, aroundClosingNeeds(needs)]).toEqual([needs, "unclear"]);
  for (const text of [
    "Needs you: is what the line says.\n\nIt closes a reply.",
    "> Needs you: nothing",
    "```\nNeeds you: nothing\n```",
    "~~~\nNeeds you: nothing\n~~~",
    "An example:\n\n    Needs you: nothing",
  ])
    expect([text, aroundClosingNeeds(text)]).toEqual([text, null]);
});

it("takes the newest reply with needs, in any form", () => {
  const message = (id: string, text: string) => ({ id, text });
  const old = message("old", "Needs you: Do · a few minutes\nsign in");
  const plain = message("plain", "- **Needs you:** your approval\n- **Next:** the merge");
  const other = message("other", "Done.");
  const newest = (...entries: Array<{ readonly id: string; readonly text: string }>) =>
    newestWithNeeds(entries, (entry) => entry)?.id;
  expect(newest(old, other)).toBe("old");
  expect(newest(old, plain, other)).toBe("plain");
  expect(newest(other)).toBeUndefined();
  expect(newestWithNeeds([old, plain], (entry) => (entry === plain ? null : entry))).toBe(old);
});

it("takes only a leading thread link in a closing need, in source order across machines", () => {
  const owner = { environmentId: EnvironmentId.make("desk"), threadId: ThreadId.make("list") };
  const report = [
    "[Aside](t3-thread://v2/desk/aside)",
    "Needs you: Do · 10+ minutes\n[Travel](t3-thread://v2/laptop/list) and [Aside](t3-thread://v2/desk/aside)",
    "Needs you: Do · under a minute\n[Self](t3-thread://v2/desk/list) and [Aside](t3-thread://v2/desk/aside)",
    "Needs you: Review · under a minute\n[Old](t3-thread://v1/old)",
    "Needs you: Review · under a minute\n**D1:** [Maps](t3-thread://v2/desk/maps%3Anorth)",
    "Needs you: Approve · under a minute\nD2: may I send the draft to [Mobile](t3-thread://v2/desk/mobile)?",
    "Needs you: Review · under a minute\n[Draft](https://example.com) for [Maps](t3-thread://v2/desk/maps)",
    "Needs you: Do · under a minute\nD3, [Aside](t3-thread://v2/desk/aside)",
    "Needs you: Approve · under a minute\n- D4. *[Guide](t3-thread://v2/desk/guide)*",
    "Needs you: Approve · a few minutes\n[Again](t3-thread://v2/laptop/list)",
    "Needs you: answer on the page with Send: [Page](t3-thread://v2/desk/page)",
  ].join("\n\n");
  const listed = readListedNeeds(report, owner)!;
  expect([...listed.openThreads(() => true)]).toEqual([
    ["laptop:list", "Travel"],
    ["desk:maps%3Anorth", "Maps"],
    ["desk:guide", "Guide"],
  ]);
  expect(listed.details.size).toBe(4);
  expect(listed.all).toBe(false);
});
