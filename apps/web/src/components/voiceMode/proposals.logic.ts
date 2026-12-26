// Custom (tkstang/voice): `take_action`'s proposals, ported from Switchboard src/core/voice/proposals.ts at
// 782442c. The page builds the exact request and writes the read-back from resolved fields;
// nothing here sends anything. See fork/features/voice.md.
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";

import { field } from "./fields.logic";
import type { GateProposal } from "./gate.logic";
import type { HandleTable } from "./handles.logic";
import {
  answerValues,
  launchTitle,
  textRefusal,
  VOICE_TEXT_MAX,
  type VoiceActRequest,
  type VoiceAnswer,
} from "./intents.logic";
import { normalizeSpoken, READ_BACK_CLOSING } from "./readback.logic";
import { isToolError, itemOfHandle, objectArgs } from "./readTools.logic";
import { questionSignature, type VoiceReads, type VoiceThreadItem } from "./voiceReads.logic";
import { SNOOZE_PRESETS, type SnoozePreset } from "./window.logic";

export const PROPOSE_ACTIONS = [
  "answer",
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
  "reply",
  "steer",
  "snooze",
  "settle",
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

export type VoiceProposal = GateProposal<VoiceActRequest>;

export type ProposalResult =
  | { readonly ok: true; readonly proposal: VoiceProposal }
  | { readonly ok: false; readonly code: string };

/** The fields that can hold what Thomas said. */
const WORD_FIELDS = ["answers", "text", "prompt", "arguments"] as const;
/** The one of them each action sends. The others act on a thread's state and send none. */
const SENT_WORDS: Partial<Record<ProposeAction, (typeof WORD_FIELDS)[number]>> = {
  answer: "answers",
  reply: "text",
  steer: "text",
  launch: "prompt",
  "run-skill": "arguments",
};
const isBlank = (value: unknown) =>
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
  switch (action) {
    case "answer":
      return answerProposal(
        args.answers,
        {
          target,
          head: head("Answer"),
          selectedKey,
        },
        context,
      );
    case "reply":
    case "steer": {
      if (typeof args.text !== "string") return { ok: false, code: "input-invalid" };
      const refused = textRefusal(args.text, VOICE_TEXT_MAX);
      if (refused !== undefined) return refused;
      const verb = action === "reply" ? "Reply to" : "Steer";
      return proposal(
        verb,
        { kind: action, target, text: args.text },
        `${head(verb)}: ${quoted(args.text)}`,
      );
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
  const { environmentId, threadId } = thread.target;
  const state = await context.reads.read(environmentId, threadId).catch(() => "thread-unavailable");
  if (typeof state === "string") return { ok: false, code: state };
  const pending = state.pending;
  if (pending === undefined) return { ok: false, code: "no-pending-request" };
  if (pending.kind !== "question") return { ok: false, code: "not-answerable-by-voice" };
  const signature = questionSignature(state);
  if (signature === undefined) return { ok: false, code: "question-not-resumable" };
  // Someone may have answered the request Thomas heard, and the thread asked another since.
  const read = context.handles.questionsRead.get(thread.selectedKey);
  if (read !== undefined && read !== signature) return { ok: false, code: "question-changed" };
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
      },
      readBack,
      selectedKey: thread.selectedKey,
      // The same request, with the same questions and choices, must still be pending.
      stillValid: async () => {
        const now = await context.reads.read(environmentId, threadId).catch(() => undefined);
        return typeof now === "object" && questionSignature(now) === signature;
      },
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
