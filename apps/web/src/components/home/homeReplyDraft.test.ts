import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";

import { editReplyDraft, readReplyDraft, sendReplyDraft } from "./homeReplyDraft";
import type { SendOutcome } from "./overviewSend";

const row = (thread: string, run: string) => ({
  id: `env:${thread}|run:${run}`,
  environmentId: "env" as EnvironmentId,
  threadId: thread as ThreadId,
});

it("sends a draft to its own thread once, and keeps other rows' drafts apart", async () => {
  const first = row("a", "1");
  const newer = row("a", "2");
  const pending = Promise.withResolvers<SendOutcome>();
  const send = vi.fn(() => pending.promise);
  editReplyDraft(first.id, "Go on");
  const sending = sendReplyDraft(first, "enter", send);
  editReplyDraft(first.id, "Changed while sending");
  expect(await sendReplyDraft(first, "button", send)).toBeUndefined();
  expect(await sendReplyDraft(newer, "button", send)).toBeUndefined();
  pending.resolve("sent");
  expect(await sending).toBe("sent");
  expect(send.mock.calls).toEqual([[{ environmentId: "env", threadId: "a" }, "Go on"]]);
  expect(readReplyDraft(first.id).text).toBe("");
});

it("doesn't let Enter repeat a message that may have arrived", async () => {
  const target = row("b", "1");
  const send = vi.fn(async (): Promise<SendOutcome> => {
    throw new Error("The socket closed");
  });
  editReplyDraft(target.id, "Ship it");
  expect(await sendReplyDraft(target, "enter", send)).toBe("unknown");
  editReplyDraft(target.id, "Ship it now");
  expect(await sendReplyDraft(target, "enter", send)).toBeUndefined();
  expect(await sendReplyDraft(target, "button", send)).toBe("unknown");
  expect(send).toHaveBeenCalledTimes(2);
  expect(readReplyDraft(target.id).text).toBe("Ship it now");
});
