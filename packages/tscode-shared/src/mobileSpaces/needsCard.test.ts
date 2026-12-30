import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { needsReplacement, readListedNeeds, relatedListedNeeds } from "./listedNeeds.ts";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  answeredHere,
  canDeliverNeedsReply,
  createNeedsDraft,
  isInMessageBox,
  pendingReplySettings,
} from "./needsCardDraft.ts";
import { expect, it } from "vite-plus/test";

import { acceptAnswerTap, allCardOptionsPicked, allOptionsPicked } from "./allOptionsPicked.ts";
import { cardRows, type CardNeed, readNeedsCard, replyFor } from "./needsCard.logic.ts";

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

it("requires a current option for every need, even one answered elsewhere", () => {
  const done = only("Needs you: Do · under a minute\nsign in");
  const page = only("Needs you: answer on the page with Send: [Plan](https://x.invalid)");
  const words = only(decide("Which day?"));
  const picked = () => ({ reply: "done" });
  expect(allOptionsPicked([], picked)).toBe(false);
  expect(allOptionsPicked([done], picked)).toBe(true);
  expect(allOptionsPicked([done, page], picked)).toBe(false);
  expect(allOptionsPicked([done, words], picked)).toBe(false);
  expect(allOptionsPicked([done], () => ({ words: "done" }))).toBe(false);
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

it("ignores the second tap even after a question advances or a Send button takes its place", () => {
  const first = { pageX: 70, pageY: 280 };
  const nearby = { pageX: 80, pageY: 290 };
  const other = { pageX: 72, pageY: 350 };
  expect(acceptAnswerTap(first, 0)).toBe(true);
  expect(acceptAnswerTap(nearby, 220)).toBe(false);
  expect(acceptAnswerTap(first, 300)).toBe(true);
  expect(acceptAnswerTap(other, 420)).toBe(true);
  expect(acceptAnswerTap(undefined, 520)).toBe(false);
  expect(acceptAnswerTap(undefined, 730)).toBe(true);
  expect(acceptAnswerTap(first, 820)).toBe(false);
});

it("offers a reply only on a fresh final pick and leaves a failed send for the user", async () => {
  const draft = createNeedsDraft();
  const needs = [
    only(decide('D1, pick (reply "D1 A" or "D1 B")')),
    only("Needs you: Do · a few minutes\nD2, sign in"),
  ];
  draft.answer(needs, 0, { words: "tomorrow" });
  expect(draft.answer(needs, 1, { reply: "done" })).toBeUndefined();
  expect(draft.answer(needs, 0, null)).toBeUndefined();
  expect(draft.answer(needs, 0, { reply: "A" })).toBe("D1 A, D2 done");
  await draft.send("D1 A, D2 done", async () => "failed");
  expect(draft.answer(needs, 0, { reply: "B" })).toBeUndefined();
  expect(draft.read().text).toBe("D1 B, D2 done");
});

it("hands the preview to the editor once and never also sends it from the card", async () => {
  const draft = createNeedsDraft();
  const need = only("Needs you: Do · a few minutes\nD1, sign in");
  expect(draft.answer([need], 0, { reply: "done" })).toBe("D1 done");
  let text = "Already typed";
  const append = () => {
    text += "\n" + draft.read().text;
    return true;
  };
  draft.edit("D1 done", append);
  draft.edit("D1 done", append);
  const sent: string[] = [];
  const send = async () => {
    sent.push(draft.read().text);
    return "sent" as const;
  };
  await draft.send("D1 done", send);
  expect(text).toBe("Already typed\nD1 done");
  expect(sent).toEqual([]);
  draft.answer([need], 0, null);
  expect(draft.answer([need], 0, { reply: "done" })).toBeUndefined();
  draft.answer([need], 0, { words: "tomorrow" });
  await Promise.all([draft.send("D1: tomorrow", send), draft.send("D1: tomorrow", send)]);
  await draft.send("D1: tomorrow", send);
  expect(sent).toEqual(["D1: tomorrow"]);
});

it("stops a card send when a question or approval has reached only one feed", () => {
  const shell = { hasPendingApprovals: false, hasPendingUserInput: false };
  const pending = { approvals: [], userInputs: [] };
  expect(canDeliverNeedsReply(shell, pending)).toBe(true);
  expect(canDeliverNeedsReply({ ...shell, hasPendingUserInput: true }, pending)).toBe(false);
  expect(canDeliverNeedsReply({ ...shell, hasPendingApprovals: true }, pending)).toBe(false);
  expect(canDeliverNeedsReply(shell, { ...pending, userInputs: [{}] })).toBe(false);
  expect(canDeliverNeedsReply(shell, { ...pending, approvals: [{}] })).toBe(false);
});

it("requires the composer when it has a different permission, interaction mode or model", () => {
  const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "one" };
  const thread = {
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
  } as const;
  expect(pendingReplySettings(thread, {})).toBe(false);
  expect(pendingReplySettings(thread, { ...thread, modelSelection: { ...modelSelection } })).toBe(
    false,
  );
  expect(pendingReplySettings(thread, { runtimeMode: "approval-required" })).toBe(true);
  expect(pendingReplySettings(thread, { interactionMode: "plan" })).toBe(true);
  expect(
    pendingReplySettings(thread, { modelSelection: { ...modelSelection, model: "two" } }),
  ).toBe(true);
});

it("releases Edit first without sending or editing the box, then holds an uncertain reply for exact retry", async () => {
  const draft = createNeedsDraft();
  const needs = [only("Needs you: Do · a few minutes\nD1, check it")];
  draft.answer(needs, 0, { reply: "done" });
  const text = draft.read().text;
  draft.edit(text, () => true);
  draft.sendHereInstead(text);
  expect(draft.read()).toMatchObject({ edited: null, text, state: "idle" });
  draft.answer(needs, 0, null);
  expect(draft.answer(needs, 0, { reply: "done" })).toBeUndefined();
  await draft.send(text, async () => "unknown");
  draft.answer(needs, 0, { words: "later" });
  expect(draft.read().text).toBe(text);
  await draft.send(text, async () => "failed");
  expect(draft.read().state).toBe("unknown");
  await draft.send(text, async () => "sent");
  expect(draft.read().state).toBe("sent");
});

it("only takes the report’s own pick and names it even with the other approval hidden", () => {
  const report = [
    "Needs you: Approve · under a minute\n[Maps](t3-thread://v2/env/maps) publish the route",
    "Needs you: Approve · a few minutes\nMay I email the printer?",
  ].join("\n\n");
  const listed = readListedNeeds(report, {
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make("lead"),
  });
  const { needs } = readNeedsCard(report, undefined, listed?.details)!;
  const before = needsReplacement(report, listed, false, false);
  expect(cardRows(needs, before.mixed).shown.map(({ need }) => !!need.listed)).toEqual([
    true,
    false,
  ]);
  const after = needsReplacement(report, listed, true, false);
  const { shown } = cardRows(needs, after.mixed);
  expect(shown.map(({ need }) => need.words)).toEqual(["May I email the printer?"]);
  const draft = createNeedsDraft();
  draft.answer(needs, 0, { reply: "yes" });
  expect(draft.read().text).toBe("");
  expect(draft.answer(needs, shown[0]!.index, { reply: "yes" })).toBe(
    "May I email the printer?: yes",
  );
});

it("keeps unrelated links answerable and excludes a pick that moved to the panel", () => {
  const text = [
    "Needs you: Approve · under a minute\n[Print](t3-thread://v2/env/print) release",
    "Needs you: Do · a few minutes\n[Maps](t3-thread://v2/env/maps) review",
  ].join("\n\n");
  const report = readListedNeeds(text, {
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make("lead"),
  });
  const listed = relatedListedNeeds(
    report,
    new Map(),
    {
      shells: new Map(),
      teams: [],
      parentOf: (key) => (key === "env:print" ? "env:lead" : null),
    },
    "env:lead",
  );
  const { mixed, replaced } = needsReplacement(text, listed, true, false);
  expect(replaced).toBe(false);
  const { needs } = readNeedsCard(text, undefined, listed?.details)!;
  const { shown } = cardRows(needs, mixed);
  expect(shown.map(({ index }) => index)).toEqual([1]);
  expect(buttons(shown[0]!.need)).toEqual(["Done"]);
  const answers = { 0: { reply: "yes" }, 1: { reply: "done" } };
  expect(replyFor(needs, answers)).toBe("[Maps](t3-thread://v2/env/maps) review: done");
  // A pick left out of Edit first still needs to go out if its row returns.
  const moved = { answers, edited: answeredHere(answers, needs) };
  expect(isInMessageBox(moved, needs)).toBe(true);
  expect(isInMessageBox(moved, readNeedsCard(text)!.needs)).toBe(false);
  // Typed or picked, the message box holds the same answer.
  expect(isInMessageBox({ answers, edited: { 1: { words: "done" } } }, needs)).toBe(true);
  const done = { 1: { reply: "done" } };
  expect(allCardOptionsPicked(needs, done)).toBe(true);
  // The first row may turn out to be unrelated. Sending now would leave it without buttons.
  const undecided = new Set([report!.links[0]!.detail]);
  const pending = readNeedsCard(text, undefined, undefined, undecided)!.needs;
  expect(allCardOptionsPicked(pending, done)).toBe(false);
});

it("requires words when nothing identifies an approval beside a listed one", () => {
  const text =
    "Needs you: Approve · under a minute\n[Map](t3-thread://v2/env/map) publish\n\nNeeds you: Approve · a few minutes";
  const listed = readListedNeeds(text, {
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make("lead"),
  });
  const { needs } = readNeedsCard(text, undefined, listed?.details)!;
  expect(needs[1]).toMatchObject({ choices: [], takesWords: true });
  expect(replyFor(needs, { 1: { reply: "yes" } })).toBe("");
  expect(replyFor(needs, { 1: { words: "Send the proof" } })).toBe("Send the proof");
});

it("keeps the lead’s own bulleted thread link answerable beside a listed one", () => {
  const text = [
    "Needs you: Do · under a minute\n- [Map](t3-thread://v2/env/map) publish",
    "Needs you: Do · a few minutes\n- [Here](t3-thread://v2/env/lead) sign in",
  ].join("\n\n");
  const listed = readListedNeeds(text, {
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make("lead"),
  });
  const card = readNeedsCard(text, undefined, listed?.details);
  expect(card?.needs[0]?.listed).toBe(true);
  expect(cardRows(card!.needs, true).shown.map(({ need }) => buttons(need))).toEqual([["Done"]]);
});
