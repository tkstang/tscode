// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers -- voice runs outside Effect
/* oxlint-disable t3code/no-untranslated-copy -- the model's notes and Thomas's English-only panel */
// Custom (tkstang/voice): the client's one voice session, its audio and what the panel shows. Each
// client passes its own audio, state and commands. See fork/features/voice.md.
import { VoiceActs, type ActSender, type ActView } from "./acts.logic.ts";
import { DoneWatches } from "./doneWatch.logic.ts";
import { field } from "./fields.logic.ts";
import { FeedbackOutbox, type VoiceFeedbackPlatform } from "./feedback.logic.ts";
import { ActGate } from "./gate.logic.ts";
import { VoiceHands, type HandsTarget } from "./hands.logic.ts";
import type { HandleTable } from "./handles.logic.ts";
import type { VoiceActRequest } from "./intents.logic.ts";
import { resolveLaunchTarget, type VoiceLaunchPlatform } from "./launchTarget.ts";
import { SessionMeasure, type SessionMeasures } from "./measure.logic.ts";
import { redact } from "./redact.logic.ts";
import type { VoiceListScope } from "./reads.ts";
import type { ConnectRealtime } from "./realtime.logic.ts";
import {
  VoiceSession,
  type VoiceCaption,
  type VoiceEndReason,
  type VoiceKeyResult,
  type VoicePlayed,
  type VoiceStateView,
  type VoiceSessionOptions,
  type VoiceTools,
} from "./session.logic.ts";
import {
  skillReadStep,
  skillResultNote,
  skillWatchStep,
  type SkillWatch,
} from "./skillResults.logic.ts";
import { VoiceTalks, type VoiceTalkStore } from "./talks.logic.ts";
import {
  carryLines,
  switchNote,
  voiceOnlyNote,
  type VoiceOnlyCall,
  type VoiceOnlyOptions,
} from "./voiceOnly.logic.ts";
import { createToolHost } from "./toolHost.logic.ts";
import {
  holdAt,
  quietWatch,
  machineConnected,
  threadItemKey,
  type VoiceOpenThread,
  type VoiceReads,
  type VoiceThreadItem,
} from "./voiceReads.logic.ts";

/** A single-thread session's thread (decision V7). */
export interface VoiceModeThread {
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
}

/** The transcript kept after End, until the next session starts (bounded). */
const MAX_CAPTIONS = 40;
/** The owner refuses more than these, whole. */
const FEEDBACK_TEXT_MAX = 4_000;
const FEEDBACK_TRANSCRIPT_MAX = 40_000;

export interface VoiceModeView {
  readonly voiceOnly?: boolean;
  readonly state: VoiceStateView;
  readonly captions: readonly VoiceCaption[];
  /** The microphone or playback failed to open. */
  readonly audioFailed: boolean;
  /** The panel shows: a session runs, failed, or its transcript is kept after End. */
  readonly open: boolean;
  /** How long the last session ran, once it ended. */
  readonly endedAfterSeconds?: number;
  /** The session began about everything, whatever thread it has narrowed to since. */
  readonly everything?: boolean;
  /** The thread the session is about: a single-thread session, or one voice narrowed to. */
  readonly about?: { readonly key: string; readonly title: string };
  /** Recent acts: on their way, sent, or how they ended. */
  readonly acts: readonly ActView[];
}

const IDLE: VoiceStateView = { state: "idle", muted: false };
const CLOSED: VoiceModeView = {
  state: IDLE,
  captions: [],
  audioFailed: false,
  open: false,
  acts: [],
};

export const voiceActive = (state: VoiceStateView): boolean =>
  state.state !== "idle" && state.state !== "unavailable";

/** An open microphone and playback (PCM16 mono 24 kHz both ways). */
export interface VoiceAudio {
  stop(): Promise<void>;
  mute(muted: boolean): void;
  /** Queues one reply frame under its audio item. */
  play(id: string, audio: Uint8Array): void;
  /** Drops queued playback: a barge-in, or the session ended. */
  flush(): void;
}

export interface VoiceAudioOptions {
  readonly signal: AbortSignal;
  /** Each microphone frame, with when its last sample was captured on the platform's clock. */
  readonly frame: (pcm: Uint8Array, capturedAt: number) => void;
  readonly played: (report: VoicePlayed) => void;
  /** The platform took the audio away: a call, or the route changed. */
  readonly lost?: () => void;
}

/** What a client provides. */
export interface VoiceModePlatform {
  readonly voiceOnly?: (options: VoiceOnlyOptions) => VoiceOnlyCall;
  /** The one clock capture times, played reports and the session share. */
  readonly now: () => number;
  readonly connect: ConnectRealtime;
  readonly key: () => Promise<VoiceKeyResult>;
  /** Skills voice may launch by name (decision V4). */
  readonly skills: () => readonly string[];
  readonly startAudio: (options: VoiceAudioOptions) => Promise<VoiceAudio>;
  /** Whether a failed `startAudio` was a refused permission, not an audio failure. */
  readonly microphoneDenied: (error: unknown) => boolean;
  readonly reads: (scope: VoiceListScope) => VoiceReads;
  /** Calls `listener` whenever the threads `reachable` reads, or the `machines`, change. */
  readonly onThreadsChanged: (listener: () => void) => () => void;
  /**
   * What is open on screen, noted on this device as the user begins to speak and named to the model
   * only when they refer to it. Left out, voice doesn't offer it.
   */
  readonly openThread?: () => VoiceOpenThread;
  readonly hands?: () => HandsTarget | undefined;
  readonly sender: ActSender;
  readonly launch: VoiceLaunchPlatform;
  /** False when voice's own sound reaches the microphone, as on a phone's speaker. Default true. */
  readonly cutOnSound?: () => boolean;
  readonly recordMeasures?: (measures: SessionMeasures) => void;
  /** Where feedback about voice goes, and is kept until it has. */
  readonly feedback?: VoiceFeedbackPlatform;
  /** Where the last few conversations are kept, on this device. */
  readonly talks: VoiceTalkStore;
  /** No act after thread text reaches the model, until the user begins another turn. */
  readonly newTurnAfterReading?: boolean;
  /** Changes whenever the app stops being in front of the user; undefined while it isn't. */
  readonly presence?: () => number | undefined;
}

const ACT_WORDS: Record<Exclude<VoiceActRequest["kind"], "launch">, string> = {
  answer: "Answer to",
  reply: "Reply to",
  steer: "Steer",
  snooze: "Snooze",
  unsnooze: "Unsnooze",
  settle: "Settle",
  unsettle: "Unsettle",
  "mark-read": "Mark read:",
  "mark-unread": "Mark unread:",
};

export type VoiceMode = ReturnType<typeof createVoiceMode>;

export function createVoiceMode(platform: VoiceModePlatform) {
  let listed: ReadonlySet<string> | undefined;
  const launched = new Set<string>();
  const voiceModeReads = platform.reads({ listed: () => listed, launched: () => launched });

  let view = CLOSED;
  const listeners = new Set<() => void>();
  function set(next: Partial<VoiceModeView>) {
    replace({ ...view, ...next });
  }
  /** The whole view, so that nothing of the last session's stays. */
  function replace(next: VoiceModeView) {
    view = next;
    for (const listener of listeners) listener();
  }

  let audio: VoiceAudio | undefined;
  let abort: AbortController | undefined;
  let audioFailed = false;

  function releaseAudio() {
    abort?.abort();
    abort = undefined;
    void audio?.stop();
    audio = undefined;
  }

  let startThread: VoiceModeThread | undefined;
  let lastThread: VoiceModeThread | undefined;
  let carried = "";
  type Handover = { muted: boolean; context: ReturnType<typeof topic> };
  let switched: Handover | undefined;
  let navigate: ((environmentId: string, threadId: string) => void) | undefined;
  let shownSelection = 0;

  function titleOf(key: string): string | undefined {
    return voiceModeReads.reachable().find((item) => item.key === key)?.title;
  }

  /** "Answer to Retry webhook deliveries": an act and its thread, for the panel. */
  function actLabel(request: VoiceActRequest): string {
    if (request.kind === "launch") return `New thread: ${request.title}`;
    const title =
      titleOf(threadItemKey(request.target.environmentId, request.target.threadId)) ?? "a thread";
    if (request.kind === "answer" && request.closes !== undefined)
      return request.closes === ""
        ? `Close the question on ${title}`
        : `Close and reply to ${title}`;
    return `${ACT_WORDS[request.kind]} ${title}`;
  }

  /** "Studio · t3code": titles repeat across machines and projects. */
  function actWhere(request: VoiceActRequest): string | undefined {
    if (request.kind === "launch") {
      const machine = voiceModeReads
        .machines()
        .find((entry) => entry.environmentId === request.environmentId);
      const project = platform.launch
        .projects()
        .find(
          (entry) =>
            entry.environmentId === request.environmentId && entry.id === request.projectId,
        );
      return [machine?.label, project?.title].filter(Boolean).join(" · ");
    }
    const key = threadItemKey(request.target.environmentId, request.target.threadId);
    const item = voiceModeReads.reachable().find((entry) => entry.key === key);
    return [item?.machine, item?.project].filter(Boolean).join(" · ");
  }

  // One for the page: an act on its way still goes after End.
  const acts = new VoiceActs(platform.sender, actLabel, {
    note: (text, owner) => {
      if (owner === sessionOwner) session.note(text);
    },
    changed: () => set({ acts: acts.views() }),
    where: actWhere,
    launched: ({ skill, ...thread }, owner) => {
      if (owner === undefined || owner !== sessionOwner || !voiceModeRunning()) return;
      launched.add(threadItemKey(thread.environmentId, thread.threadId));
      if (skill === undefined) return;
      const initialHold = holdAt(
        voiceModeReads
          .reachable()
          .find((item) => item.key === threadItemKey(thread.environmentId, thread.threadId)),
      );
      skillWatches.push({ ...thread, initialHold, skill, seenWorking: false });
      checkWatches();
    },
    tellWhenDone: (watch, owner) => {
      if (owner === undefined || owner !== sessionOwner || !voiceModeRunning()) return;
      doneWatches?.add(watch);
      checkWatches();
    },
    ...(platform.presence === undefined ? {} : { presence: platform.presence }),
  });

  /** The live session's acts owner; skill runs it launched are watched until they finish (V4). */
  let sessionOwner: object | undefined;
  /** As `sessionOwner`, but still the last session's once it has ended. */
  let lastOwner: object | undefined;
  /** As `lastOwner`, until he has the conversation forgotten. */
  let copyOwner: object | undefined;
  let sessionHandles: HandleTable | undefined;
  let skillWatches: (SkillWatch & { initialHold: number | undefined })[] = [];
  let stopWatching: (() => void) | undefined;
  /** The live session's own, so a late read from an ended one can't speak into the next. */
  let doneWatches: DoneWatches | undefined;
  let hands: VoiceHands | undefined;

  const watching = () => skillWatches.length + (doneWatches?.size ?? 0) > 0;

  /** Follows the threads only while something is watched. */
  function checkWatches() {
    if (watching()) stopWatching ??= platform.onThreadsChanged(checkWatches);
    checkSkillWatches();
    doneWatches?.check();
    if (watching()) return;
    stopWatching?.();
    stopWatching = undefined;
  }

  function checkSkillWatches() {
    const owner = sessionOwner;
    const items = voiceModeReads.reachable();
    const connected = (environmentId: string) =>
      machineConnected(voiceModeReads.machines(), environmentId);
    skillWatches = skillWatches.filter((watch) => {
      if (watch.reading === true || !connected(watch.environmentId)) return true;
      const key = threadItemKey(watch.environmentId, watch.threadId);
      const observed = items.find((item) => item.key === key);
      if (observed?.heldStop && quietWatch(watch.initialHold, observed)) return false;
      const step = skillWatchStep(
        watch,
        observed?.heldKind ? { ...observed, kind: observed.heldKind } : observed,
      );
      if (step.step === "wait") return true;
      if (step.step === "note") {
        if (quietWatch(watch.initialHold, observed)) return false;
        // Mostly a request; naming a failed run here only makes voice ask before it sends.
        sessionHandles?.asked.add(key);
        session.note(step.note);
        return false;
      }
      watch.reading = true;
      const row = ({ kind, updatedAt }: VoiceThreadItem) => `${kind} ${updatedAt}`;
      void voiceModeReads
        .read(watch.environmentId, watch.threadId)
        .catch(() => "thread-unavailable" as const)
        .then((state) => {
          watch.reading = false;
          if (sessionOwner !== owner || !skillWatches.includes(watch)) return;
          if (skillReadStep(watch, state, connected(watch.environmentId)) === "keep") {
            // A read that failed is tried once more; a run still going waits for its row to change,
            // which it may have done during the read.
            const item = voiceModeReads.reachable().find((each) => each.key === key);
            if (typeof state === "string" || (item !== undefined && row(item) !== row(step.item)))
              checkWatches();
            return;
          }
          skillWatches = skillWatches.filter((each) => each !== watch);
          if (
            !quietWatch(watch.initialHold, step.item) &&
            !quietWatch(
              watch.initialHold,
              voiceModeReads.reachable().find((each) => each.key === key),
            )
          )
            session.note(skillResultNote(watch, step.item, state));
          checkWatches();
        });
      return true;
    });
  }

  function clearWatches() {
    hands?.clear();
    hands = undefined;
    launched.clear();
    skillWatches = [];
    doneWatches?.clear();
    doneWatches = undefined;
    stopWatching?.();
    stopWatching = undefined;
  }

  function tools(handles: HandleTable): VoiceTools {
    const thread = startThread;
    const owner = {};
    sessionOwner = owner;
    lastOwner = owner;
    copyOwner = owner;
    clearWatches();
    const watches = new DoneWatches({
      reads: voiceModeReads,
      note: (text, asks) => {
        if (sessionOwner !== owner) return;
        if (asks !== undefined) handles.asked.add(asks);
        session.note(text);
      },
    });
    sessionHandles = handles;
    doneWatches = watches;
    const target = platform.hands?.();
    const visible = (item: VoiceThreadItem) =>
      item.environmentId !== target?.environmentId || item.threadId !== target.threadId;
    if (target)
      hands = new VoiceHands(
        target,
        voiceModeReads,
        (text) => {
          if (sessionOwner === owner) session.note(text);
        },
        platform.onThreadsChanged,
        async () => (await talks.unforgotten()) ?? [],
      );
    return createToolHost({
      ...(hands ? { hands } : {}),
      acting: {
        gate: new ActGate<VoiceActRequest>(acts.forSession(owner)),
        lastUserTurn: () => session.latestUserTurn(),
        currentTurn: () => session.currentTurn(),
        launchTarget: (machine, project) =>
          resolveLaunchTarget(platform.launch, voiceModeReads.machines(), machine, project),
        skills: platform.skills,
      },
      reads: target
        ? {
            ...voiceModeReads,
            items: () => voiceModeReads.items().filter(visible),
            reachable: () => voiceModeReads.reachable().filter(visible),
          }
        : voiceModeReads,
      handles,
      openThread: platform.openThread !== undefined,
      turns: () => session.turns(),
      ...(platform.newTurnAfterReading === undefined
        ? {}
        : { newTurnAfterReading: platform.newTurnAfterReading }),
      watch: async (environmentId, threadId) => {
        const result = await watches.addThread(environmentId, threadId);
        if (sessionOwner === owner) checkWatches();
        return result;
      },
      ...(thread === undefined
        ? {}
        : {
            thread: {
              key: threadItemKey(thread.environmentId, thread.threadId),
              title: thread.title,
            },
          }),
      timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      talks: {
        past: (back, key) => talks.past(back, key),
        startedAt: (at) => talks.startedAt(at),
        narrowed: (about) => {
          talks.narrowed(about);
          if (platform.voiceOnly)
            lastThread =
              voiceModeReads.reachable().find((item) => item.key === about.key) ?? startThread;
        },
      },
      ...(outbox === undefined
        ? {}
        : {
            feedback: async (text) => {
              const since = outbox.forgotten();
              // Its end is what he is talking about.
              const said = await talks.unforgotten();
              // Another conversation may have begun meanwhile, and that one isn't what he reported.
              // Nor is a forgotten one's text, even if the device lost the note of that.
              const transcript =
                copyOwner === owner && said ? said.join("\n").slice(-FEEDBACK_TRANSCRIPT_MAX) : "";
              return outbox.file(
                {
                  text: redact(text, FEEDBACK_TEXT_MAX),
                  ...(transcript === ""
                    ? {}
                    : {
                        transcript,
                        ...(view.about === undefined
                          ? {}
                          : { about: field("title", view.about.title) }),
                      }),
                  refusals: lastOwner === owner ? refusals.slice(-50) : [],
                },
                since,
              );
            },
          }),
      focused: (key) => {
        set({ about: { key, title: titleOf(key) ?? "a thread" } });
      },
    });
  }

  /** A thread voice names opens in the focused pane (the main window's route). */
  function followSelection(state: VoiceStateView) {
    const version = state.selectionVersion ?? 0;
    if (state.selectedKey === undefined || version === shownSelection) return;
    shownSelection = version;
    if (startThread !== undefined) return;
    const item = voiceModeReads.reachable().find((entry) => entry.key === state.selectedKey);
    if (item !== undefined) navigate?.(item.environmentId, item.threadId);
  }

  const measure = new SessionMeasure();
  const talks = new VoiceTalks(platform.talks);
  const outbox =
    platform.feedback === undefined ? undefined : new FeedbackOutbox(platform.feedback);
  /** Why acts were refused in this conversation, for a copied transcript. */
  let refusals: string[] = [];

  let onlyCall: VoiceOnlyCall | undefined;
  let waitingForList: ((ready: boolean) => void) | undefined;
  let switching: Promise<string[] | undefined> | undefined;
  let tap:
    | { key: string | undefined; running: boolean; timer: ReturnType<typeof setTimeout> }
    | undefined;
  function cancelTap() {
    clearTimeout(tap?.timer);
    tap = undefined;
  }

  const sessionOptions: VoiceSessionOptions = {
    observe: (event) => {
      if (event.type === "tool" && event.name === "take_action" && event.code !== undefined)
        refusals.push(event.code);
      const measures = measure.observe(event);
      if (measures !== undefined) platform.recordMeasures?.(measures);
    },
    // The gate's timing evidence and the capture times share this clock.
    now: platform.now,
    connect: platform.connect,
    key: platform.key,
    tools,
    playback: "page",
    ...(platform.cutOnSound === undefined ? {} : { cutOnSound: platform.cutOnSound }),
    ...(platform.openThread === undefined ? {} : { openThread: platform.openThread }),
    askMicrophone: async () => {
      const controller = new AbortController();
      abort = controller;
      try {
        audio = await platform.startAudio({
          signal: controller.signal,
          frame: (pcm, capturedAt) => session.audio(pcm, capturedAt),
          played: (report) => session.played(report),
          lost: () => {
            if (abort === controller) session.stop("audio-changed");
          },
        });
        return true;
      } catch (error) {
        // A refused permission is a denial; anything else is an audio failure.
        if (abort === controller) audioFailed = !platform.microphoneDenied(error);
        return false;
      }
    },
    sink: {
      state: (state) => {
        const terminal = !voiceActive(state);
        if (terminal) {
          waitingForList?.(false);
          onlyCall = undefined;
          releaseAudio();
          sessionOwner = undefined;
          clearWatches();
        } else audio?.mute(state.muted);
        followSelection(state);
        const startedAt = view.state.startedAt;
        if (platform.voiceOnly && state.state === "unavailable" && startedAt !== undefined)
          switched = handover(view.voiceOnly === true);
        set({
          state,
          ...(terminal && startedAt !== undefined
            ? { endedAfterSeconds: Math.floor((Date.now() - Date.parse(startedAt)) / 1000) }
            : {}),
          ...(state.state === "unavailable" ? { audioFailed } : {}),
        });
      },
      caption: (caption) => {
        talks.caption(caption);
        const captions = [...view.captions];
        const index = captions.findIndex((line) => line.id === caption.id);
        // Updates keep their original turn position.
        if (index < 0) captions.push(caption);
        else captions[index] = caption;
        set({ captions: captions.slice(-MAX_CAPTIONS) });
      },
      output: (output) => audio?.play(output.id, output.audio),
      flush: () => audio?.flush(),
    },
  };
  const session = new VoiceSession(sessionOptions);

  const voiceModeRunning = (): boolean => voiceActive(view.state);

  function topic(only: boolean, focus?: VoiceModeThread) {
    const open = only && !focus ? platform.openThread?.() : undefined;
    const key =
      open && typeof open !== "string"
        ? threadItemKey(open.environmentId, open.threadId)
        : undefined;
    return { focus, key };
  }

  // Home mounts its filter only while a call is running. Wait for it before reading even the title.
  function openThreadNote(key: string, previous?: string): VoiceOnlyOptions["note"] {
    const note = (ready: boolean) => {
      const thread =
        ready && !voiceModeReads.limited?.()
          ? voiceModeReads.items().find((item) => item.key === key)
          : undefined;
      if (thread) {
        lastThread = thread;
        const about = { key, title: thread.title };
        talks.narrowed(about);
        set({ about });
      }
      return voiceOnlyNote(voiceModeReads.read, thread, previous);
    };
    if (!voiceModeReads.limited?.()) return note(true);
    return new Promise((resolve) => {
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        waitingForList = undefined;
        resolve(note(ready));
      };
      const timer = setTimeout(() => finish(false), 5_000);
      waitingForList = finish;
    });
  }

  function begin(thread: VoiceModeThread | undefined, only: boolean, from?: Handover) {
    if (voiceModeRunning() && !switching) return;
    switching = undefined;
    cancelTap();
    audioFailed = false;
    startThread = thread;
    switched = from;
    if (!from) {
      lastThread = thread;
      carried = "";
    }
    const { focus, key } = from?.context ?? topic(only, thread);
    const muted = from?.muted ?? false;
    const previous = switchNote(carried, only ? undefined : lastThread?.title);
    shownSelection = 0;
    const about = focus && {
      key: threadItemKey(focus.environmentId, focus.threadId),
      title: focus.title,
    };
    talks.begin(about);
    refusals = [];
    replace({
      ...CLOSED,
      acts: view.acts,
      open: true,
      voiceOnly: only,
      everything: !only && thread === undefined,
      state: { state: "connecting", muted },
      ...(about && { about }),
    });
    if (only && platform.voiceOnly) {
      copyOwner = {};
      onlyCall = platform.voiceOnly({
        note: key
          ? openThreadNote(key, previous)
          : voiceOnlyNote(voiceModeReads.read, focus, previous),
        muted,
        caption: sessionOptions.sink.caption,
        state: sessionOptions.sink.state,
      });
      return;
    }
    void outbox?.sendKept();
    void session.start(previous);
    if (muted) session.mute(true);
  }

  function handover(only: boolean): Handover {
    return { muted: view.state.muted, context: topic(only, only ? lastThread : startThread) };
  }

  function resume(only: boolean, from: Handover, reuse = false) {
    const pending = talks.unforgotten();
    switching = pending;
    set({ state: { state: "connecting", muted: from.muted }, voiceOnly: only });
    void pending.then((lines) => {
      if (switching !== pending) return;
      if (lines === undefined) carried = "";
      else if (!reuse) carried = carryLines(carried, lines);
      begin(startThread, only, from);
    });
  }

  const mode = {
    view: () => view,
    /** A session is connecting or live. */
    running: voiceModeRunning,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** What the client's hide rules list now; undefined until they have run. */
    setListed(next: ReadonlySet<string> | undefined): void {
      listed = next;
      if (next !== undefined) waitingForList?.(true);
    },
    canSwitch: platform.voiceOnly !== undefined,
    start(thread?: VoiceModeThread): void {
      begin(thread, false);
    },
    restart(): void {
      const only = view.voiceOnly === true;
      if (switched && view.state.state === "unavailable")
        resume(only, switched, view.endedAfterSeconds === undefined);
      else begin(startThread, only);
    },
    pendingTap: () => tap !== undefined,
    cancelTap,
    tap(thread?: VoiceModeThread): void {
      const running = voiceModeRunning();
      const key = thread && threadItemKey(thread.environmentId, thread.threadId);
      const here = key === undefined || key === view.about?.key;
      const single = () => {
        cancelTap();
        if (!running) mode.start(thread);
        else if (here && voiceModeRunning()) mode.stop();
      };
      if (!platform.voiceOnly) return single();
      const first = tap;
      cancelTap();
      if (first && first.key === key) {
        // A dropped call between taps mustn't turn the second tap into a new session.
        if (first.running) mode.switchMode();
        else begin(thread, true);
        return;
      }
      tap = { key, running, timer: setTimeout(single, 300) };
    },
    switchMode(): void {
      if (!platform.voiceOnly || !voiceModeRunning() || switching) return;
      const only = !view.voiceOnly;
      const from = handover(only);
      mode.stop();
      resume(only, from);
    },
    /** Where a thread voice names opens; the main window's router registers it. */
    setNavigator(next: typeof navigate): () => void {
      navigate = next;
      return () => {
        if (navigate === next) navigate = undefined;
      };
    },
    stop(reason: VoiceEndReason = "button"): void {
      cancelTap();
      if (!onlyCall && !switching) session.stop(reason);
      else {
        switching = undefined;
        onlyCall?.stop();
        sessionOptions.sink.state({ state: "idle", muted: false, ended: reason });
      }
    },
    mute(): void {
      const next = !view.state.muted;
      if (onlyCall) return onlyCall.mute(next);
      // Close the page's frame gate at once, before the session publishes its state.
      audio?.mute(next);
      session.mute(next);
    },
    /** The conversation to copy, with what was sent and why anything was refused. */
    transcript(): string {
      const mask = (text: string) => redact(text, FEEDBACK_TEXT_MAX);
      // This conversation's only; the page also shows earlier ones'.
      const sent = acts.views(copyOwner).map((act) => {
        const words =
          act.body === undefined
            ? act.answers?.map(({ question, answer }) => `${mask(question)}: ${mask(answer)}`)
            : [mask(act.body)];
        return `${mask(act.label)}${words === undefined ? "" : `: ${words.join("; ")}`} (${act.state})`;
      });
      return [
        ...talks.transcript(),
        ...(sent.length === 0 ? [] : ["", "Acts by voice:", ...sent]),
        ...(refusals.length === 0 ? [] : ["", `Refused by voice: ${refusals.join(", ")}`]),
      ].join("\n");
    },
    /** Deletes the kept conversations. False when the device refused. */
    forgetTalks: async (): Promise<boolean> => {
      if (switching || (switched && view.state.state === "connecting")) mode.stop();
      carried = "";
      // Nor may Copy bring it back from the card.
      copyOwner = {};
      refusals = [];
      set({ captions: [] });
      const done = await Promise.all([talks.forget(), outbox?.forgetTranscripts() ?? true]);
      return done.every(Boolean);
    },
    /** Before a session, on a client that lists only that session's acts. */
    forgetFinishedActs(): void {
      acts.forgetFinished();
    },
    /** Hides the panel after a session, dropping its kept transcript. */
    dismiss(): void {
      if (voiceModeRunning()) return;
      replace({ ...CLOSED, acts: view.acts });
    },
  };
  return mode;
}
