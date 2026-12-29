import { restoreBulkDraft, saveBulkDraft } from "@tscode/shared/mobile-spaces/bulkSendDraft";
import { createBulkSendStore, initialBulkSend } from "@tscode/shared/mobile-spaces/bulkSendStore";
import { dueThreadKeys } from "./bulkSendStore";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { knownSkills, sendNotice, skillsNamed, skipReason } from "./bulkSend.logic";
import {
  closeBulkSend,
  editBulkSend,
  leaveOutOfBulkSend,
  openBulkSend,
  reopenBulkSend,
  runBulkSend,
  SEND_TIMEOUT_MS,
  startBulkSendOver,
  useBulkSendStore,
} from "./bulkSendStore";

const skill = (name: string, enabled = true) => ({ name, path: `/${name}/SKILL.md`, enabled });

describe("who gets a bulk message", () => {
  const thread = {
    archivedAt: null,
    settledOverride: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
  };
  const open = {
    source: "threads" as const,
    now: "2026-12-23T12:00:00.000Z",
    thread,
    readOnly: false,
    skills: [skill("council")],
    named: [],
  };

  it.each([
    ["an open thread", open, null],
    ["a question", { ...open, thread: { ...thread, hasPendingUserInput: true } }, /input/],
    ["an approval", { ...open, thread: { ...thread, hasPendingApprovals: true } }, /input/],
    ["a read-only machine", { ...open, readOnly: true }, /read-only/],
    ["a deleted thread", { ...open, thread: null }, /no longer/],
    ["a skill it has", { ...open, named: ["council"] }, null],
    ["a skill it lacks", { ...open, named: ["council", "monarch"] }, /doesn't have \$monarch/],
    [
      "a thread blocked on a reply",
      { ...open, thread: { ...thread, replyAsks: true as const } },
      null,
    ],
    ["a skill list not known yet", { ...open, skills: null, named: ["monarch"] }, null],
  ])("%s", (_name, input, reason) => {
    if (reason === null) expect(skipReason(input)).toBeNull();
    else expect(skipReason(input)).toMatch(reason);
  });

  it.each([{ settledOverride: "settled" as const }, { snoozedUntil: "2026-12-23T13:00:00.000Z" }])(
    "skips a newly parked group member on retry but allows explicit selection (%o)",
    (change) => {
      openBulkSend(["a"], "group");
      closeBulkSend();
      reopenBulkSend();
      const reason = () =>
        skipReason({
          ...open,
          source: useBulkSendStore.getState().source,
          thread: { ...thread, ...change },
        });
      expect(reason()).toMatch(/settled|snoozed/);
      openBulkSend(["a"]);
      expect(reason()).toBeNull();
    },
  );

  it("knows a skill list only from a finished scan of the thread's folder on a connected machine", () => {
    const snapshot = {
      cwd: "/repo",
      checkedAt: "2026-12-23T00:00:00.000Z",
      slashCommands: [],
      skills: [skill("council"), skill("off", false)],
    };
    const provider = (workspaceSnapshots: unknown[]) =>
      ({
        instanceId: ProviderInstanceId.make("claude"),
        driver: ProviderDriverKind.make("claudeAgent"),
        skills: [skill("elsewhere")],
        workspaceSnapshots,
      }) as unknown as ServerProvider;
    const read = (snapshots: unknown[], connected = true) =>
      knownSkills({ connected, provider: provider(snapshots), cwd: "/repo" })?.map((s) => s.name);
    expect(read([snapshot])).toEqual(["council"]);
    expect(read([snapshot], false)).toBeUndefined();
    expect(read([])).toBeUndefined();
    expect(read([{ ...snapshot, slashCommandsPending: true }])).toBeUndefined();
    expect(read([{ ...snapshot, fallbackCwd: "/other" }])).toBeUndefined();
  });

  it("reads only real skills in the text", () => {
    expect(skillsNamed("$council costs $5 in $HOME", [skill("council"), skill("other")])).toEqual([
      "council",
    ]);
  });
});

describe("sending", () => {
  const env = EnvironmentId.make("env");
  const [a, b, c] = ["a", "b", "c"].map((id) => `${env}:${id}`) as [string, string, string];
  const store = () => useBulkSendStore.getState();
  type Outcome = "sent" | "failed" | "unknown";
  const setup = (outcomes: Record<string, Outcome | "never"> = {}) => {
    const skipped = new Set<string>();
    const working = new Set<string>();
    const send = vi.fn((key: string, _text: string): Promise<Outcome> => {
      const outcome = outcomes[key] ?? "sent";
      return outcome === "never" ? new Promise(() => {}) : Promise.resolve(outcome);
    });
    const check = (key: string) => ({ skipped: skipped.has(key), working: working.has(key) });
    return {
      outcomes,
      skipped,
      working,
      send,
      run: () => runBulkSend({ check, send }),
      sentTo: () => send.mock.calls.map(([key]) => key),
    };
  };

  beforeEach(() => {
    useBulkSendStore.setState(useBulkSendStore.getInitialState(), true);
    openBulkSend([a, b, c, a]);
    editBulkSend("hello");
  });

  it.each(["sent", "failed", "unknown"] as const)(
    "preserves only unfinished phone drafts when dismissal races a %s result",
    async (outcome) => {
      for (const closeEarly of [true, false]) {
        let state = initialBulkSend;
        const phone = createBulkSendStore(
          () => state,
          (patch) => {
            state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
          },
          true,
        );
        phone.openBulkSend([a, b, c]);
        phone.editBulkSend("hello");
        phone.leaveOutOfBulkSend(c);
        const sending = phone.runBulkSend({
          check: (key) => ({ skipped: false, working: key === a }),
          send: async (key) => (key === a ? "sent" : outcome),
        });
        if (closeEarly) phone.closeBulkSend();
        expect(await sending).toEqual(["queued", outcome]);
        if (!closeEarly) {
          expect(state.results[b]).toBe(outcome);
          phone.closeBulkSend();
        }
        expect(state.openId).toBeNull();
        if (outcome === "sent") {
          expect(saveBulkDraft(state)).toBeNull();
          expect(state.text).toBe("");
          expect(state.openedWith).toEqual([]);
          phone.openBulkSend([a, b, c]);
          expect(dueThreadKeys(state)).toEqual([a, b, c]);
        } else {
          const saved = restoreBulkDraft(saveBulkDraft(state)!);
          expect(saved.text).toBe("hello");
          expect(saved.threadKeys).toEqual([a, b]);
          expect(dueThreadKeys(saved)).toEqual(outcome === "failed" ? [b] : []);
        }
      }
    },
  );

  it("restores the phone draft after suspension without retrying an interrupted or earlier delivery", async () => {
    const first = setup({ [b]: "failed", [c]: "failed" });
    await first.run();
    openBulkSend([a, b, c]);
    editBulkSend("rewrite");
    const second = setup({ [a]: "failed", [b]: "never", [c]: "failed" });
    vi.useFakeTimers();
    try {
      const running = second.run();
      const interrupted = restoreBulkDraft(saveBulkDraft(store())!);
      expect(interrupted.results[b]).toBe("unknown");
      expect(dueThreadKeys(interrupted)).toEqual([]);
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
      await running;
      const restored = restoreBulkDraft(saveBulkDraft(store())!);
      expect(dueThreadKeys(restored)).toEqual([a, c]);
      expect(dueThreadKeys({ ...restored, text: "hello" })).toEqual([c]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends once per thread however often Enter is pressed, then closes and clears", async () => {
    const { run, sentTo } = setup();
    const first = run();
    expect(await run()).toBeNull();
    await first;
    expect(await run()).toBeNull();
    expect(sentTo()).toEqual([a, b, c]);
    expect(store()).toMatchObject({ openId: null, text: "", results: {}, sending: false });
  });

  it("checks each thread again at send time and leaves out removed ones", async () => {
    const { run, sentTo, skipped, working } = setup();
    leaveOutOfBulkSend(c);
    skipped.add(a);
    working.add(b);
    const results = await run();
    expect(sentTo()).toEqual([b]);
    expect(sendNotice(results!)).toBe(
      "Sent to 1 thread. Queued in 1 that is still working. 1 skipped.",
    );
  });

  it("retries only failures, never a sent, unconfirmed or skipped thread", async () => {
    const d = `${env}:d`;
    openBulkSend([a, b, c, d]);
    const { run, send, sentTo, outcomes, skipped } = setup({ [b]: "failed", [c]: "unknown" });
    skipped.add(d);
    await run();
    expect(store()).toMatchObject({ text: "hello", sending: false });
    expect(store().openId).not.toBeNull();
    outcomes[b] = "sent";
    skipped.clear();
    send.mockClear();
    await run();
    expect(sentTo()).toEqual([b]);
    // The unconfirmed one still has to be said, and there is nothing left to send.
    expect(store().openId).not.toBeNull();
    expect(await run()).toBeNull();
    closeBulkSend();
    expect(store().text).toBe("");
  });

  it("keeps a replacement draft when closing after an unconfirmed send", async () => {
    const { run, send } = setup({ [b]: "unknown" });
    await run();
    editBulkSend("next message");
    closeBulkSend();
    openBulkSend([a, b]);
    expect(store().text).toBe("next message");
    editBulkSend("hello");
    send.mockClear();
    expect(await run()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("retries only the missing delivery when a failed rewrite is undone", async () => {
    const { run, send, outcomes } = setup({ [b]: "failed", [c]: "unknown" });
    await run();
    closeBulkSend();
    openBulkSend([a, b, c]);
    editBulkSend("rewrite");
    outcomes[a] = "failed";
    outcomes[c] = "failed";
    send.mockClear();
    await run();
    expect(send).toHaveBeenCalledTimes(3);

    editBulkSend("hello");
    outcomes[b] = "sent";
    send.mockClear();
    await run();
    expect(send.mock.calls).toEqual([[b, "hello"]]);
    expect(await run()).toBeNull();

    startBulkSendOver();
    editBulkSend("hello");
    send.mockClear();
    await run();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("keeps a failed message when closed, and skips threads that have it when opened again", async () => {
    const { run, send, sentTo } = setup({ [b]: "failed" });
    await run();
    closeBulkSend();
    openBulkSend([a, b]);
    expect(store().text).toBe("hello");
    send.mockClear();
    await run();
    expect(sentTo()).toEqual([b]);
  });

  it("remembers both versions after a partial rewrite and another reopen", async () => {
    const { run, send } = setup({ [b]: "failed", [c]: "unknown" });
    await run();
    closeBulkSend();
    openBulkSend([a, b, c]);
    editBulkSend("rewrite");
    await run();
    editBulkSend("hello");
    closeBulkSend();
    openBulkSend([a, b, c]);
    send.mockClear();
    await run();
    expect(send.mock.calls).toEqual([[b, "hello"]]);
    editBulkSend("");
    editBulkSend("rewrite");
    send.mockClear();
    await run();
    expect(send.mock.calls).toEqual([[b, "rewrite"]]);
  });

  it("sends a changed message to every thread it is opened for, and counts only that send", async () => {
    const { run, send, outcomes } = setup({ [b]: "failed" });
    await run();
    closeBulkSend();
    openBulkSend([a, c]);
    editBulkSend("something else");
    outcomes[c] = "failed";
    send.mockClear();
    expect(sendNotice((await run())!)).toBe("Sent to 1 thread. 1 failed.");
    expect(send.mock.calls).toEqual([
      [a, "something else"],
      [c, "something else"],
    ]);
    // A retry with a typo fixed still goes only to the one that failed, and says only that.
    editBulkSend("something else!");
    outcomes[c] = "sent";
    send.mockClear();
    expect(sendNotice((await run())!)).toBe("Sent to 1 thread.");
    expect(send.mock.calls).toEqual([[c, "something else!"]]);
  });

  it("never repeats a message that was emptied and brought back with Undo", async () => {
    const { run, send, sentTo } = setup({ [b]: "failed", [c]: "unknown" });
    await run();
    editBulkSend("");
    editBulkSend("hello");
    send.mockClear();
    await run();
    expect(sentTo()).toEqual([b]);
  });

  it("gives up waiting on a machine that never answers, without holding up the others", async () => {
    vi.useFakeTimers();
    try {
      const { run } = setup({ [a]: "never" });
      const running = run();
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
      expect(await running).toEqual(["unknown", "sent", "sent"]);
      expect(store().sending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not change threads or text under a running send", async () => {
    const { run, sentTo } = setup();
    const running = run();
    openBulkSend([`${env}:other`]);
    editBulkSend("changed");
    expect(store().threadKeys).toEqual([a, b, c]);
    await running;
    expect(sentTo()).toEqual([a, b, c]);
  });

  it("keeps an unsent draft over an accidental close", () => {
    closeBulkSend();
    openBulkSend([b]);
    expect(store()).toMatchObject({ text: "hello", threadKeys: [b] });
  });
});
