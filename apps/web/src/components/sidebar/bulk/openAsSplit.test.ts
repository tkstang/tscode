import { expect, it } from "vite-plus/test";

import { threadsForSplit } from "./openAsSplit";

const thread = (title: string, minute: number) => ({
  title,
  createdAt: `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`,
  group: null,
  latestRun: null,
  latestUserAuthoredMessageAt: null,
  latestUserMessageAt: null,
});

it("keeps the six most recently active threads, in the order they were listed", () => {
  const threads = [5, 1, 8, 3, 7, 2, 6, 4].map((minute) => thread(String(minute), minute));
  expect(threadsForSplit(threads).map((t) => t.title)).toEqual(["5", "8", "3", "7", "6", "4"]);
  expect(threadsForSplit(threads.slice(0, 6))).toEqual(threads.slice(0, 6));
});
