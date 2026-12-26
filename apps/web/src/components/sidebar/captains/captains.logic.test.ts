import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../../test-fixtures";
import { captainName, replyPreview, resolveCaptains } from "./captains.logic";

const thread = (id: string, title: string, at: string, more: object = {}): EnvironmentThreadShell =>
  makeThreadFixture({
    id: ThreadId.make(id),
    title,
    latestUserMessageAt: `2026-01-01T${at}:00.000Z`,
    ...more,
  });

it("lists open threads titled [Capt] or [Captain], those waiting on the user first, then the latest activity", () => {
  const older = thread("older", "[Captain] Older", "08:00");
  const newer = thread("newer", "[capt]Newer", "11:00");
  const asks = thread("asks", "[CAPT] Asks", "07:00", { hasPendingUserInput: true });
  const approves = thread("approves", "[Capt] Approves", "06:00", { hasPendingApprovals: true });
  // Waiting, but snoozed: the list doesn't count it as Needs input, so neither does the hat.
  const snoozed = thread("snoozed", "[Capt] Snoozed", "05:00", { hasPendingUserInput: true });
  const hidden = thread("hidden", "[Capt] Hidden", "12:00");
  const mentions = thread("mentions", "Ask the [Capt] about it", "12:00", {
    hasPendingUserInput: true,
  });
  const captains = resolveCaptains({
    listed: [snoozed, approves, older, hidden, mentions, asks, newer],
    waiting: [mentions, asks, approves],
    filteredKeys: new Set(["hidden"]),
    keyOf: (candidate) => candidate.id,
  });
  expect(captains.threads.map((captain) => captain.id)).toEqual([
    "asks",
    "approves",
    "newer",
    "older",
    "snoozed",
  ]);
  expect(captains).toMatchObject({ needInput: 1, needApproval: 1 });
  expect(captains.threads.map((captain) => captainName(captain.title)).slice(2, 4)).toEqual([
    "Newer",
    "Older",
  ]);
});

it("previews the first lines of a reply that say something", () => {
  const report = [
    "# Status",
    "**Now:**",
    "```sh",
    "vp test",
    "```",
    "| a | b |",
    "",
    "- **Four** decisions wait, see [Build](https://example.com/build)",
    "- Tests pass.",
    "- Third line",
  ].join("\n");
  expect(replyPreview(report)).toBe("Four decisions wait, see Build · Tests pass.");
});
