import { expect, it } from "vite-plus/test";

import { type CardNeed, readNeedsCard, replyFor } from "./needsCard.logic.ts";

const buttons = (need: CardNeed | undefined) =>
  need?.choices.map(({ short, name }) => (name === null ? short : `${short} · ${name}`));
const only = (message: string) => {
  const card = readNeedsCard(message);
  expect(card?.needs).toHaveLength(1);
  return card!.needs[0]!;
};
const decide = (words: string) => `Needs you: Decide · under a minute\n${words}`;

it("takes an option's name from the line, or from where the reply explains that question", () => {
  expect(buttons(only(decide('D1, pick one (reply "D1 A: local" or "D1 B: cheaper")')))).toEqual([
    "A · local",
    "B · cheaper",
  ]);
  const line = decide('D1, pick a supplier (reply "D1 A" or "D1 B")');
  const named = (explained: string) => buttons(only(`${explained}\n\n${line}`));
  const both = ["A · Local, in stock", "B · Cheaper"];
  expect(
    named(
      [
        "### D1: Supplier",
        "Two could do it.",
        "- **A: Local, in stock (recommended).** It arrives today.",
        "- **B: Cheaper.** It takes a week.",
        "",
        "### D2: Color",
        "- **A: Red.** Bright.",
      ].join("\n"),
    ),
  ).toEqual(both);
  expect(
    named(
      [
        "- **D1, the supplier**",
        "  - **A (recommended):** Local, in stock. It arrives today.",
        "  - B: Cheaper – a week later",
        "- **D2, the color**",
        "  - **A:** Red",
      ].join("\n"),
    ),
  ).toEqual(both);
});

it("leaves the letter alone where a name isn't certain", () => {
  const line = decide('D1, pick a supplier (reply "D1 A" or "D1 B")');
  const named = (explained: string) => buttons(only(`${explained}\n\n${line}`));
  // Another question's options, none said whose, two different names, prose and a whole sentence.
  expect(named("### D2: Color\n- **A: Red.** Bright.\n- **B: Blue.** Calm.")).toEqual(["A", "B"]);
  expect(named("- **A: Red.** Bright.\n- **B: Blue.** Calm.")).toEqual(["A", "B"]);
  expect(named("**D1**\n- **A: Red.**\n- **B: Blue.**\n\n- **A: Round.**")).toEqual([
    "A",
    "B · Blue",
  ]);
  // What comes after another question, or after the list, and what an example says.
  expect(named("### D1: Supplier\nBoth are fine.\n\n**For D10, a color**\n- A: Red")).toEqual([
    "A",
    "B",
  ]);
  expect(named("D1\n- A: Local\n\nThe sign is next.\n- B: Green")).toEqual(["A · Local", "B"]);
  expect(named("D1\n```\n- A: Red\n```\n- B: Cheaper")).toEqual(["A", "B · Cheaper"]);
  expect(named("D1: Choose a host.\n\nWhich color should it be?\n- A: Red\n- B: Blue")).toEqual([
    "A",
    "B",
  ]);
  expect(named("### D1: Host\n\nWhich of the two?\n- A: Near\n- B: Far")).toEqual([
    "A · Near",
    "B · Far",
  ]);
  expect(named("D1 is open.\nA. Smith asked for it.")).toEqual(["A", "B"]);
  const long =
    "it is in stock and arrives today and nobody has to do anything else about it at all";
  expect(named(`D1\n- **A:** ${long}`)).toEqual(["A", "B"]);
});

it("offers what the line asks for, or what its kind usually takes, and always the user's own words", () => {
  const choices = (kind: string, words = "") => {
    const need = only(`Needs you: ${kind} · a few minutes\nD4, look at it${words}`);
    expect(need.takesWords).toBe(true);
    return need.choices.map(({ reply }) => reply);
  };
  expect(choices("Do")).toEqual(["done"]);
  expect(choices("Approve")).toEqual(["yes"]);
  expect(choices("Review")).toEqual(["looks good"]);
  expect(choices("Decide")).toEqual([]);
  expect(choices("Review + Decide")).toEqual([]);
  expect(choices("Approve", ' (reply "D4 go")')).toEqual(["go"]);
  expect(choices("Review", ' (reply "D4 yes" or what to change)')).toEqual(["yes"]);
  expect(choices("Decide", ' (reply "D4 A", "D4 B" or "D4 …")')).toEqual(["A", "B"]);
  expect(choices("Decide", " (reply with the name)")).toEqual([]);
});

it("shows what a line says about replying that no button can", () => {
  const read = (part: string) => {
    const { choices, takesWords, note } = only(
      `Needs you: Approve · under a minute\nD1, merge ${part}`,
    );
    return [choices.map(({ reply }) => reply), takesWords, note];
  };
  expect(read('(reply "D1 yes" or what to change)')).toEqual([["yes"], true, "or what to change"]);
  expect(read("(reply with your email address)")).toEqual([[], true, "with your email address"]);
  for (const part of [
    'reply "D1 yes" only after CI passes',
    'reply "D1 A" if it is cheap or "D1 B" if not',
    'reply "D1 A: Merge" or "D1 A: Wait"',
    'reply "D2 yes"',
    'reply "D1 A: Merge after CI…" or "D1 B"',
    `reply "D1 A: ${"merge once every check has passed, ".repeat(3)}" or "D1 B"`,
  ])
    expect(read(`(${part})`)).toEqual([[], true, part]);
});

it("keeps everything the message says around its needs", () => {
  const needs = [
    "Needs you: Do · 10+ minutes · no rush",
    "D3, read [the plan](https://x.invalid/plan)",
    "and the notes",
    "",
    "Needs you: your approval to merge",
    "",
    "Needs you: Approve · under a minute",
    '**D2, merge it** (reply "D2 yes")',
    "",
    "Needs you: Do · a few minutes · D1, sign in",
  ].join("\n");
  const card = readNeedsCard(`All done.\n${needs}\n\nThanks.`)!;
  expect(card.before).toBe("All done.\n\nNeeds you: your approval to merge");
  // The other line is above the card, so a copied selection has it once.
  expect([card.source, card.after]).toEqual([
    needs.replace("Needs you: your approval to merge\n\n", ""),
    "Thanks.",
  ]);
  expect(card.needs.map(({ label, words }) => [label, words])).toEqual([
    ["D2", "merge it"],
    ["D1", "sign in"],
    ["D3", "read [the plan](https://x.invalid/plan) and the notes"],
  ]);
  expect(readNeedsCard("Needs you: nothing")).toBeNull();
  // A list, code or the next item of a status among them would get lost.
  expect(readNeedsCard("- Needs you: Review · under a minute\n- Next: publish")).toBeNull();
  expect(readNeedsCard("Needs you: Do · a few minutes\n## Results\nAll pass.")).toBeNull();
  expect(readNeedsCard(decide("D1, pick\n- A\n- B"))).toBeNull();
  expect(
    readNeedsCard(
      "Needs you: Do · a few minutes · a\n\n```sh\nrun\n```\n\nNeeds you: Do · a few minutes · b",
    ),
  ).toBeNull();
});

it("shows a page to answer on as its link, and only with one", () => {
  const card = readNeedsCard("Needs you: answer on the page with Send: [Plan](https://x.invalid)")!;
  expect(card.needs).toMatchObject([
    { onPage: true, words: "[Plan](https://x.invalid)", choices: [], takesWords: false },
  ]);
  expect(readNeedsCard("Needs you: answer on the page")).toBeNull();
});

it("finds the words of repeated needs in the message before", () => {
  const said = 'D1, merge the docs fix (reply "D1 yes")';
  const card = readNeedsCard("Needs you: Approve · under a minute · D1", () => [
    `Needs you: Approve · under a minute\n${said}`,
  ]);
  expect(card?.needs[0]?.words).toBe("merge the docs fix");
});

it("makes one reply that says which need each answer is for", () => {
  const { needs } = readNeedsCard(
    [
      'Needs you: Decide · under a minute\nD1, pick (reply "D1 A" or "D1 B")',
      "Needs you: Do · a few minutes\nD4, sign in",
      "Needs you: Do · 10+ minutes\nwater the plants",
    ].join("\n\n"),
  )!;
  expect(replyFor(needs, {})).toBe("");
  expect(replyFor(needs, { 0: { reply: "A" }, 1: { reply: "done" } })).toBe("D1 A, D4 done");
  expect(replyFor(needs, { 2: { reply: "done" } })).toBe("water the plants: done");
  expect(replyFor(needs, { 0: { words: " neither, wait " }, 1: { reply: "done" } })).toBe(
    "D1: neither, wait\nD4 done",
  );
  expect(replyFor(needs.slice(2), { 0: { reply: "done" } })).toBe("done");
  // Two reviews without a label, and two needs with the same one.
  const alike = (first: string, second: string) =>
    replyFor(
      readNeedsCard(
        `Needs you: Review · a few minutes\n${first}\n\nNeeds you: Review · a few minutes\n${second}`,
      )!.needs,
      { 1: { reply: "looks good" } },
    );
  expect(alike("the design", "the docs")).toBe("the docs: looks good");
  expect(alike("D1, the design", "D1, the docs")).toBe("D1, the docs: looks good");
  // One without a label whose replies name the other's.
  const shared = readNeedsCard(
    `${decide('D1, the release (reply "D1 A" or "D1 B")')}\n\n${decide('the region (reply "D1 A" or "D1 B")')}`,
  )!.needs;
  expect(replyFor(shared, { 0: { reply: "A" }, 1: { reply: "B" } })).toBe(
    "D1, the release: A, D1, the region: B",
  );
});
