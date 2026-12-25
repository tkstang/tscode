import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { canAnswerInPlace, resolveSidebarRowWait } from "./sidebarAnswer.logic";

const id = RuntimeRequestId.make("request");
const waiting = (
  kind: "user_input" | "command" | "dynamic_tool_call" | null,
  userOnly = false,
) => ({
  source: {
    pendingRuntimeRequest:
      kind === null
        ? null
        : { id, kind, createdAt: DateTime.makeUnsafe(0), ...(userOnly ? { userOnly } : {}) },
  },
});

it.each([
  ["a question", waiting("user_input"), "input", id],
  ["an approval", waiting("command"), "approval", id],
  // Typing into a question card here would put a password in a plain text draft.
  ["a secret or link card", waiting("user_input", true), "input", null],
  ["a subagent's question", waiting(null), "input", null],
  ["a subagent's approval over the thread's own question", waiting("user_input"), "approval", null],
  ["a tool call with no card", waiting("dynamic_tool_call"), "approval", null],
  ["a step outside the thread", waiting(null), "action", null],
  ["a guest's message", waiting(null), "request", null],
] as const)(
  "answers in place only what the thread itself asks: %s",
  (_, thread, status, answers) => {
    expect(resolveSidebarRowWait(thread, status)?.requestId).toBe(answers);
  },
);

const question = (overrides: {
  readonly options?: ReadonlyArray<{ readonly label: string; readonly description: string }>;
  readonly allowCustomAnswer?: boolean;
  readonly required?: boolean;
}) => ({
  id: "question",
  header: "Question",
  question: "Which way?",
  options: [],
  multiSelect: false,
  ...overrides,
});
const inPlace = (...questions: ReadonlyArray<ReturnType<typeof question>>) =>
  canAnswerInPlace({
    kind: "input",
    request: {
      requestId: id,
      createdAt: "2026-12-23T00:00:00.000Z",
      questions,
      responseCapability: "live",
      dismissible: false,
    },
  });

it("leaves a question with nothing to pick or type to the thread", () => {
  const choice = question({
    options: [{ label: "Left", description: "Left" }],
    allowCustomAnswer: false,
  });
  const bare = question({ allowCustomAnswer: false });
  expect(inPlace(question({}))).toBe(true);
  expect(inPlace(choice, question({ allowCustomAnswer: false, required: false }))).toBe(true);
  expect(inPlace()).toBe(false);
  expect(inPlace(bare)).toBe(false);
  expect(inPlace(choice, bare)).toBe(false);
});
