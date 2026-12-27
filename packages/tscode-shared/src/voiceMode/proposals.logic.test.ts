import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { HandleTable } from "./handles.logic.ts";
import {
  buildProposal,
  machineLeadsClash,
  pickMachine,
  type LaunchTarget,
  type ProposalContext,
} from "./proposals.logic.ts";
import { getThreadStatus } from "./readTools.logic.ts";
import type { VoiceReads, VoiceThreadItem, VoiceThreadState } from "./voiceReads.logic.ts";

const ITEM: VoiceThreadItem = {
  key: "studio:retry",
  environmentId: "studio",
  threadId: "retry",
  title: "Retry webhook deliveries",
  machine: "Studio",
  kind: "input",
  createdAt: "2026-12-18T10:00:00Z",
  updatedAt: "2026-12-18T15:00:00Z",
};

const QUESTION: VoiceThreadState = {
  messages: [],
  runs: [],
  questions: [],
  items: [],
  pending: {
    kind: "question",
    requestId: "req-1",
    answerable: true,
    questions: [
      {
        id: "backoff",
        header: "Backoff",
        text: "Which backoff?",
        options: [
          { label: "Exponential", description: "5 tries", value: "exp" },
          { label: "Linear", description: "3 tries" },
        ],
        multiSelect: false,
        allowFreeText: true,
        required: true,
      },
    ],
  },
};

const QUESTION_ONE = (
  QUESTION.pending as Extract<VoiceThreadState["pending"], { kind: "question" }>
).questions[0]!;

const TARGET: LaunchTarget = {
  environmentId: "dev",
  projectId: "stoa",
  machine: "Dev",
  project: "Stoa",
  modelSelection: {
    instanceId: ProviderInstanceId.make("claudeAgent"),
    model: "claude-opus-5-5",
  },
  provider: "Claude Proxy",
  driver: "claudeAgent",
  otherDestinations: [],
  runtimeMode: "full-access",
};

function context(
  options: {
    state?: () => VoiceThreadState;
    thread?: string;
    items?: readonly VoiceThreadItem[];
    hidden?: readonly VoiceThreadItem[];
  } = {},
): ProposalContext & { readonly handles: HandleTable } {
  const handles = new HandleTable();
  handles.handle(ITEM.key);
  const reads: VoiceReads = {
    items: () => options.items ?? [ITEM],
    reachable: () => [...(options.items ?? [ITEM]), ...(options.hidden ?? [])],
    machines: () => [],
    read: async () => options.state?.() ?? QUESTION,
    search: async () => [],
    files: {
      folder: () => undefined,
      read: async () => ({ error: "file-missing" }),
      attachment: async () => ({ error: "file-missing" }),
    },
  };
  return {
    reads,
    handles,
    ...(options.thread === undefined ? {} : { thread: options.thread }),
    launchTarget: async (machine) => (machine === "dev" ? TARGET : { code: "machine-not-found" }),
    skills: ["debrief", "next-steps"],
  };
}

async function readBack(input: unknown, ctx = context()) {
  const result = await buildProposal(input, ctx);
  return result.ok ? result.proposal.readBack : result.code;
}

describe("propose_action", () => {
  it("writes each read-back from resolved fields, ending with the closing question", async () => {
    expect(await readBack({ action: "reply", thread: "t1", text: "Use exponential backoff" })).toBe(
      "Reply to Retry webhook deliveries, on Studio: 'Use exponential backoff'. Okay to proceed?",
    );
    expect(await readBack({ action: "snooze", thread: "t1", preset: "tomorrow-morning" })).toBe(
      "Snooze Retry webhook deliveries, on Studio, until tomorrow morning. Okay to proceed?",
    );
    expect(await readBack({ action: "mark-read", thread: "t1" })).toBe(
      "Mark as read Retry webhook deliveries, on Studio. Okay to proceed?",
    );
    expect(await readBack({ action: "settle", thread: "t9" })).toBe("thread-not-found");
    expect(await readBack({ action: "reply", thread: "t1", text: "token=abc123secret" })).toBe(
      "text-looks-secret",
    );
    // Steering joins a running turn: offered only in a single-thread session.
    expect(await readBack({ action: "steer", thread: "t1", text: "stop" })).toBe(
      "action-not-offered",
    );
  });

  it("carries a request to be told when it's done, only on acts that start work", async () => {
    const asked = async (input: Record<string, unknown>) => {
      const result = await buildProposal(
        { ...input, thread: "t1", tell_when_done: true },
        context(),
      );
      return result.ok ? result.proposal.request : result.code;
    };
    expect(await asked({ action: "reply", text: "Go ahead" })).toMatchObject({
      kind: "reply",
      tellWhenDone: true,
    });
    expect(await asked({ action: "settle" })).not.toHaveProperty("tellWhenDone");
    expect(await readBack({ action: "settle", thread: "t1", tell_when_done: "yes" })).toBe(
      "input-invalid",
    );
  });

  it("answers by option number or label, sending the option's value, and reads free text in full", async () => {
    const byNumber = await buildProposal(
      { action: "answer", thread: "t1", answers: [{ options: [1] }] },
      context(),
    );
    expect(byNumber).toMatchObject({
      ok: true,
      proposal: {
        request: { kind: "answer", requestId: "req-1", answers: { backoff: "exp" } },
        readBack:
          "Answer Retry webhook deliveries, on Studio: 'Which backoff?': 1, 'Exponential'. Okay to proceed?",
      },
    });
    expect(
      await buildProposal(
        { action: "answer", thread: "t1", answers: [{ options: ["linear"] }] },
        context(),
      ),
    ).toMatchObject({ ok: true, proposal: { request: { answers: { backoff: "Linear" } } } });
    const long = "x".repeat(600);
    expect(await readBack({ action: "answer", thread: "t1", answers: [{ text: long }] })).toContain(
      long,
    );
    expect(await readBack({ action: "answer", thread: "t1", answers: [{ options: [3] }] })).toBe(
      "unknown-option",
    );
    // As it may be spoken, but never with words the label doesn't have: they'd be lost.
    for (const named of ["Exponential.", "option 1"])
      expect(
        await readBack({ action: "answer", thread: "t1", answers: [{ options: [named] }] }),
      ).toContain("'Exponential'");
    expect(
      await readBack({
        action: "answer",
        thread: "t1",
        answers: [{ options: ["exponential once tests pass"] }],
      }),
    ).toBe("unknown-option");
    expect(await readBack({ action: "answer", thread: "t1", answers: [{ options: [1, 2] }] })).toBe(
      "one-option-only",
    );
  });

  it("refuses words beside an answer or a launch, which would be lost with the condition they hold", async () => {
    const yes = { action: "answer", thread: "t1", answers: [{ options: [1] }] };
    expect(await readBack({ ...yes, text: "only after tests pass" })).toBe("text-beside-answers");
    expect(await buildProposal({ ...yes, text: " " }, context())).toMatchObject({ ok: true });
    expect(
      await buildProposal(
        { ...yes, answers: [{ text: "Exponential, only after tests pass" }] },
        context(),
      ),
    ).toMatchObject({
      ok: true,
      proposal: { request: { answers: { backoff: "Exponential, only after tests pass" } } },
    });
    // Whichever of the other fields holds them.
    const condition = "only after tests pass";
    const launch = { action: "launch", machine: "dev", project: "stoa", prompt: "Deploy" };
    const run = { action: "run-skill", machine: "dev", project: "stoa", skill: "debrief" };
    for (const [act, fields, code] of [
      [yes, ["prompt", "arguments"], "text-beside-answers"],
      [launch, ["text", "arguments"], "text-beside-launch"],
      [run, ["text", "prompt"], "text-beside-launch"],
      [{ action: "settle", thread: "t1" }, ["text"], "text-beside-action"],
    ] as const) {
      for (const field of fields) {
        expect(await readBack({ ...act, [field]: condition })).toBe(code);
      }
    }
    const reply = { action: "reply", thread: "t1", text: condition };
    expect(await readBack({ ...reply, answers: [{ options: [1] }] })).toBe("text-beside-action");
    expect(await buildProposal({ ...reply, answers: [], prompt: "" }, context())).toMatchObject({
      ok: true,
    });
  });

  it("takes a long option by how it begins, when only one does and nothing is lost", async () => {
    const options = ["Update them now (Recommended)", "Leave for next release", "Leave it off"];
    const pending = QUESTION.pending as unknown as { questions: object[] };
    const state = () =>
      ({
        ...QUESTION,
        pending: {
          ...pending,
          questions: [
            {
              ...pending.questions[0],
              options: options.map((label) => ({ label, description: "" })),
            },
          ],
        },
      }) as never;
    const answer = (option: string) =>
      readBack(
        { action: "answer", thread: "t1", answers: [{ options: [option] }] },
        context({ state }),
      );
    expect(await answer("update them now")).toContain("Update them now");
    expect(await answer("Leave")).toBe("unknown-option");
    expect(await answer("Update them now but only the laptop")).toBe("unknown-option");
    options.splice(0, 3, "Deploy if coverage > 90%", "Use C++", "4 weeks", "2 weeks");
    for (const other of ["Deploy if coverage < 90%", "Use C", "2"])
      expect(await answer(other)).toBe("unknown-option");
    expect(await answer("option 2")).toContain("Use C++");
    expect(await answer("Option two")).toContain("Use C++");
    options.splice(0, 4, "2%", "3%");
    expect(await answer("2")).toBe("unknown-option");
  });

  it("closes a question with his words instead of a choice, only when an agent reads the answer", async () => {
    const asking = (extra: object = {}): VoiceThreadState => ({
      ...QUESTION,
      pending: {
        ...QUESTION.pending,
        closable: true,
        questions: [QUESTION_ONE, { ...QUESTION_ONE, id: "again" }],
        ...extra,
      } as never,
    });
    const close = async (
      args: object,
      state: VoiceThreadState,
      ctx = context({ state: () => state }),
    ) => {
      const result = await buildProposal({ action: "close-question", thread: "t1", ...args }, ctx);
      return result.ok ? result.proposal.request : result.code;
    };
    const words = await close({ text: "Hold off, the plan changed." }, asking());
    expect(words).toMatchObject({
      kind: "answer",
      requestId: "req-1",
      closes: "Hold off, the plan changed.",
      answers: {
        backoff: expect.stringContaining("My reply instead: Hold off, the plan changed."),
        again: expect.stringContaining("closed this question without choosing"),
      },
    });
    expect(await close({}, asking())).toMatchObject({
      closes: "",
      answers: { backoff: expect.stringContaining("wait for that message") },
    });
    // A form's answers are read by a program, and an answer he meant for it is never dropped.
    expect(await close({ text: "Hold off" }, QUESTION)).toBe("question-not-closable");
    expect(await close({ answers: [{ options: [1] }] }, asking())).toBe("text-beside-action");
    // One that stopped nobody is dismissed whatever its shape, but words still need a text answer.
    const loose = asking({ closable: undefined, responseMode: "message" });
    expect(await close({}, loose)).toMatchObject({ closes: "" });
    expect(await close({ text: "Hold off" }, loose)).toBe("question-not-closable");
    // Another question replaced the one he heard.
    let state = asking();
    const ctx = context({ state: () => state });
    await getThreadStatus({ thread: "t1" }, ctx.reads, ctx.handles, undefined);
    state = asking({ requestId: "req-2" });
    expect(await close({ text: "Skip it" }, state, ctx)).toBe("question-changed");
    // A message is still told it may wait, and doesn't make the new question the one he heard.
    const reply = await buildProposal({ action: "reply", thread: "t1", text: "Hi" }, ctx);
    expect(reply).toMatchObject({ proposal: { behindQuestion: "changed" } });
    expect(await close({ text: "Skip it" }, state, ctx)).toBe("question-changed");
    // Nothing is open: his words are a message, and closing alone has nothing to do.
    const quiet = { ...QUESTION, pending: undefined } as unknown as VoiceThreadState;
    const idle = () =>
      context({ state: () => quiet, items: [{ ...ITEM, kind: "completed" as never }] });
    expect(await close({ text: "Carry on" }, quiet, idle())).toMatchObject({
      kind: "reply",
      text: "Carry on",
    });
    expect(await close({}, quiet, idle())).toBe("no-pending-request");
  });

  it("refuses an answer with nothing pending, and voids one whose question changed", async () => {
    let state = QUESTION;
    const ctx = context({ state: () => state });
    const built = await buildProposal(
      { action: "answer", thread: "t1", answers: [{ options: [1] }] },
      ctx,
    );
    expect(built.ok && (await built.proposal.stillValid?.())).toBe(true);
    state = { ...QUESTION, pending: { ...QUESTION.pending!, requestId: "req-2" } as never };
    expect(built.ok && (await built.proposal.stillValid?.())).toBe(false);
    state = { ...QUESTION, pending: undefined } as never;
    expect(
      await readBack({ action: "answer", thread: "t1", answers: [{ options: [1] }] }, ctx),
    ).toBe("request-elsewhere");
  });

  it("acts on a single-thread session's own thread only, its way", async () => {
    const ctx = context({ thread: ITEM.key });
    expect(await readBack({ action: "steer", text: "Skip the docs" }, ctx)).toBe(
      "Steer Retry webhook deliveries, on Studio: 'Skip the docs'. Okay to proceed?",
    );
    expect(await readBack({ action: "mark-read" }, ctx)).toBe("action-not-offered");
    expect(
      await readBack({ action: "launch", machine: "dev", project: "stoa", prompt: "x" }, ctx),
    ).toBe("action-not-offered");
  });

  it("reads a launch and a skill run back with the full prompt, model and mode", async () => {
    expect(
      await readBack({
        action: "launch",
        machine: "dev",
        project: "stoa",
        prompt: "Index backlinks",
      }),
    ).toBe(
      "Start a new thread on Dev in Stoa, with claude-opus-5-5 on Claude Proxy in full-access, prompt: 'Index backlinks'. Okay to proceed?",
    );
    const skill = await buildProposal(
      {
        action: "run-skill",
        machine: "dev",
        project: "stoa",
        skill: "/debrief",
        arguments: "the three Stoa threads active since 9 AM",
      },
      context(),
    );
    expect(skill).toMatchObject({
      ok: true,
      proposal: {
        request: {
          kind: "launch",
          prompt: "/debrief the three Stoa threads active since 9 AM",
          skill: "debrief",
        },
        readBack:
          "Start a new thread on Dev in Stoa, with claude-opus-5-5 on Claude Proxy in full-access, running the skill debrief, with: 'the three Stoa threads active since 9 AM'. Okay to proceed?",
        launch: { provider: "Claude Proxy", model: "claude-opus-5-5", runtimeMode: "full-access" },
      },
    });
    expect(
      await readBack({ action: "run-skill", machine: "dev", project: "stoa", skill: "deploy" }),
    ).toBe("skill-not-allowed");
    // A name a provider would cut short ("review." runs "review") is never a skill run.
    expect(
      await readBack(
        { action: "run-skill", machine: "dev", project: "stoa", skill: "review." },
        { ...context(), skills: ["review."] },
      ),
    ).toBe("skill-name-invalid");
    expect(
      await readBack({ action: "launch", machine: "laptop", project: "stoa", prompt: "x" }),
    ).toBe("machine-not-found");
  });

  it("answers every question of a request at once, and asks for a required one left out", async () => {
    const two: VoiceThreadState = {
      ...QUESTION,
      pending: {
        kind: "question",
        requestId: "req-2",
        answerable: true,
        questions: [
          { ...QUESTION_ONE, id: "q1", header: "Deploy now" },
          { ...QUESTION_ONE, id: "q2", header: "Notify team", text: "Who to notify?" },
          {
            ...QUESTION_ONE,
            id: "q3",
            header: "Extras",
            text: "Anything else?",
            required: false,
            options: [],
          },
        ],
      },
    };
    const ctx = context({ state: () => two });
    expect(
      await buildProposal(
        {
          action: "answer",
          thread: "t1",
          answers: [
            { question: 2, text: "The release channel, option 2 felt slow" },
            { question: 1, options: ["Linear"] },
          ],
        },
        ctx,
      ),
    ).toMatchObject({
      ok: true,
      proposal: {
        request: {
          requestId: "req-2",
          answers: { q1: "Linear", q2: "The release channel, option 2 felt slow" },
        },
        readBack:
          "Answer Retry webhook deliveries, on Studio: 'Which backoff?': 2, 'Linear'; 'Who to notify?': 'The release channel, option 2 felt slow'. Okay to proceed?",
      },
    });
    // One at a time can't work: T3 takes the request only with every required answer.
    expect(
      await readBack(
        { action: "answer", thread: "t1", answers: [{ question: 1, options: [1] }] },
        ctx,
      ),
    ).toBe("answer-every-required-question");
  });

  it("takes one option named without a list", async () => {
    for (const options of ["Linear", 2]) {
      expect(
        await buildProposal({ action: "answer", thread: "t1", answers: [{ options }] }, context()),
      ).toMatchObject({ ok: true, proposal: { request: { answers: { backoff: "Linear" } } } });
    }
  });

  it("refuses an answer once the question read out has been replaced by another", async () => {
    let state = QUESTION;
    const ctx = context({ state: () => state });
    await getThreadStatus({ thread: "t1" }, ctx.reads, ctx.handles);
    const answer = { action: "answer", thread: "t1", answers: [{ options: [1] }] };
    expect(await buildProposal(answer, ctx)).toMatchObject({ ok: true });
    // Finding nothing open in between doesn't make the old answer good for the next question.
    state = { messages: [], runs: [], questions: [], items: [] };
    await getThreadStatus({ thread: "t1" }, ctx.reads, ctx.handles);
    state = {
      ...QUESTION,
      pending: {
        ...(QUESTION.pending as Extract<VoiceThreadState["pending"], { kind: "question" }>),
        requestId: "req-2",
      },
    };
    expect(await readBack(answer, ctx)).toBe("question-changed");
    await getThreadStatus({ thread: "t1" }, ctx.reads, ctx.handles);
    expect(await buildProposal(answer, ctx)).toMatchObject({ ok: true });
  });

  it("answers none of a multi-select's options only when that is said", async () => {
    const extras = {
      ...QUESTION_ONE,
      id: "extras",
      multiSelect: true,
      mayChooseNone: true as const,
      minSelections: 2,
    };
    const ctx = context({
      state: () => ({
        ...QUESTION,
        pending: {
          kind: "question",
          requestId: "req-1",
          answerable: true,
          questions: [QUESTION_ONE, extras],
        },
      }),
    });
    const first = { question: 1, options: [1] };
    const answer = (answers: readonly unknown[]) => ({ action: "answer", thread: "t1", answers });
    expect(await readBack(answer([first]), ctx)).toBe("answer-every-required-question");
    expect(await buildProposal(answer([first, { question: 2, options: [] }]), ctx)).toMatchObject({
      ok: true,
      proposal: { request: { answers: { backoff: "exp", extras: [] } } },
    });
    expect(await readBack(answer([first, { question: 2, options: [1] }]), ctx)).toBe(
      "too-few-options-chosen",
    );
  });

  it("needs a required minimum of options checked, which text can't stand in for", async () => {
    const pick: VoiceThreadState = {
      ...QUESTION,
      pending: {
        ...(QUESTION.pending as Extract<VoiceThreadState["pending"], { kind: "question" }>),
        questions: [{ ...QUESTION_ONE, multiSelect: true, minSelections: 2 }],
      },
    };
    const ctx = context({ state: () => pick });
    expect(
      await readBack({ action: "answer", thread: "t1", answers: [{ options: [1] }] }, ctx),
    ).toBe("too-few-options-chosen");
    expect(
      await readBack({ action: "answer", thread: "t1", answers: [{ text: "both" }] }, ctx),
    ).toBe("too-few-options-chosen");
    expect(
      await buildProposal({ action: "answer", thread: "t1", answers: [{ options: [1, 2] }] }, ctx),
    ).toMatchObject({
      ok: true,
      proposal: { request: { answers: { backoff: ["exp", "Linear"] } } },
    });
  });

  it("voids an answer when a choice's value changed under the same question ids", async () => {
    let state = QUESTION;
    const ctx = context({ state: () => state });
    const built = await buildProposal(
      { action: "answer", thread: "t1", answers: [{ options: [1] }] },
      ctx,
    );
    state = {
      ...QUESTION,
      pending: {
        ...(QUESTION.pending as Extract<VoiceThreadState["pending"], { kind: "question" }>),
        questions: [
          {
            ...QUESTION_ONE,
            options: [{ label: "Exponential", description: "5 tries", value: "exp-fast" }],
          },
        ],
      },
    };
    expect(built.ok && (await built.proposal.stillValid?.())).toBe(false);
  });

  it("refuses a prompt that would run a skill outside the allowlist", async () => {
    for (const prompt of [
      "Please run $deploy now",
      "/deploy the service",
      "/2review this",
      "Use $foo.bar here",
      "Use $2foo.bar here",
      "Check $2kn",
      "Costs $20k",
      "About €1.5",
      "Check this，/review",
      "Read docs/setup.md",
    ]) {
      expect(await readBack({ action: "launch", machine: "dev", project: "stoa", prompt })).toBe(
        "prompt-names-a-skill",
      );
    }
    expect(
      await readBack({
        action: "run-skill",
        machine: "dev",
        project: "stoa",
        skill: "debrief",
        arguments: "then /deploy",
      }),
    ).toBe("prompt-names-a-skill");
    expect(
      await readBack({
        action: "launch",
        machine: "dev",
        project: "stoa",
        prompt: "Index backlinks",
      }),
    ).toContain("Start a new thread");
  });

  it("names the project when another thread on the machine has the same title, else refuses", async () => {
    const twin = { ...ITEM, key: "studio:other", threadId: "other" };
    expect(
      await readBack(
        { action: "settle", thread: "t1" },
        context({
          items: [
            { ...ITEM, project: "api" },
            { ...twin, project: "web" },
          ],
        }),
      ),
    ).toBe("Settle Retry webhook deliveries in api, on Studio. Okay to proceed?");
    expect(
      await readBack(
        { action: "settle", thread: "t1" },
        context({
          items: [
            { ...ITEM, project: "api" },
            { ...twin, project: "api" },
          ],
        }),
      ),
    ).toBe("target-ambiguous");
    expect(
      await readBack(
        { action: "settle", thread: "t1" },
        context({
          items: [
            { ...ITEM, project: "Ops-West" },
            { ...twin, project: "Ops West" },
          ],
        }),
      ),
    ).toBe("target-ambiguous");
    // A qualified label must not sound like another thread's own title.
    const third = {
      ...ITEM,
      key: "studio:third",
      threadId: "third",
      title: "Retry webhook deliveries in api",
    };
    expect(
      await readBack(
        { action: "settle", thread: "t1" },
        context({ items: [{ ...ITEM, project: "api" }, { ...twin, project: "web" }, third] }),
      ),
    ).toBe("target-ambiguous");
  });

  it("acts on a thread hidden since it was raised, and still tells it from others", async () => {
    const settle = { action: "settle", thread: "t1" };
    expect(await readBack(settle, context({ items: [], hidden: [ITEM] }))).toBe(
      "Settle Retry webhook deliveries, on Studio. Okay to proceed?",
    );
    const twin = { ...ITEM, key: "studio:other", threadId: "other" };
    expect(await readBack(settle, context({ hidden: [twin] }))).toBe("target-ambiguous");
  });

  it("qualifies a title that sounds like another thread's qualified label, before refusing", async () => {
    const literal = {
      ...ITEM,
      title: "Retry webhook deliveries in API",
      project: "Operations",
    };
    const other = { ...ITEM, key: "studio:other", threadId: "other", project: "API" };
    expect(
      await readBack({ action: "settle", thread: "t1" }, context({ items: [literal, other] })),
    ).toBe("Settle Retry webhook deliveries in API in Operations, on Studio. Okay to proceed?");
  });

  it("runs skills only on providers that run /name, and never one that could be heard as another", async () => {
    const pi = { ...context(), launchTarget: async () => ({ ...TARGET, driver: "pi" }) };
    expect(
      await readBack(
        { action: "run-skill", machine: "dev", project: "stoa", skill: "debrief" },
        pi,
      ),
    ).toBe("skill-runs-unsupported-provider");
    const both = { ...context(), skills: ["review", "review-with-fix"] };
    expect(
      await readBack(
        { action: "run-skill", machine: "dev", project: "stoa", skill: "review-with-fix" },
        both,
      ),
    ).toBe("skill-ambiguous");
    expect(
      await readBack(
        { action: "run-skill", machine: "dev", project: "stoa", skill: "review", arguments: "fix" },
        both,
      ),
    ).toBe("skill-ambiguous");
    expect(
      await readBack(
        {
          action: "run-skill",
          machine: "dev",
          project: "stoa",
          skill: "review",
          arguments: "the API",
        },
        both,
      ),
    ).toContain("running the skill review, with: 'the API'");
  });

  it("refuses a skill whose words end where another's arguments would start, and silent arguments", async () => {
    const pair = { ...context(), skills: ["review", "review-with"] };
    expect(
      await readBack(
        { action: "run-skill", machine: "dev", project: "stoa", skill: "review-with" },
        pair,
      ),
    ).toBe("skill-ambiguous");
    expect(
      await readBack(
        { action: "run-skill", machine: "dev", project: "stoa", skill: "debrief", arguments: "!" },
        context(),
      ),
    ).toBe("input-invalid");
  });

  it("refuses a read-back whose words could start with another thread's lead", async () => {
    const blue = { ...ITEM, title: "Blue" };
    const blueOnDeploy = {
      ...ITEM,
      key: "studio:other",
      threadId: "other",
      title: "Blue on Deploy",
    };
    // "Reply to Blue, on Studio: 'x'" can't start like "Reply to Blue on Deploy, on Studio".
    expect(
      await readBack(
        { action: "reply", thread: "t1", text: "Ship it" },
        context({ items: [blue, blueOnDeploy] }),
      ),
    ).toContain("Reply to Blue, on Studio");
    const deploy = { ...ITEM, title: "Deploy" };
    const deployOnStudioNow = {
      ...ITEM,
      key: "studio:other",
      threadId: "other",
      title: "Deploy, on Studio: now",
    };
    expect(
      await readBack(
        // Heard as "Reply to <Deploy, on Studio: now>, on Studio: 'ship it'" for the other thread.
        { action: "reply", thread: "t1", text: "now, on Studio, ship it" },
        context({ items: [deploy, deployOnStudioNow] }),
      ),
    ).toBe("target-ambiguous");
  });

  it("refuses a launch whose machine and project could be heard as another destination", async () => {
    const ctx = {
      ...context(),
      launchTarget: async () => ({
        ...TARGET,
        machine: "Studio",
        project: "QA in Web",
        otherDestinations: [{ machine: "Studio in QA", project: "Web" }],
      }),
    };
    expect(
      await readBack(
        { action: "launch", machine: "studio", project: "qa in web", prompt: "x" },
        ctx,
      ),
    ).toBe("destination-ambiguous");
  });

  it("never takes another machine for one that is turned off", () => {
    const machine = (environmentId: string, label: string, connected = true) => ({
      environmentId,
      label,
      connected,
    });
    const [dev, backup, studio] = [
      machine("dev", "Dev"),
      machine("backup", "Dev Backup"),
      machine("studio", "Studio", false),
    ];
    const known = [dev, backup, studio];
    expect(pickMachine(known, [backup, studio], "dev")).toEqual({ code: "not-connected" });
    expect(pickMachine(known, known, "dev")).toBe(dev);
    expect(pickMachine(known, [backup], "backup")).toBe(backup);
    expect(pickMachine(known, known, "studio")).toEqual({ code: "not-connected" });
    expect(pickMachine(known, known, "laptop")).toEqual({ code: "machine-not-found" });
  });

  it("treats machine names as clashing when one could run into the other's lead", () => {
    expect(machineLeadsClash("Studio", "Studio in QA")).toBe(true);
    expect(machineLeadsClash("Studio in QA", "studio")).toBe(true);
    expect(machineLeadsClash("Studio", "studio")).toBe(true);
    expect(machineLeadsClash("Studio", "Studio In")).toBe(true);
    expect(machineLeadsClash("Studio", "Studio Mini")).toBe(false);
  });
});
