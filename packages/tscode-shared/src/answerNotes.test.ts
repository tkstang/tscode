import { closedUnanswered } from "@t3tools/client-runtime/state/closed-question";
import { describe, expect, it } from "vite-plus/test";

import {
  answersOnPick,
  buildPendingUserInputAnswers,
  closingAnswers,
  isReplyInText,
  replyInTextAnswers,
  setPendingUserInputCustomAnswer as type,
  togglePendingUserInputOptionSelection as pick,
} from "./answerNotes.ts";

const single = {
  id: "q",
  question: "Did it work?",
  options: [{ label: "I have notes" }, { label: "Skip" }],
};
const multiple = { ...single, multiSelect: true };
const valued = { ...single, options: [{ label: "Fast", value: "fast" }] };
const resume = {
  id: "q",
  question: "This session is 2h 5m old and uses 210,000 tokens. Compact it before continuing?",
  options: [{ label: "Compact and continue" }],
};
const answer = (question: typeof single, draft: Parameters<typeof pick>[1]) =>
  buildPendingUserInputAnswers([question], { q: draft ?? {} })?.q;

it("leaves the whole request for Submit if any pick can carry more than a single choice", () => {
  const draft = pick(single, undefined, "Skip");
  const last = { ...single, id: "last" };
  expect(answersOnPick([single], { q: draft })).toEqual({ q: "Skip" });
  for (const other of [multiple, { ...single, minSelections: 1 }])
    expect(answersOnPick([other, last], { q: draft, last: draft })).toBeNull();
  for (const extra of [
    { customAnswer: "why" },
    { attachmentCount: 1 },
    { attachmentsBlocked: true },
  ])
    expect(answersOnPick([single, last], { q: { ...draft, ...extra }, last: draft })).toBeNull();
});

describe("a note beside a pick", () => {
  it.each([
    { name: "single choice", question: single, sent: "I have notes\n\nNote: it flickers" },
    { name: "several choices", question: multiple, sent: ["I have notes", "Note: it flickers"] },
  ])("sends both, whichever came first: $name", ({ question, sent }) => {
    const typedFirst = pick(question, type(question, undefined, "it flickers"), "I have notes");
    const pickedFirst = type(question, pick(question, undefined, "I have notes"), "it flickers ");
    expect(answer(question, typedFirst)).toEqual(sent);
    expect(answer(question, pickedFirst)).toEqual(sent);
  });

  it("waits for an attachment even when both the pick and its note are ready", () => {
    const both = pick(single, type(single, undefined, "see image"), "I have notes");
    expect(answer(single, { ...both, attachmentsBlocked: true })).toBeUndefined();
  });

  it("leaves the text alone once the pick is taken back", () => {
    const both = pick(single, type(single, undefined, "neither"), "Skip");
    expect(answer(single, pick(single, both, "Skip"))).toBe("neither");
  });

  it.each([
    { name: "options with values", question: valued, option: "fast" },
    {
      name: "declared free text, such as Muse's",
      question: { ...single, allowCustomAnswer: true },
      option: "Skip",
    },
    {
      name: "an optional form field, such as Antigravity's",
      question: { ...single, required: false },
      option: "Skip",
    },
    {
      name: "a prefilled answer",
      question: { ...single, initialAnswer: "default" },
      option: "Skip",
    },
    { name: "Claude's resume question", question: resume, option: "Compact and continue" },
  ])("keeps the exact option where a program matches it: $name", ({ question, option }) => {
    const draft = pick(question, type(question, undefined, "please"), option);
    expect(answer(question, draft)).toBe(option);
    expect(answersOnPick([question], { q: draft })).toBeNull();
  });
});

describe("closing a question to reply in text", () => {
  it("answers every question of a live request, and is recognized afterwards", () => {
    const other = { ...single, id: "other" };
    const answers = replyInTextAnswers({
      responseCapability: "live",
      questions: [single, other],
    });
    expect(Object.keys(answers ?? {})).toEqual(["q", "other"]);
    expect(isReplyInText(answers)).toBe(true);
    expect(isReplyInText({ q: "Skip" })).toBe(false);
    // Closed with words the thread is answered, but what was typed for the question still wasn't sent.
    const said = closingAnswers(["same text", "same text", "other"], "Hold off");
    expect(said["same text"]).toContain("Hold off");
    expect([isReplyInText(said), closedUnanswered(said), closedUnanswered(answers)]).toEqual([
      false,
      true,
      true,
    ]);
    const typed = "I closed this question without choosing. Can you explain it?";
    expect(closedUnanswered({ q: typed })).toBe(false);
  });

  it.each([
    { name: "a form field", question: { ...single, options: [] } },
    { name: "options with values", question: valued },
    { name: "a choice-only question", question: { ...single, allowCustomAnswer: false } },
  ])("is not offered when a program reads an answer: $name", ({ question }) => {
    expect(
      replyInTextAnswers({ responseCapability: "live", questions: [single, question] }),
    ).toBeNull();
  });
});
