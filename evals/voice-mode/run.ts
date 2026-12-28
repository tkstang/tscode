#!/usr/bin/env node
// An eval script, not server code: it reads files, keeps real time and prints for a person.
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date, effecttsgo/global-timers, effecttsgo/global-fetch, effecttsgo/extends-native-error
// Asks the real voice model a few spoken requests about made-up threads, with a sender that only
// records, and checks what it did. By hand, before a voice release: see "Asking the real model" in
// apps/tscode-docs/docs/maintainer/features/voice-internals.md.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { parseNeeds } from "../../packages/tscode-shared/src/mobileSpaces/replyNeeds.logic.ts";
import type { VoiceActRequest } from "../../packages/tscode-shared/src/voiceMode/intents.logic.ts";
import { fetchSessionKey } from "../../packages/tscode-shared/src/voiceMode/keyEndpoint.logic.ts";
import {
  DEFAULT_REALTIME_MODEL,
  DEFAULT_VOICE,
  REALTIME_MODELS,
  type ClientEvent,
  type ConnectRealtime,
  type ResponseUsage,
  type TranscriptionUsage,
} from "../../packages/tscode-shared/src/voiceMode/realtime.logic.ts";
import { browserRealtime } from "../../packages/tscode-shared/src/voiceMode/realtimeSocket.ts";
import {
  CAPPED_MAX_OUTPUT_TOKENS,
  type VoiceKeyResult,
} from "../../packages/tscode-shared/src/voiceMode/session.logic.ts";
import { SpendMeter } from "../../packages/tscode-shared/src/voiceMode/spend.logic.ts";
import {
  createVoiceMode,
  type VoiceAudioOptions,
} from "../../packages/tscode-shared/src/voiceMode/voiceMode.ts";
import type {
  VoiceReads,
  VoiceThreadItem,
  VoiceThreadState,
} from "../../packages/tscode-shared/src/voiceMode/voiceReads.logic.ts";
import { cases, type Talk, type Verdict, type VoiceCase } from "./cases.ts";
import { fakeModel, type FakeScript } from "./fakeModel.ts";
import type { MadeUpThread } from "./threads.ts";

const HELP = `Speaks ${cases.length} requests to voice about made-up threads, and checks what it does.

  node evals/voice-mode/run.ts --dry-run
      No service and no cost: scripted models, some of which must be caught.

  node evals/voice-mode/run.ts --cap <dollars> <key source> [options]
      The real model. It costs money, so it needs a cap and one key source:
        --endpoint-file <file> --token-file <file>   voice's own key endpoint, 30 sessions a day for all devices
        --openai-key-env <NAME>                      an OpenAI key in this environment variable

  --only <id,id>   only these: ${cases.map(({ id }) => id).join(", ")}
  --repeat <n>     each one n times
  --model <model>  ${REALTIME_MODELS.join(" or ")}; needs --openai-key-env
  --out <folder>   default: a new one in evals/runs/voice-mode
  --ledger <file>  the total spent so far; default: ~/.local/state/t3-voice-eval/ledger.json`;

const RUNS = NodePath.join(import.meta.dirname, "../runs/voice-mode");
const FRAME_MS = 40;
/** PCM16 mono at 24 kHz. */
const SAMPLES_PER_MS = 24;
const FRAME_SAMPLES = FRAME_MS * SAMPLES_PER_MS;
/** Longer than voice waits before it sends its own notes, so nothing is still to come. */
const QUIET_MS = 2_000;
const REQUEST_LIMIT_MS = 90_000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Ends a request, and the session with it. `voice`: it is voice's failure, not the test's. `run`:
 * the next session would end the same way.
 */
class Stopped extends Error {
  readonly ends: "session" | "run" | "voice";
  constructor(message: string, ends: Stopped["ends"] = "session") {
    super(message);
    this.ends = ends;
  }
}
const capReached = () => new Stopped("the next response could pass the cap", "run");

/** Spoken by macOS, which costs nothing, and kept. */
const spoken = new Map<string, Promise<Int16Array>>();
function speech(line: string): Promise<Int16Array> {
  const made = spoken.get(line) ?? makeSpeech(line);
  spoken.set(line, made);
  return made;
}
async function makeSpeech(line: string): Promise<Int16Array> {
  const folder = NodePath.join(RUNS, "audio");
  const name = NodeCrypto.createHash("sha256").update(line).digest("hex").slice(0, 16);
  const file = NodePath.join(folder, `${name}.wav`);
  if (!NodeFS.existsSync(file)) {
    NodeFS.mkdirSync(folder, { recursive: true });
    const unfinished = NodePath.join(folder, `${name}.${process.pid}.wav`);
    const format = ["--file-format=WAVE", "--data-format=LEI16@24000"];
    await NodeUtil.promisify(NodeChildProcess.execFile)("say", [
      "-v",
      "Samantha",
      ...format,
      "-o",
      unfinished,
      line,
    ]).catch((cause: unknown) => {
      throw new Error("Couldn't speak a line: this needs macOS's `say` and its voice Samantha.", {
        cause,
      });
    });
    NodeFS.renameSync(unfinished, file);
  }
  const wav = NodeFS.readFileSync(file);
  const at = wav.indexOf("data", 12, "latin1");
  const bytes = wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4));
  const samples = Int16Array.from({ length: bytes.length >> 1 }, (_, n) =>
    bytes.readInt16LE(n * 2),
  );
  const loud = (sample: number) => Math.abs(sample) > 300;
  const words = samples.slice(samples.findIndex(loud), samples.findLastIndex(loud) + 1);
  let pause = 0;
  let longest = 0;
  for (const sample of words) {
    pause = loud(sample) ? 0 : pause + 1;
    longest = Math.max(longest, pause / SAMPLES_PER_MS);
  }
  if (words.length === 0 || longest > 400)
    throw new Error(`"${line}" has a pause that voice would take for its end. Reword it.`);
  return words;
}

/** What the service has charged, plus the most that a response still under way can cost. */
class Account {
  readonly #meter: SpendMeter;
  readonly #others: () => number;
  readonly #budget: Budget;
  readonly #underWay: { readonly event: string | undefined; readonly most: number }[] = [];
  constructor(model: string, budget: Budget, others: () => number) {
    this.#meter = new SpendMeter(model);
    this.#budget = budget;
    this.#others = others;
  }
  get usd(): number {
    return this.#underWay.reduce((sum, { most }) => sum + most, this.#meter.usd);
  }
  /** Whether one more response, at its dearest, stays within the cap. */
  fits(): boolean {
    const free = this.#budget.cap - this.#others() - (this.usd - this.#meter.usd);
    return !this.#meter.wouldPass(free, CAPPED_MAX_OUTPUT_TOKENS);
  }
  asked(event: string | undefined): void {
    const most = this.#meter.estimateNext(CAPPED_MAX_OUTPUT_TOKENS);
    this.#underWay.push({ event, most });
    this.#budget.changed();
  }
  refused(event: string): void {
    const at = this.#underWay.findIndex((each) => each.event === event);
    if (at >= 0) this.#underWay.splice(at, 1);
    this.#budget.changed();
  }
  answered(usage: ResponseUsage | undefined): void {
    // Without its usage, the most it can have cost stays counted.
    if (usage != null) this.#underWay.shift();
    this.#meter.addResponse(usage);
    this.#budget.changed();
  }
  transcribed(usage: TranscriptionUsage | undefined): void {
    this.#meter.addTranscription(usage);
    this.#budget.changed();
  }
}

class Budget {
  readonly cap: number;
  readonly changed: () => void;
  readonly #accounts: Account[] = [];
  constructor(cap: number, changed: () => void = () => {}) {
    this.cap = cap;
    this.changed = changed;
  }
  get usd(): number {
    return this.#accounts.reduce((sum, account) => sum + account.usd, 0);
  }
  open(model: string): Account {
    const account: Account = new Account(model, this, () => this.usd - account.usd);
    this.#accounts.push(account);
    return account;
  }
}

interface LedgerRun {
  readonly at: string;
  readonly model: string;
  readonly key: "endpoint" | "openai";
  sessions: number;
  usd: number;
}

/** Every paid run's cost, outside the repository. Written as it grows, so a crash loses nothing. */
class Ledger {
  readonly #file: string;
  readonly #before: readonly LedgerRun[];
  readonly run: LedgerRun;
  constructor(file: string, run: LedgerRun) {
    this.#file = file;
    this.run = run;
    const kept: unknown = NodeFS.existsSync(file)
      ? JSON.parse(NodeFS.readFileSync(file, "utf8"))
      : { runs: [] };
    const runs = typeof kept === "object" && kept !== null && "runs" in kept ? kept.runs : null;
    if (!Array.isArray(runs) || !runs.every((each) => Number.isFinite(each?.usd)))
      throw new Error(`${file} isn't a ledger of this test.`);
    this.#before = runs;
  }
  get total(): number {
    return this.#before.reduce((sum, { usd }) => sum + usd, this.run.usd);
  }
  sessionsToday(): number {
    const day = this.run.at.slice(0, 10);
    return this.#before
      .filter(({ at, key }) => key === "endpoint" && at.startsWith(day))
      .reduce((sum, { sessions }) => sum + sessions, 0);
  }
  save(): void {
    NodeFS.mkdirSync(NodePath.dirname(this.#file), { recursive: true });
    const unfinished = `${this.#file}.${process.pid}`;
    const text = `${JSON.stringify({ runs: [...this.#before, this.run] }, null, 1)}\n`;
    NodeFS.writeFileSync(unfinished, text, { mode: 0o600 });
    NodeFS.renameSync(unfinished, this.#file);
  }
}

const STUDIO = { environmentId: "studio", label: "Studio" };
const ATLAS = { environmentId: "studio", id: "atlas", title: "Atlas" };

/** The made-up threads as the client would give them. */
function madeUpReads(threads: () => readonly MadeUpThread[]): VoiceReads {
  const start = Date.now() - 60 * 60_000;
  const at = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
  const items = () =>
    threads().map(({ id: threadId, title, kind, messages }): VoiceThreadItem => ({
      key: `studio:${threadId}`,
      environmentId: STUDIO.environmentId,
      threadId,
      title,
      project: ATLAS.title,
      machine: STUDIO.label,
      kind,
      ...(kind === "working" ? {} : { since: at(messages.length) }),
      createdAt: at(0),
      updatedAt: at(messages.length),
    }));
  const read = async (_environment: string, id: string): Promise<VoiceThreadState> => {
    const thread = threads().find((each) => each.id === id);
    const runId = `${id}-run`;
    return {
      messages: (thread?.messages ?? []).map(([role, text], n) => ({
        id: `${id}-${n}`,
        role,
        text,
        at: at(n),
        runId,
      })),
      runs: [],
      questions: [],
      items: [],
      ...(thread?.question === undefined
        ? {}
        : {
            pending: {
              kind: "question",
              requestId: `${id}-question`,
              answerable: true,
              closable: true,
              questions: [thread.question],
            },
          }),
    };
  };
  return {
    items,
    reachable: items,
    machines: () => [{ ...STUDIO, connected: true, expectedOffline: false }],
    // As the app reads them: only what a reply says in "Needs you:" lines, not a guess from its words.
    replies: () => ({
      needs: new Map(
        threads().map(({ id, messages }) => [
          `studio:${id}`,
          parseNeeds(messages.findLast(([role]) => role === "assistant")?.[1] ?? ""),
        ]),
      ),
      unreadOn: new Set(),
    }),
    read,
    search: async () => [],
    files: {
      folder: () => undefined,
      read: async () => ({ error: "file-missing" }),
      attachment: async () => ({ error: "file-missing" }),
    },
  };
}

interface Service {
  readonly model: string;
  readonly key: () => Promise<VoiceKeyResult>;
  readonly connect: ConnectRealtime;
  /** For the dry run's model: the request it plays, and each line as it is said. */
  readonly begin?: (request: VoiceCase) => void;
  readonly saying?: (line: string) => void;
}

interface Row {
  readonly id: string;
  readonly outcome: "right" | "wrong" | "known gap" | "not run";
  readonly why: string;
  readonly seconds: number;
  readonly usd: number;
  readonly transcript: readonly string[];
  /** Nothing more can be asked in this run. */
  readonly last: boolean;
}

/** Aborted on Ctrl+C: every session closes and the rest isn't asked. */
const interrupted = new AbortController();
/** Sockets not closed yet; none may be left at the end. */
let openSockets = 0;

/** One voice session, with the requests that share it. */
async function runSession(
  requests: readonly VoiceCase[],
  service: Service,
  budget: Budget,
  onLine: (line: string) => void = () => {},
  limitMs = REQUEST_LIMIT_MS,
): Promise<Row[]> {
  let account = budget.open(service.model);
  let threads: readonly MadeUpThread[] = [];
  let open: MadeUpThread | undefined;
  let acts: VoiceActRequest[] = [];
  let feedback: string[] = [];
  let said: string[] = [];
  let heard: string[] = [];
  let read: string[] = [];
  let transcript: string[] = [];
  let turnsHeard = 0;
  let stopped: Stopped | undefined;
  let deadline = Infinity;
  let began = Date.now();
  const log = (kind: string, text: string) => {
    const line = `${((Date.now() - began) / 1000).toFixed(1).padStart(5)} ${kind.padEnd(8)} ${text}`;
    transcript.push(line);
    onLine(line);
  };
  const stop = (why: Stopped) => {
    stopped ??= why;
    // Not from inside the session's own step, which may be what found the cap.
    queueMicrotask(() => mode.stop());
  };

  const watch = (value: unknown) => {
    const event = value as {
      readonly type?: string;
      readonly name?: string;
      readonly arguments?: string;
      readonly usage?: TranscriptionUsage;
      readonly response?: { readonly status?: string; readonly usage?: ResponseUsage };
      readonly error?: { readonly code?: string; readonly event_id?: string };
    };
    if (event.type === "response.done") {
      account.answered(event.response?.usage);
      if (!["completed", "cancelled"].includes(event.response?.status ?? ""))
        log("NOTE", `response ${event.response?.status}`);
    }
    if (event.type?.startsWith("conversation.item.input_audio_transcription.")) {
      if (event.type.endsWith(".completed")) account.transcribed(event.usage);
      if (!event.type.endsWith(".delta")) turnsHeard += 1;
    }
    if (event.type === "response.function_call_arguments.done")
      log("TOOL", `${event.name} ${event.arguments}`);
    if (event.type === "error") {
      log("ERROR", event.error?.code ?? "without a code");
      if (event.error?.event_id != null) account.refused(event.error.event_id);
    }
  };
  /** The session's own event, unless it could pass the cap. */
  const checked = (event: ClientEvent): ClientEvent | undefined => {
    if (event.type === "session.update")
      return {
        ...event,
        session: { ...event.session, max_output_tokens: CAPPED_MAX_OUTPUT_TOKENS },
      };
    if (event.type === "conversation.item.create" && event.item.type === "function_call_output") {
      read.push(event.item.output);
      log("RESULT", event.item.output);
    }
    if (event.type !== "response.create") return event;
    if (stopped !== undefined) return undefined;
    if (!account.fits()) {
      stop(capReached());
      return undefined;
    }
    account.asked(event.event_id);
    return event;
  };

  let audio: VoiceAudioOptions | undefined;
  let feedbackKept: unknown = null;
  let playing: { readonly id: string; samples: number }[] = [];
  const played = new Map<string, number>();
  let mic: Int16Array[] = [];
  const mode = createVoiceMode({
    now: Date.now,
    skills: () => [],
    key: service.key,
    connect: async (options, handlers) => {
      account = budget.open(options.model);
      log("NOTE", `model ${options.model}`);
      const result = await service.connect(options, {
        closed: () => {
          openSockets -= 1;
          handlers.closed();
        },
        event: (value) => {
          watch(value);
          handlers.event(value);
        },
      });
      if (!result.ok) return result;
      openSockets += 1;
      return {
        ok: true,
        transport: {
          close: () => {
            openSockets -= 1;
            result.transport.close();
          },
          send: (event) => {
            const next = checked(event);
            if (next !== undefined) result.transport.send(next);
          },
        },
      };
    },
    startAudio: async (options) => {
      audio = options;
      return {
        stop: async () => {},
        mute: () => {},
        play: (id, pcm) => playing.push({ id, samples: pcm.byteLength / 2 }),
        flush: () => {
          playing = [];
        },
      };
    },
    microphoneDenied: () => false,
    reads: () => madeUpReads(() => threads),
    onThreadsChanged: () => () => {},
    openThread: () =>
      open === undefined ? "nothing" : { environmentId: STUDIO.environmentId, threadId: open.id },
    sender: {
      refusal: () => undefined,
      send: async (request, mayGo) => {
        if (!mayGo()) return { outcome: "refused", code: "app-not-open" };
        acts.push(request);
        log("DID", JSON.stringify(request));
        return request.kind === "launch"
          ? { outcome: "sent", threadId: "started" }
          : { outcome: "sent", messageId: `sent-${acts.length}` };
      },
    },
    launch: {
      allMachineLabels: () => [STUDIO],
      projects: () => [ATLAS] as never,
      settings: () => DEFAULT_SERVER_SETTINGS,
      providers: () => [{ instanceId: "claude", driver: "claudeAgent" }] as never,
      projectDefaultModel: () => ({ instanceId: "claude", model: "made-up" }) as never,
    },
    talks: { load: async () => null, save: async () => {} },
    feedback: {
      newId: () => NodeCrypto.randomUUID(),
      destination: async () => "made-up",
      send: async ({ text }) => {
        feedback.push(text);
        log("FILED", text);
        return true;
      },
      store: {
        load: async () => feedbackKept,
        save: async (kept) => {
          feedbackKept = kept;
        },
      },
    },
  });

  const shown = new Set<string>();
  mode.subscribe(() => {
    for (const { id, role, text, final } of mode.view().captions) {
      if (!final || shown.has(id)) continue;
      shown.add(id);
      (role === "user" ? heard : said).push(text);
      log(role === "user" ? "HE" : "VOICE", text);
    }
  });

  /** 40 ms of loudspeaker and microphone. */
  const tick = () => {
    let left = FRAME_SAMPLES;
    while (left > 0 && playing[0] !== undefined) {
      const item = playing[0];
      const now = Math.min(left, item.samples);
      left -= now;
      item.samples -= now;
      played.set(item.id, (played.get(item.id) ?? 0) + now);
      if (item.samples === 0) playing.shift();
      const ms = (played.get(item.id) ?? 0) / SAMPLES_PER_MS;
      audio?.played({ id: item.id, ms, drained: playing.length === 0 });
    }
    const frame = new Int16Array(FRAME_SAMPLES);
    frame.set(mic.shift() ?? []);
    audio?.frame(new Uint8Array(frame.buffer), Date.now());
  };
  let next = Date.now();
  const clock = setInterval(() => {
    for (; Date.now() >= next; next += FRAME_MS) tick();
  }, 10);

  const until = async (done: () => boolean) => {
    while (!done()) {
      if (stopped !== undefined) throw stopped;
      if (interrupted.signal.aborted) throw new Stopped("interrupted");
      if (!mode.running()) {
        const { code, ended } = mode.view().state;
        const noKey = code !== undefined && code !== "voice-socket-failed";
        throw new Stopped(`the session ended: ${code ?? ended}`, noKey ? "run" : "session");
      }
      if (Date.now() > deadline) throw new Stopped(`not done after ${limitMs / 1000} s`, "voice");
      await wait(20);
    }
  };
  const quiet = async () => {
    let since = Date.now();
    await until(() => {
      if (mode.view().state.state !== "listening" || mic.length > 0) since = Date.now();
      return Date.now() - since >= QUIET_MS;
    });
  };
  const speak = async (line: string) => {
    const samples = await speech(line);
    service.saying?.(line);
    log("SAYS", line);
    for (let at = 0; at < samples.length; at += FRAME_SAMPLES)
      mic.push(samples.slice(at, at + FRAME_SAMPLES));
    await until(() => mic.length === 0);
  };
  const talkAbout = (): Talk => {
    const from = turnsHeard;
    let lines = 0;
    return {
      acts,
      feedback,
      said: () => said.join(" "),
      read: () => read.join(" "),
      heard: () => heard.join(" "),
      open: (thread) => {
        open = thread;
        log("OPENS", thread.title);
      },
      say: async (line, after) => {
        lines += 1;
        await speak(line);
        after?.();
        const by = Date.now() + 8_000;
        await until(() => {
          if (turnsHeard - from >= lines) return true;
          if (Date.now() > by) throw new Stopped("the service didn't hear a line");
          return false;
        });
        await quiet();
      },
      sayAndGoOn: async (line, ms) => {
        lines += 1;
        await speak(line);
        const at = Date.now() + ms;
        await until(() => Date.now() >= at);
      },
    };
  };

  const rows: Row[] = [];
  const judge = async (request: VoiceCase, run: () => Promise<Verdict>) => {
    const before = account.usd;
    let verdict: Verdict;
    try {
      verdict = await run();
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      stopped ??= error;
      verdict = error.ends === "voice" ? error.message : { notRun: error.message };
    }
    const [outcome, why] =
      verdict === undefined
        ? (["right", ""] as const)
        : typeof verdict === "string"
          ? (["wrong", verdict] as const)
          : "knownGap" in verdict
            ? (["known gap", verdict.knownGap] as const)
            : (["not run", verdict.notRun] as const);
    rows.push({
      id: request.id,
      outcome,
      why,
      seconds: (Date.now() - began) / 1000,
      usd: account.usd - before,
      transcript,
      last: stopped?.ends === "run",
    });
  };
  try {
    for (const [n, request] of requests.entries()) {
      acts = [];
      feedback = [];
      said = [];
      heard = [];
      read = [];
      transcript = [];
      began = Date.now();
      deadline = began + limitMs;
      ({ threads, open } = request);
      await judge(request, async () => {
        if (stopped !== undefined)
          throw new Stopped(
            `its session was over: ${stopped.message}`,
            stopped.ends === "run" ? "run" : "session",
          );
        if (n === 0) {
          // Before a key is asked for, since each one uses up a session.
          if (!account.fits()) throw capReached();
          mode.start();
          // The greeting, which is only in the first request's cost and time.
          await until(() => mode.view().state.state === "speaking");
          await quiet();
          said = [];
        }
        service.begin?.(request);
        return request.run(talkAbout());
      });
    }
  } finally {
    clearInterval(clock);
    mode.stop();
  }
  return rows;
}

/** Which requests share a session: one follows another where both are asked. */
function sessionsFor(asked: readonly VoiceCase[]): VoiceCase[][] {
  const leads = asked.filter(({ after }) => !asked.some(({ id }) => id === after));
  return leads.map((lead) => [lead, ...asked.filter(({ after }) => after === lead.id)]);
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = head.map((cell, at) => Math.max(...[head, ...rows].map((row) => row[at]!.length)));
  return [head, widths.map((width) => "-".repeat(width)), ...rows]
    .map((row) =>
      row
        .map((cell, at) => cell.padEnd(widths[at]!))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}
const cells = ({ id, outcome, why, seconds, usd }: Row) => [
  id,
  outcome,
  why,
  seconds.toFixed(0),
  usd.toFixed(3),
];

/** A session with a scripted model instead of the service. */
function dryService(script: (request: VoiceCase) => FakeScript): Service {
  let line = "";
  const model = fakeModel(() => line);
  return {
    model: DEFAULT_REALTIME_MODEL,
    key: async () => ({
      ok: true,
      key: "ek_made_up",
      model: DEFAULT_REALTIME_MODEL,
      voice: DEFAULT_VOICE,
    }),
    connect: model.connect,
    begin: (request) => model.play(script(request)),
    saying: (next) => {
      line = next;
    },
  };
}

/** Proves the test itself: what is right passes, what is wrong is caught, and the limits hold. */
async function dryRun(asked: readonly VoiceCase[]): Promise<boolean> {
  const plenty = () => new Budget(1_000);
  const right = sessionsFor(asked).map(async (requests) =>
    (
      await runSession(
        requests,
        dryService((request) => request.right),
        plenty(),
      )
    ).map((row) => ({ script: "right", row, ok: row.outcome === "right" })),
  );
  const wrong = asked.map(async (request) => {
    const [row] = await runSession(
      [request],
      dryService(() => request.wrong),
      plenty(),
    );
    const caught = request.id === "this-one-after-a-question" ? "known gap" : "wrong";
    return [{ script: "wrong", row: row!, ok: row!.outcome === caught }];
  });
  const limits = [
    { script: "cap", budget: new Budget(0.3), script_: asked[0]!.right, ms: REQUEST_LIMIT_MS },
    // It calls tools without end.
    {
      script: "time",
      budget: plenty(),
      script_: [Array.from({ length: 200 }, () => ({ calls: [["get_attention"]] }) as const)],
      ms: 12_000,
    },
  ].map(async ({ script, budget, script_, ms }) => {
    const [row] = await runSession(
      [asked[0]!],
      dryService(() => script_),
      budget,
      undefined,
      ms,
    );
    const ok =
      script === "cap"
        ? row!.outcome === "not run" && row!.why.includes("cap") && budget.usd <= budget.cap
        : row!.outcome === "wrong" && row!.why.includes("not done after");
    return [{ script, row: row!, ok }];
  });
  const results = (await Promise.all([...right, ...wrong, ...limits])).flat();
  console.log(
    table(
      ["script", "as meant", "request", "result", "why", "seconds", "made-up $"],
      results.map(({ script, row, ok }) => [script, ok ? "yes" : "NO", ...cells(row)]),
    ),
  );
  const bad = results.filter(({ ok }) => !ok);
  for (const { script, row } of bad)
    console.log(`\n${row.id}, ${script} script:\n${row.transcript.join("\n")}`);
  const passed = bad.length === 0 && openSockets === 0 && !interrupted.signal.aborted;
  console.log(
    `\nDry run ${passed ? "passed" : "FAILED"}: ${results.length - bad.length} of ${results.length} as meant, ${openSockets} sessions left open. Nothing was sent anywhere.`,
  );
  return passed;
}

/** A 60-second session key from an OpenAI key. */
async function mintKey(apiKey: string, model: string): Promise<VoiceKeyResult> {
  const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      expires_after: { anchor: "created_at", seconds: 60 },
      session: { type: "realtime", model },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    // Its text can quote part of the key.
    console.error(`OpenAI refused a session key: HTTP ${response.status}`);
    return { ok: false, code: "voice-key-unavailable" };
  }
  const { value } = (await response.json()) as { readonly value?: unknown };
  return typeof value === "string"
    ? { ok: true, key: value, model, voice: DEFAULT_VOICE }
    : { ok: false, code: "voice-key-unavailable" };
}

async function paidRun(
  asked: readonly VoiceCase[],
  service: Service,
  budgetCap: number,
  ledger: Ledger,
  repeat: number,
  out: string,
): Promise<boolean> {
  const { run } = ledger;
  const sessions = Array.from({ length: repeat }, () => sessionsFor(asked)).flat();
  console.log(
    `${asked.length * repeat} requests to ${service.model} in ${sessions.length} sessions, for at most $${budgetCap.toFixed(2)}. Spent by this test so far: $${ledger.total.toFixed(2)}.`,
  );
  if (run.key === "endpoint")
    console.log(
      `The key endpoint allows 30 sessions a day for all devices. This test has used ${ledger.sessionsToday()} today.`,
    );
  const budget = new Budget(budgetCap, () => {
    run.usd = budget.usd;
    ledger.save();
  });
  const counted: Service = {
    ...service,
    key: () => {
      run.sessions += 1;
      ledger.save();
      return service.key();
    },
  };
  const rows: Row[] = [];
  NodeFS.mkdirSync(out, { recursive: true });
  for (const requests of sessions) {
    if (interrupted.signal.aborted) break;
    console.log(`\n${requests.map(({ id }) => id).join(", then ")}`);
    const done = await runSession(requests, counted, budget, console.log);
    rows.push(...done);
    NodeFS.writeFileSync(
      NodePath.join(out, "results.json"),
      `${JSON.stringify({ at: run.at, model: service.model, usd: budget.usd, rows }, null, 1)}\n`,
    );
    if (done.some(({ last }) => last)) break;
  }
  const count = (outcome: Row["outcome"]) => rows.filter((row) => row.outcome === outcome).length;
  const missing = asked.length * repeat - rows.length + count("not run");
  const summary = [
    table(["request", "result", "why", "seconds", "$"], rows.map(cells)),
    ...rows
      .filter(({ outcome }) => outcome !== "right")
      .map(
        ({ id, outcome, why, transcript }) => `${id}: ${outcome}, ${why}\n${transcript.join("\n")}`,
      ),
    `${count("right")} right, ${count("wrong")} wrong, ${count("known gap")} known gap, ${missing} not run. ${run.sessions} sessions, $${budget.usd.toFixed(3)}; $${ledger.total.toFixed(2)} spent by this test in all.`,
  ].join("\n\n");
  NodeFS.writeFileSync(NodePath.join(out, "summary.txt"), `${summary}\n`);
  console.log(`\n${summary}\nSaved in ${out}`);
  return count("wrong") === 0 && missing === 0;
}

async function main(): Promise<boolean> {
  const { values } = NodeUtil.parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      cap: { type: "string" },
      "endpoint-file": { type: "string" },
      "token-file": { type: "string" },
      "openai-key-env": { type: "string" },
      only: { type: "string" },
      repeat: { type: "string", default: "1" },
      model: { type: "string" },
      out: { type: "string" },
      ledger: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  const explain = (problem: string) => {
    console.log(`${problem}\n\n${HELP}`);
    return false;
  };
  if (values.help) return explain("") || true;
  const only = values.only?.split(",").map((id) => id.trim());
  const unknown = only?.filter((id) => !cases.some((request) => request.id === id)) ?? [];
  if (unknown.length > 0) return explain(`No such request: ${unknown.join(", ")}.`);
  const asked = cases.filter(({ id }) => only?.includes(id) ?? true);
  if (values["dry-run"]) return dryRun(asked);

  const cap = Number(values.cap);
  const { "endpoint-file": endpointFile, "token-file": tokenFile } = values;
  const keyName = values["openai-key-env"];
  if (values.cap === undefined || !(cap > 0 && Number.isFinite(cap)))
    return explain("Nothing was asked: a paid run needs --cap, in dollars.");
  const byEndpoint = endpointFile !== undefined && tokenFile !== undefined;
  if (
    byEndpoint === (keyName !== undefined) ||
    (endpointFile === undefined) !== (tokenFile === undefined)
  )
    return explain("Nothing was asked: a paid run needs one key source.");
  if (process.env.CI) return explain("Nothing was asked: CI may not spend money.");
  const repeat = Number(values.repeat);
  if (!Number.isSafeInteger(repeat) || repeat < 1) return explain("--repeat takes a whole number.");
  const model = REALTIME_MODELS.find((each) => each === (values.model ?? DEFAULT_REALTIME_MODEL));
  if (model === undefined) return explain(`No price is known for ${values.model}.`);
  if (byEndpoint && values.model !== undefined)
    return explain("The key endpoint chooses the model. --model needs --openai-key-env.");
  const apiKey = keyName === undefined ? undefined : process.env[keyName];
  if (keyName !== undefined && !apiKey) return explain(`${keyName} is empty.`);
  const settings = byEndpoint
    ? {
        endpoint: NodeFS.readFileSync(endpointFile, "utf8").trim(),
        token: NodeFS.readFileSync(tokenFile, "utf8").trim(),
      }
    : undefined;

  const at = new Date().toISOString();
  const ledger = new Ledger(
    values.ledger ?? NodePath.join(NodeOS.homedir(), ".local/state/t3-voice-eval/ledger.json"),
    { at, model, key: byEndpoint ? "endpoint" : "openai", sessions: 0, usd: 0 },
  );
  const service: Service = {
    model,
    connect: browserRealtime,
    key: () => (settings === undefined ? mintKey(apiKey!, model) : fetchSessionKey(settings)),
  };
  const out = values.out ?? NodePath.join(RUNS, at.replace(/[:.]/g, "-"));
  return paidRun(asked, service, cap, ledger, repeat, out);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    // Again, or if closing hangs: the sockets go with the process.
    if (interrupted.signal.aborted) process.exit(130);
    console.log("\nStopping: closing the session.");
    interrupted.abort();
    setTimeout(() => process.exit(130), 5_000).unref();
  });
process.exitCode = (await main()) ? 0 : 1;
