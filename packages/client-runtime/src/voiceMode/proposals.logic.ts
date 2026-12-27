// Custom (tkstang/voice): `take_action`'s proposals, ported from Switchboard src/core/voice/proposals.ts at
// 782442c. The page builds the exact request and writes the read-back from resolved fields;
// nothing here sends anything. See fork/features/voice.md.
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";

import { closingAnswers } from "../answerNotes.ts";
import { field } from "./fields.logic.ts";
import type { GateProposal } from "./gate.logic.ts";
import type { HandleTable } from "./handles.logic.ts";
import {
  answerValues,
  launchTitle,
  textRefusal,
  VOICE_TEXT_MAX,
  type VoiceActRequest,
  type VoiceAnswer,
} from "./intents.logic.ts";
import { normalizeSpoken, READ_BACK_CLOSING } from "./readback.logic.ts";
import { isToolError, itemOfHandle, objectArgs } from "./readTools.logic.ts";
import {
  NEEDS_YOU,
  questionSignature,
  type VoiceReads,
  type VoiceThreadItem,
  type VoiceThreadState,
} from "./voiceReads.logic.ts";
import { SNOOZE_PRESETS, type SnoozePreset } from "./window.logic.ts";

export const PROPOSE_ACTIONS = [
  "answer",
  "close-question",
  "reply",
  "steer",
  "snooze",
  "unsnooze",
  "settle",
  "unsettle",
  "mark-read",
  "mark-unread",
  "launch",
  "run-skill",
] as const;
export type ProposeAction = (typeof PROPOSE_ACTIONS)[number];

/** A single-thread session acts only on its thread, and only these ways (decision V7). */
export const THREAD_MODE_ACTIONS: readonly ProposeAction[] = [
  "answer",
  "close-question",
  "reply",
  "steer",
  "snooze",
  "unsnooze",
  "settle",
  "unsettle",
];
/** A full session doesn't steer; a single-thread session does. */
export const EVERYTHING_ACTIONS: readonly ProposeAction[] = PROPOSE_ACTIONS.filter(
  (action) => action !== "steer",
);

const NAME_MAX = 200;
const ANSWERS_MAX = 10;
const ARGUMENT_MAX = 2000;

/** Where a launch goes and what it runs with, resolved by the page. */
export interface LaunchTarget {
  readonly environmentId: string;
  readonly projectId: string;
  readonly machine: string;
  readonly project: string;
  readonly modelSelection: ModelSelection;
  /** The provider instance's name, spoken so two instances of one model can't be confused. */
  readonly provider: string;
  /** The provider's driver kind: only some run `/name` as a skill. */
  readonly driver: string;
  /** Every other place a launch could go: their spoken leads must not begin this read-back. */
  readonly otherDestinations: readonly { readonly machine: string; readonly project: string }[];
  readonly runtimeMode: RuntimeMode;
}

export interface ProposalContext {
  readonly reads: VoiceReads;
  readonly handles: HandleTable;
  /** A single-thread session's thread (`environmentId:threadId`). */
  readonly thread?: string;
  readonly launchTarget: (
    machine: string,
    project: string,
  ) => Promise<LaunchTarget | { readonly code: string }>;
  /** Skills voice may launch by name. */
  readonly skills: readonly string[];
}

export interface VoiceProposal extends GateProposal<VoiceActRequest> {
  /** A message to a thread whose question is open: the agent reads it only once that is over. */
  readonly behindQuestion?: "closable" | "open" | "changed";
}

export type ProposalResult =
  | { readonly ok: true; readonly proposal: VoiceProposal }
  | { readonly ok: false; readonly code: string };

/** The fields that can hold what Thomas said. */
const WORD_FIELDS = ["answers", "text", "prompt", "arguments"] as const;
/** The one of them each action sends. The others act on a thread's state and send none. */
const SENT_WORDS: Partial<Record<ProposeAction, (typeof WORD_FIELDS)[number]>> = {
  answer: "answers",
  "close-question": "text",
  reply: "text",
  steer: "text",
  launch: "prompt",
  "run-skill": "arguments",
};
export const isBlank = (value: unknown) =>
  value == null ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

/** Builds a proposal from the model's arguments, or refuses with a closed code. */
export async function buildProposal(
  input: unknown,
  context: ProposalContext,
): Promise<ProposalResult> {
  const args = objectArgs(input, [
    "action",
    "thread",
    "answers",
    "text",
    "preset",
    "machine",
    "project",
    "prompt",
    "skill",
    "arguments",
    "tell_when_done",
    "offer",
  ]);
  const action = args?.action;
  if (
    args === undefined ||
    typeof action !== "string" ||
    !(PROPOSE_ACTIONS as readonly string[]).includes(action) ||
    (args.tell_when_done !== undefined && typeof args.tell_when_done !== "boolean")
  ) {
    return { ok: false, code: "input-invalid" };
  }
  const allowed = context.thread === undefined ? EVERYTHING_ACTIONS : THREAD_MODE_ACTIONS;
  if (!allowed.includes(action as ProposeAction)) return { ok: false, code: "action-not-offered" };
  // The rest would be lost, so "yes, but only after tests pass" could arrive as a bare yes.
  const sent = SENT_WORDS[action as ProposeAction];
  if (WORD_FIELDS.some((field) => field !== sent && !isBlank(args[field]))) {
    return {
      ok: false,
      code:
        sent === "answers"
          ? "text-beside-answers"
          : sent === "prompt" || sent === "arguments"
            ? "text-beside-launch"
            : "text-beside-action",
    };
  }
  const built =
    action === "launch" || action === "run-skill"
      ? await launchProposal(action, args, context)
      : await threadProposal(action as ProposeAction, args, context);
  if (args.tell_when_done !== true || !built.ok) return built;
  const { request } = built.proposal;
  switch (request.kind) {
    case "answer":
    case "reply":
    case "steer":
    case "launch":
      return {
        ok: true,
        proposal: { ...built.proposal, request: { ...request, tellWhenDone: true } },
      };
    default:
      return built;
  }
}

async function threadProposal(
  action: ProposeAction,
  args: Record<string, unknown>,
  context: ProposalContext,
): Promise<ProposalResult> {
  const handle =
    args.thread ??
    (context.thread === undefined ? undefined : context.handles.handle(context.thread));
  const item = itemOfHandle(handle, context.reads.reachable(), context.handles);
  if (isToolError(item)) return { ok: false, code: item.error };
  if (context.thread !== undefined && item.key !== context.thread) {
    return { ok: false, code: "other-thread" };
  }
  const target = { environmentId: item.environmentId, threadId: item.threadId };
  // The read-back must name one thread, compared as it would be heard (redacted, bounded,
  // normalized): the plain title if no other thread on the machine could sound like it, else the
  // title with its project, else refused.
  const label = (thread: VoiceThreadItem) => field("title", thread.title);
  const qualified = (thread: VoiceThreadItem) =>
    thread.project === undefined
      ? undefined
      : `${field("title", thread.title)} in ${field("project", thread.project)}`;
  const onMachine = normalizeSpoken(field("machine", item.machine));
  const taken = new Set(
    context.reads
      .reachable()
      .flatMap((other) =>
        other.key !== item.key && normalizeSpoken(field("machine", other.machine)) === onMachine
          ? [label(other), qualified(other)]
          : [],
      )
      .flatMap((text) => (text === undefined ? [] : [normalizeSpoken(text)])),
  );
  const title = [label(item), qualified(item)].find(
    (text) => text !== undefined && !taken.has(normalizeSpoken(text)),
  );
  if (title === undefined) return { ok: false, code: "target-ambiguous" };
  const machine = field("machine", item.machine);
  const selectedKey = item.key;
  // Every thread read-back leads with its target, "<verb> <title>, on <machine>", then what it
  // does. If its words could also start with another thread's lead, the content and the title
  // could trade words ("'Red' on Blue on Deploy"), so it is refused.
  const others = context.reads.reachable().filter((other) => other.key !== item.key);
  const head = (verb: string) => `${verb} ${title}, on ${machine}`;
  const heardAsAnother = (verb: string, readBack: string) => {
    const said = normalizeSpoken(readBack);
    return others.some((other) =>
      [label(other), qualified(other)].some((name) => {
        if (name === undefined) return false;
        const lead = normalizeSpoken(`${verb} ${name}, on ${field("machine", other.machine)}`);
        return said === lead || said.startsWith(`${lead} `);
      }),
    );
  };
  const proposal = (verb: string, request: VoiceActRequest, readBack: string): ProposalResult =>
    heardAsAnother(verb, closed(readBack))
      ? { ok: false, code: "target-ambiguous" }
      : { ok: true, proposal: { action, request, readBack: closed(readBack), selectedKey } };
  /** His words were for a question that isn't open here. */
  const nothingAsked = (words: string | undefined): ProposalResult | Promise<ProposalResult> => {
    // Told of a request here, or of one a subagent raised, Thomas may have meant his words for it.
    if (NEEDS_YOU.has(item.kind) || item.askedBy !== undefined)
      return { ok: false, code: "request-elsewhere" };
    if (context.handles.asked.has(selectedKey)) return { ok: false, code: "request-gone" };
    // Words for a thread that asks nothing are a message.
    return words === undefined
      ? { ok: false, code: "no-pending-request" }
      : threadProposal("reply", { thread: args.thread, text: words }, context);
  };
  switch (action) {
    case "answer": {
      const built = await answerProposal(
        args.answers,
        {
          target,
          head: head("Answer"),
          selectedKey,
        },
        context,
      );
      if (built.ok || built.code !== "no-pending-request") return built;
      return nothingAsked(wordsOnly(args.answers));
    }
    case "close-question": {
      if (args.text !== undefined && typeof args.text !== "string")
        return { ok: false, code: "input-invalid" };
      const words = isBlank(args.text) ? undefined : args.text;
      const refused = words === undefined ? undefined : textRefusal(words, VOICE_TEXT_MAX);
      if (refused !== undefined) return refused;
      const lead = head("Close the question on");
      const readBack = closed(words === undefined ? `${lead}.` : `${lead}: ${quoted(words)}`);
      if (heardAsAnother("Close the question on", readBack))
        return { ok: false, code: "target-ambiguous" };
      const built = await closeProposal(words, { target, readBack, selectedKey }, context);
      return built.ok || built.code !== "no-pending-request" ? built : nothingAsked(words);
    }
    case "reply":
    case "steer": {
      if (typeof args.text !== "string") return { ok: false, code: "input-invalid" };
      const refused = textRefusal(args.text, VOICE_TEXT_MAX);
      if (refused !== undefined) return refused;
      const verb = action === "reply" ? "Reply to" : "Steer";
      const built = proposal(
        verb,
        { kind: action, target, text: args.text },
        `${head(verb)}: ${quoted(args.text)}`,
      );
      if (!built.ok || action !== "reply" || item.kind !== "input") return built;
      const open = await openQuestion(target, selectedKey, context);
      const behind = (behindQuestion: VoiceProposal["behindQuestion"]): ProposalResult => ({
        ok: true,
        proposal: { ...built.proposal, ...(behindQuestion && { behindQuestion }) },
      });
      if ("ok" in open) return behind(open.code === "question-changed" ? "changed" : undefined);
      // An agent that asked without stopping still reads messages.
      if (open.pending.responseMode === "message") return built;
      // Voice may offer to close it: a yes is for this question, not one that replaces it.
      context.handles.questionOffered(selectedKey, open.signature, JSON.stringify(open.pending));
      return behind(open.pending.closable === true ? "closable" : "open");
    }
    case "snooze": {
      const preset = args.preset;
      if (typeof preset !== "string" || !(SNOOZE_PRESETS as readonly string[]).includes(preset)) {
        return { ok: false, code: "input-invalid" };
      }
      return proposal(
        "Snooze",
        { kind: "snooze", target, preset: preset as SnoozePreset },
        `${head("Snooze")}, ${SNOOZE_WORDS[preset as SnoozePreset]}.`,
      );
    }
    case "unsnooze":
    case "settle":
    case "unsettle":
    case "mark-read":
    case "mark-unread":
      return proposal(
        STATE_VERBS[action],
        { kind: action, target },
        `${head(STATE_VERBS[action])}.`,
      );
    default:
      return { ok: false, code: "input-invalid" };
  }
}

/** How each preset is read; no clock time, so the words can't drift. */
const SNOOZE_WORDS: Readonly<Record<SnoozePreset, string>> = {
  "an-hour": "for an hour",
  "tomorrow-morning": "until tomorrow morning",
  "day-after-tomorrow-morning": "until the morning after tomorrow",
  "next-week": "until next week",
};

const STATE_VERBS: Readonly<
  Record<"unsnooze" | "settle" | "unsettle" | "mark-read" | "mark-unread", string>
> = {
  unsnooze: "Unsnooze",
  settle: "Settle",
  unsettle: "Unsettle",
  "mark-read": "Mark as read",
  "mark-unread": "Mark as unread",
};

interface OpenQuestion {
  readonly pending: Extract<VoiceThreadState["pending"], { readonly kind: "question" }>;
  readonly signature: string;
  /** The same request, with the same questions and choices, must still be pending. */
  readonly stillValid: () => Promise<boolean>;
}

/** The thread's open question, if it is the one Thomas heard. */
async function openQuestion(
  target: { readonly environmentId: string; readonly threadId: string },
  selectedKey: string,
  context: ProposalContext,
): Promise<OpenQuestion | { readonly ok: false; readonly code: string }> {
  const { environmentId, threadId } = target;
  const state = await context.reads.read(environmentId, threadId).catch(() => "thread-unavailable");
  if (typeof state === "string") return { ok: false, code: state };
  const pending = state.pending;
  if (pending === undefined) return { ok: false, code: "no-pending-request" };
  if (pending.kind !== "question") return { ok: false, code: "not-answerable-by-voice" };
  const signature = questionSignature(state);
  if (signature === undefined) return { ok: false, code: "question-not-resumable" };
  // Someone may have answered the request Thomas heard, and the thread asked another since.
  const read = context.handles.questionsRead.get(selectedKey);
  if (read !== undefined && read !== signature) return { ok: false, code: "question-changed" };
  return {
    pending,
    signature,
    stillValid: async () => {
      const now = await context.reads.read(environmentId, threadId).catch(() => undefined);
      return typeof now === "object" && questionSignature(now) === signature;
    },
  };
}

/** Ends the open question without choosing, as T3's "Close and reply in text" does. */
async function closeProposal(
  words: string | undefined,
  thread: {
    readonly target: { readonly environmentId: string; readonly threadId: string };
    readonly readBack: string;
    readonly selectedKey: string;
  },
  context: ProposalContext,
): Promise<ProposalResult> {
  const open = await openQuestion(thread.target, thread.selectedKey, context);
  if ("ok" in open) return open;
  // What comes of it is about this question: a yes to voice asking again is for no other.
  context.handles.questionOffered(thread.selectedKey, open.signature, JSON.stringify(open.pending));
  // T3 dismisses a question that stopped nobody, whatever its shape; words need one read as text.
  const dismissed = words === undefined && open.pending.responseMode === "message";
  if (open.pending.closable !== true && !dismissed)
    return { ok: false, code: "question-not-closable" };
  return {
    ok: true,
    proposal: {
      action: "close-question",
      request: {
        kind: "answer",
        target: thread.target,
        requestId: open.pending.requestId,
        signature: open.signature,
        answers: closingAnswers(
          open.pending.questions.map((question) => question.id),
          words,
        ),
        closes: words ?? "",
      },
      readBack: thread.readBack,
      selectedKey: thread.selectedKey,
      stillValid: open.stillValid,
    },
  };
}

async function answerProposal(
  input: unknown,
  thread: {
    readonly target: { readonly environmentId: string; readonly threadId: string };
    /** "Answer <title>, on <machine>". */
    readonly head: string;
    readonly selectedKey: string;
  },
  context: ProposalContext,
): Promise<ProposalResult> {
  const answers = voiceAnswers(input);
  if (answers === undefined) return { ok: false, code: "input-invalid" };
  const open = await openQuestion(thread.target, thread.selectedKey, context);
  if ("ok" in open) return open;
  // What comes of it is about this question: a yes to voice asking again is for no other.
  context.handles.questionOffered(thread.selectedKey, open.signature, JSON.stringify(open.pending));
  const { pending, signature, stillValid } = open;
  // Every question of the request is answered at once, as T3's own form does: by option number or
  // label, or free text, sent as written. (The spoken read-back's word rules went with it.)
  const built = answerValues(pending.questions, answers);
  if (!built.ok) return built;
  // T3 takes the request only when every required question has an answer, and a required
  // minimum of checked options is met by options, not text.
  for (const question of pending.questions) {
    const value = built.value.values[question.id];
    if (value === undefined) {
      if (question.required) return { ok: false, code: "answer-every-required-question" };
      continue;
    }
    if (
      question.multiSelect &&
      question.required &&
      question.minSelections !== undefined &&
      !(question.mayChooseNone === true && value.length === 0) &&
      (typeof value === "string" || value.length < question.minSelections)
    ) {
      return { ok: false, code: "too-few-options-chosen" };
    }
  }
  const answered = built.value.words
    .map((words) => {
      const asked = quoted(field("question", words.question.text), false);
      const given =
        "text" in words
          ? quoted(words.text, false)
          : words.options.length === 0
            ? "none"
            : words.options
                .map(
                  (option) =>
                    `${option.number}, ${quoted(field("optionLabel", option.label), false)}`,
                )
                .join(" and ");
      return `${asked}: ${given}`;
    })
    .join("; ");
  const readBack = closed(`${thread.head}: ${answered}.`);
  const { requestId } = pending;
  return {
    ok: true,
    proposal: {
      action: "answer",
      request: {
        kind: "answer",
        target: thread.target,
        requestId,
        signature,
        answers: built.value.values,
        shown: built.value.words.map((words) => ({
          question: words.question.text,
          answer:
            "text" in words
              ? words.text
              : words.options.map((option) => option.label).join(", ") || "None of the options",
        })),
      },
      readBack,
      withoutText: closed(thread.head),
      selectedKey: thread.selectedKey,
      stillValid,
    },
  };
}

function voiceAnswers(input: unknown): VoiceAnswer[] | undefined {
  if (!Array.isArray(input) || input.length === 0 || input.length > ANSWERS_MAX) return undefined;
  const answers: VoiceAnswer[] = [];
  for (const value of input) {
    const answer = objectArgs(value, ["question", "options", "text"]);
    // The model may name one option without wrapping it in a list.
    const named = answer?.options;
    const options = typeof named === "string" || typeof named === "number" ? [named] : named;
    if (
      answer === undefined ||
      (answer.question !== undefined &&
        (typeof answer.question !== "number" || !Number.isInteger(answer.question))) ||
      (options !== undefined &&
        (!Array.isArray(options) ||
          !options.every(
            (option) =>
              typeof option === "number" ||
              (typeof option === "string" && option.length <= NAME_MAX),
          ))) ||
      (answer.text !== undefined && typeof answer.text !== "string")
    ) {
      return undefined;
    }
    answers.push({
      ...(answer.question === undefined ? {} : { question: answer.question as number }),
      ...(options === undefined ? {} : { options: options as (number | string)[] }),
      ...(answer.text === undefined ? {} : { text: answer.text as string }),
    });
  }
  return answers;
}

/** The text of an answer that is one piece of free text and picks no option. */
function wordsOnly(input: unknown): string | undefined {
  const answers = voiceAnswers(input);
  const [answer] = answers ?? [];
  return answers?.length === 1 && answer?.options === undefined ? answer?.text : undefined;
}

async function launchProposal(
  action: "launch" | "run-skill",
  args: Record<string, unknown>,
  context: ProposalContext,
): Promise<ProposalResult> {
  if (
    typeof args.machine !== "string" ||
    typeof args.project !== "string" ||
    args.machine.length > NAME_MAX ||
    args.project.length > NAME_MAX
  ) {
    return { ok: false, code: "input-invalid" };
  }
  let prompt: string;
  // What the read-back says the thread is told: the prompt, or the skill and its arguments in
  // words, since normalization drops the slash that makes a prompt a skill run.
  let told: string;
  let skillName: string | undefined;
  if (action === "launch") {
    if (typeof args.prompt !== "string") return { ok: false, code: "input-invalid" };
    // A prompt that names a skill would run it outside the allowlist.
    if (namesASkill(args.prompt)) return { ok: false, code: "prompt-names-a-skill" };
    prompt = args.prompt;
    told = `prompt: ${quoted(prompt)}`;
  } else {
    const skill = skillPrompt(args, context.skills);
    if ("code" in skill) return { ok: false, code: skill.code };
    prompt = skill.prompt;
    skillName = skill.name;
    told = skillWords(skill.name, skill.arguments);
    // Spoken, a hyphenated name and a name with arguments can sound the same ("review-with-fix",
    // "review, with: 'fix'"): refuse when another allowed skill could be heard in these words.
    const said = normalizeSpoken(told);
    const heardAs = context.skills.some((other) => {
      if (other === skill.name) return false;
      const plain = normalizeSpoken(skillWords(other, ""));
      const withArgs = `${normalizeSpoken(`running the skill ${other}`)} with`;
      return said === plain || said === withArgs || said.startsWith(`${withArgs} `);
    });
    if (heardAs) return { ok: false, code: "skill-ambiguous" };
  }
  const refused = textRefusal(prompt, VOICE_TEXT_MAX);
  if (refused !== undefined) return refused;
  const target = await context.launchTarget(args.machine, args.project);
  if ("code" in target) return { ok: false, code: target.code };
  const lead = (machine: string, project: string) =>
    `Start a new thread on ${field("machine", machine)} in ${field("project", project)},`;
  const readBack = closed(
    `${lead(target.machine, target.project)} with ${field("title", target.modelSelection.model)} on ${field("title", target.provider)} in ${field("title", target.runtimeMode)}, ${told}`,
  );
  // As with threads: another destination whose lead could begin these words could trade words
  // with the machine and project ("Studio" + "QA in Web", "Studio in QA" + "Web").
  const said = normalizeSpoken(readBack);
  const elsewhere = target.otherDestinations.some((other) => {
    const words = normalizeSpoken(lead(other.machine, other.project));
    return said === words || said.startsWith(`${words} `);
  });
  if (elsewhere) return { ok: false, code: "destination-ambiguous" };
  // A skill run's read-back says the skill runs, so only providers that run `/name` natively
  // take one (Pi wants `/skill:name`; Codex passes `/name` through as text).
  if (action === "run-skill" && !SLASH_SKILL_DRIVERS.has(target.driver)) {
    return { ok: false, code: "skill-runs-unsupported-provider" };
  }
  const model = field("title", target.modelSelection.model);
  const runtimeMode = field("title", target.runtimeMode);
  return {
    ok: true,
    proposal: {
      action,
      request: {
        kind: "launch",
        environmentId: target.environmentId,
        projectId: target.projectId,
        title: launchTitle(prompt),
        prompt,
        modelSelection: target.modelSelection,
        runtimeMode: target.runtimeMode,
        ...(skillName === undefined ? {} : { skill: skillName }),
      },
      readBack,
      launch: {
        provider: field("title", target.provider),
        model,
        runtimeMode,
      },
    },
  };
}

/** Drivers whose agents run a leading `/name` as that skill. */
const SLASH_SKILL_DRIVERS: ReadonlySet<string> = new Set(["claudeAgent", "cursor"]);

function skillWords(name: string, args: string): string {
  return args === ""
    ? `running the skill ${name}.`
    : `running the skill ${name}, with: ${quoted(args)}`;
}

/** A skill run: an allowlisted skill, launched as a thread whose prompt starts `/<skill>`. */
function skillPrompt(
  args: Record<string, unknown>,
  skills: readonly string[],
):
  | { readonly prompt: string; readonly name: string; readonly arguments: string }
  | { readonly code: string } {
  const name = args.skill;
  const extra = args.arguments;
  if (
    typeof name !== "string" ||
    name.length > NAME_MAX ||
    (extra !== undefined && (typeof extra !== "string" || extra.length > ARGUMENT_MAX))
  ) {
    return { code: "input-invalid" };
  }
  const skill = name.trim().replace(/^\//u, "");
  if (!skills.includes(skill)) return { code: "skill-not-allowed" };
  // The prompt invokes the skill by its name, so it must be a plain one: letters and digits joined
  // by single hyphens or underscores. Providers strip trailing punctuation ("review." runs "review").
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/iu.test(skill)) return { code: "skill-name-invalid" };
  const trimmed = typeof extra === "string" ? extra.trim() : "";
  // Arguments are read back as words, so they must have some: "!" alone is silent.
  if (trimmed !== "" && normalizeSpoken(trimmed) === "") return { code: "input-invalid" };
  // Only the allowed skill runs: arguments naming another would run it too.
  if (namesASkill(trimmed)) return { code: "prompt-names-a-skill" };
  return {
    prompt: trimmed === "" ? `/${skill}` : `/${skill} ${trimmed}`,
    name: skill,
    arguments: trimmed,
  };
}

/** Text in quotes, ending in a full stop unless it already ends a sentence. */
function quoted(text: string, end = true): string {
  const body = `'${text}'`;
  return end && !/[.!?]$/u.test(text.trimEnd()) ? `${body}.` : body;
}

function closed(sentence: string): string {
  return `${sentence} ${READ_BACK_CLOSING}`;
}

/**
 * Whether a voice-launched prompt could invoke a skill. Providers trigger skills with a currency
 * sign or a slash, each with its own token rules, so any currency sign or slash refuses: a list of
 * forms kept leaking ("$2kn", "€1.5", "，/review"). The skill run's own `/name` is added after.
 */
export function namesASkill(text: string): boolean {
  return /[\p{Sc}/]/u.test(text);
}

const fold = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();

/** One match by folded name, else a closed code. */
export function pickNamed<T>(
  candidates: readonly T[],
  name: (candidate: T) => string,
  wanted: string,
  codes: { readonly none: string; readonly many: string },
): T | { readonly code: string } {
  const folded = fold(wanted);
  if (folded === "") return { code: codes.none };
  const exact = candidates.filter((candidate) => fold(name(candidate)) === folded);
  const found =
    exact.length > 0
      ? exact
      : candidates.filter((candidate) => fold(name(candidate)).includes(folded));
  if (found.length === 0) return { code: codes.none };
  return found.length === 1 ? (found[0] as T) : { code: codes.many };
}

/**
 * The machine a launch names. It is chosen among all of them, then has to be on: with "Dev" turned
 * off, the name must not settle for "Dev Backup".
 */
export function pickMachine<
  T extends { readonly environmentId: string; readonly connected: boolean },
>(
  known: readonly { readonly environmentId: string; readonly label: string }[],
  enabled: readonly T[],
  wanted: string,
): T | { readonly code: string } {
  const named = pickNamed(known, (entry) => entry.label, wanted, {
    none: "machine-not-found",
    many: "machine-ambiguous",
  });
  if ("code" in named) return named;
  const machine = enabled.find(({ environmentId }) => environmentId === named.environmentId);
  return machine?.connected ? machine : { code: "not-connected" };
}

/**
 * Whether two machines' launch leads ("on <machine> in <project>") could run into each other: the
 * same spoken name, or one being the other plus " in …".
 */
export function machineLeadsClash(mine: string, theirs: string): boolean {
  const a = normalizeSpoken(field("machine", mine));
  const b = normalizeSpoken(field("machine", theirs));
  // "in" may also end the longer name ("Studio In" + "Web" vs "Studio" + "In Web").
  const runsInto = (x: string, y: string) => y === `${x} in` || y.startsWith(`${x} in `);
  return a === b || runsInto(a, b) || runsInto(b, a);
}
