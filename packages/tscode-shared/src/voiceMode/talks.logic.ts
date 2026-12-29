// oxlint-disable effecttsgo/global-date -- voice runs outside Effect
// Custom (tkstang/voice): the last few voice conversations, so a dropped call can be picked up. Kept
// on this device only; the model reads one only by asking for it. See fork/features/voice.md.
import { field } from "./fields.logic.ts";
import { redact } from "./redact.logic.ts";
import type { VoiceCaption } from "./session.logic.ts";

/** More than one: a call that drops again after "hello" mustn't replace the one before it. */
export const PAST_TALKS = 3;
const KEPT_LINES = 200;
const KEPT_MS = 7 * 24 * 60 * 60_000;
const LINE_MAX = 1_000;
/** One conversation as the model gets it, newest lines first to fit. */
const RESULT_MAX = 8_000;

export interface VoiceTalk {
  readonly v: 1;
  readonly startedAt: string;
  /** When its last line was said. */
  readonly lastAt: string;
  /** The title of the thread it was about, or had narrowed to. */
  readonly about?: string;
  /** That thread's item key. Calls saved before 2026-12-26 have only the title. */
  readonly thread?: string;
  readonly lines: readonly { readonly role: "user" | "assistant"; readonly text: string }[];
}

interface KeptTalks {
  /** Oldest first. */
  readonly talks: readonly VoiceTalk[];
  /** When Thomas last had them forgotten: no conversation that had begun by then is kept again. */
  readonly forgottenAt?: string;
}

/** This device's copy. */
export interface VoiceTalkStore {
  load(): Promise<unknown>;
  save(kept: KeptTalks): Promise<void>;
}

const text = (value: unknown): value is string => typeof value === "string";

/** What was stored, without anything malformed, too old or forgotten. */
function keptTalks(value: unknown, now: number): KeptTalks {
  if (typeof value !== "object" || value === null) return { talks: [] };
  const { talks, forgottenAt } = value as Record<string, unknown>;
  const forgotten = text(forgottenAt) ? { forgottenAt } : {};
  if (!Array.isArray(talks)) return { talks: [], ...forgotten };
  const kept = talks.filter((entry): entry is VoiceTalk => {
    if (typeof entry !== "object" || entry === null) return false;
    const talk = entry as Record<string, unknown>;
    return (
      talk.v === 1 &&
      text(talk.startedAt) &&
      !(text(forgottenAt) && talk.startedAt <= forgottenAt) &&
      text(talk.lastAt) &&
      now - Date.parse(talk.lastAt) < KEPT_MS &&
      (talk.about === undefined || text(talk.about)) &&
      (talk.thread === undefined || text(talk.thread)) &&
      Array.isArray(talk.lines) &&
      talk.lines.every(
        (line) =>
          typeof line === "object" &&
          line !== null &&
          (line.role === "user" || line.role === "assistant") &&
          text(line.text),
      )
    );
  });
  return {
    talks: kept.map((talk) =>
      talk.about === undefined ? talk : { ...talk, about: field("title", talk.about) },
    ),
    ...forgotten,
  };
}

export interface PastTalk {
  readonly startedAt: string;
  readonly lastAt: string;
  readonly about?: string;
  /** Present when the start of a long conversation is left out. */
  readonly earlierLinesLeftOut?: true;
  readonly lines: VoiceTalk["lines"];
}

/** A call about something else than the current thread: enough to ask Thomas if he means it. */
export interface OtherTalk extends Pick<PastTalk, "startedAt" | "lastAt" | "about"> {
  /** `not-known`: only its title was kept, so it may even be the current thread. */
  readonly aboutThread: "another" | "none" | "not-known";
}

interface TalkThread {
  readonly key: string;
  readonly title: string;
}

/** Writes the running conversation down as it goes, since a dropped call has no tidy end. */
export class VoiceTalks {
  readonly #store: VoiceTalkStore;
  readonly #now: () => number;
  #startedAt: string | undefined;
  #about: TalkThread | undefined;
  #captions = new Map<string, VoiceCaption>();
  /** Loads and saves in turn, so a slow one can't undo a later one. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(store: VoiceTalkStore, now: () => number = Date.now) {
    this.#store = store;
    this.#now = now;
    void this.#inTurn(() => this.#load());
  }

  /** What is kept, deleting anything that shouldn't be. */
  async #load(): Promise<KeptTalks> {
    const stored = await this.#store.load();
    const kept = keptTalks(stored, this.#now());
    if (stored !== null && JSON.stringify(stored) !== JSON.stringify(kept))
      await this.#store.save(kept);
    return kept;
  }

  /**
   * Forgets every conversation, and the rest of a running one: its last words can arrive after this,
   * from here or another tab, so it goes by when a conversation began. False when the store refused.
   */
  async forget(): Promise<boolean> {
    const forgottenAt = new Date(this.#now()).toISOString();
    this.#captions = new Map();
    const done = await this.#inTurn(async () => {
      await this.#store.save({ talks: [], forgottenAt });
      return true;
    });
    return done === true;
  }

  begin(about?: TalkThread): void {
    this.#startedAt = new Date(this.#now()).toISOString();
    this.#about = about;
    this.#captions = new Map();
  }

  narrowed(about: TalkThread): void {
    this.#about = about;
    // The call may drop before anything more is said.
    this.#save();
  }

  caption(caption: VoiceCaption): void {
    // Kept from its first words, so a transcript that comes late stays in its place.
    this.#captions.set(caption.id, caption);
    if (this.#captions.size > KEPT_LINES)
      this.#captions.delete(this.#captions.keys().next().value!);
    if (caption.final) this.#save();
  }

  /** This conversation, or the one that just ended, as Thomas would paste it. */
  transcript(): string[] {
    return [...this.#captions.values()]
      .filter((line) => line.text.trim() !== "")
      .map((line) => `${line.role === "user" ? "You" : "Voice"}: ${line.text}`);
  }

  /** An empty call can still carry earlier lines. Forgetting must drop them too. */
  async unforgotten(): Promise<string[] | undefined> {
    const startedAt = this.#startedAt;
    const kept = await this.#inTurn(() => this.#load());
    return startedAt === undefined ||
      kept === undefined ||
      (kept.forgottenAt !== undefined && startedAt <= kept.forgottenAt)
      ? undefined
      : this.transcript();
  }

  #save(): void {
    const startedAt = this.#startedAt;
    const lines = [...this.#captions.values()]
      .filter((line) => line.final && line.text.trim() !== "")
      .map(({ role, text: said }) => ({ role, text: redact(said, LINE_MAX) }));
    // A call in which Thomas said nothing has nothing to pick up.
    if (startedAt === undefined || !lines.some((line) => line.role === "user")) return;
    const now = this.#now();
    const talk: VoiceTalk = {
      v: 1,
      startedAt,
      lastAt: new Date(now).toISOString(),
      ...(this.#about === undefined
        ? {}
        : { about: field("title", this.#about.title), thread: this.#about.key }),
      lines,
    };
    void this.#inTurn(async () => {
      const kept = await this.#load();
      if (kept.forgottenAt !== undefined && startedAt <= kept.forgottenAt) return;
      const others = kept.talks.filter((other) => other.startedAt !== startedAt);
      await this.#store.save({ ...kept, talks: [...others.slice(-PAST_TALKS), talk] });
    });
  }

  /** What is kept from before the running conversation, oldest first. */
  async #earlier(): Promise<readonly VoiceTalk[]> {
    const running = this.#startedAt;
    const talks = await this.#inTurn(async () =>
      (await this.#load()).talks.filter((talk) => talk.startedAt !== running),
    );
    return talks ?? [];
  }

  /**
   * The conversation `back` before the running one. With a `thread`, those about it count first; past
   * them, only what one of the others was about, without its words. Null matches no conversation.
   */
  async past(back: number, thread?: string | null): Promise<PastTalk | OtherTalk | undefined> {
    const talks = await this.#earlier();
    const isOwn = (talk: VoiceTalk) => thread === undefined || talk.thread === thread;
    const own = talks.filter(isOwn);
    const talk = own.at(-back);
    if (talk !== undefined) return this.#read(talk);
    const other = talks.filter((each) => !isOwn(each)).at(own.length - back);
    if (other === undefined) return undefined;
    const { startedAt, lastAt, about } = other;
    return {
      startedAt,
      lastAt,
      ...(about === undefined ? {} : { about }),
      aboutThread:
        other.thread !== undefined ? "another" : about === undefined ? "none" : "not-known",
    };
  }

  /** The conversation that began then, if it is still kept. */
  async startedAt(startedAt: string): Promise<PastTalk | undefined> {
    const talk = (await this.#earlier()).find((each) => each.startedAt === startedAt);
    return talk === undefined ? undefined : this.#read(talk);
  }

  #read(talk: VoiceTalk): PastTalk {
    const lines: { role: "user" | "assistant"; text: string }[] = [];
    let left = RESULT_MAX;
    for (const line of [...talk.lines].reverse()) {
      if (line.text.length > left) break;
      left -= line.text.length;
      lines.unshift(line);
    }
    return {
      startedAt: talk.startedAt,
      lastAt: talk.lastAt,
      ...(talk.about === undefined ? {} : { about: talk.about }),
      ...(lines.length < talk.lines.length ? { earlierLinesLeftOut: true as const } : {}),
      lines,
    };
  }

  /** Runs after the ones before it. A store that fails loses that step, never the call. */
  #inTurn<A>(step: () => Promise<A>): Promise<A | undefined> {
    const next = this.#queue.then(step).catch(() => undefined);
    this.#queue = next;
    return next;
  }
}
